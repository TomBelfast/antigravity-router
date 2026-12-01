import type { AccountQuotaStatus, ModelQuota } from './token.js';

const root = process.env.OMNIROUTE_ROOT || '/root/.nvm/versions/node/v24.20.0/lib/node_modules/omniroute';
const base = process.env.OMNIROUTE_URL || 'http://127.0.0.1:20128';
let accounts: AccountQuotaStatus[] = [];
let inFlight: Promise<void> | undefined;
let lastError: string | null = 'Trwa pobieranie danych OmniRoute';

export function getOmniDashboardStatus(): AccountQuotaStatus[] {
  return accounts.map(a => ({ ...a, claudeQuota: { ...a.claudeQuota, resetSeconds: seconds(a.claudeQuota.resetTime), weeklyResetSeconds: seconds(a.claudeQuota.weeklyResetTime) }, geminiQuota: { ...a.geminiQuota, resetSeconds: seconds(a.geminiQuota.resetTime), weeklyResetSeconds: seconds(a.geminiQuota.weeklyResetTime) } }));
}
export function getOmniDashboardError(): string | null { return lastError; }

function seconds(iso?: string): number { const n = iso ? Date.parse(iso) : NaN; return Number.isFinite(n) ? Math.max(0, Math.floor((n-Date.now())/1000)) : 0; }
export function parseQuota(group: any, label: string): ModelQuota | null {
  const buckets = group?.buckets;
  if (!Array.isArray(buckets)) return null;
  const session = buckets.find((b: any) => b.window === '5h' || b.bucketId?.endsWith('-5h'));
  const weekly = buckets.find((b: any) => b.window === 'weekly' || b.bucketId?.endsWith('-weekly'));
  const valid = (b: any) => b && typeof b.remainingFraction === 'number' && Number.isFinite(b.remainingFraction) && b.remainingFraction >= 0 && b.remainingFraction <= 1;
  if (!valid(weekly)) return null;
  const sessionKnown = Boolean(valid(session));
  return { label, sessionKnown, remainingPercentage: sessionKnown ? session.remainingFraction * 100 : 0, resetTime: session?.resetTime, resetSeconds: seconds(session?.resetTime), weeklyPercentage: weekly.remainingFraction * 100, weeklyResetTime: weekly.resetTime, weeklyResetSeconds: seconds(weekly.resetTime), maxTokens: 0, remainingTokens: 0, usedTokens: 0, description: session?.description, weeklyDescription: weekly.description };
}

export function parseOmniQuotaGroup(group: any, label: string): ModelQuota | null {
  const weekly = group?.windows?.weekly;
  const session = group?.windows?.session ?? group?.windows?.['5h'];
  const valid = (w: any) => w?.fractionReported === true && w.quotaSource === 'retrieveUserQuotaSummary' && typeof w.remainingPercentage === 'number' && Number.isFinite(w.remainingPercentage) && w.remainingPercentage >= 0 && w.remainingPercentage <= 100;
  if (!valid(weekly)) return null;
  const sessionKnown = Boolean(valid(session));
  return { label, sessionKnown, remainingPercentage: sessionKnown ? session.remainingPercentage : 0, resetTime: session?.resetAt, resetSeconds: seconds(session?.resetAt), weeklyPercentage: weekly.remainingPercentage, weeklyResetTime: weekly.resetAt, weeklyResetSeconds: seconds(weekly.resetAt), maxTokens: 0, remainingTokens: 0, usedTokens: 0 };
}

export function parseOmniQuotaGroups(groups: any[]): { gemini: ModelQuota | null; claude: ModelQuota | null } {
  return {
    gemini: parseOmniQuotaGroup(groups.find(g => g.id === 'gemini'), 'Gemini'),
    claude: parseOmniQuotaGroup(groups.find(g => g.id === 'claude_gpt'), 'Claude'),
  };
}

export async function refreshOmniDashboard(): Promise<void> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const cliPath = root + '/bin/cli/utils/cliToken.mjs';
      const { getCliToken } = await import(cliPath);
      const cliToken: string = await getCliToken();
      if (!cliToken) throw new Error('Brak lokalnego uwierzytelnienia OmniRoute');
      const headers = { 'x-omniroute-cli-token': cliToken };
      const response = await fetch(base + '/api/providers?provider=agy', { headers, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('OmniRoute: lista kont HTTP ' + response.status);
      const body: any = await response.json();
      if (!Array.isArray(body.connections)) throw new Error('Nieprawidłowa lista kont OmniRoute');
      const list = body.connections.filter((c: any) => c.isActive !== false && c.isActive !== 0 && c.email && c.id);
      const readAccount = async (c: any): Promise<AccountQuotaStatus> => {
        const unknown = { remainingPercentage: 0, resetSeconds: 0, label: 'Brak danych', maxTokens: 0, remainingTokens: 0, usedTokens: 0 };
        const result: AccountQuotaStatus = { email: c.email, projectId: c.projectId, status: c.rateLimitedUntil && Date.parse(c.rateLimitedUntil) > Date.now() ? 'rate_limited' : 'active', requests5h: 0, tokens5h: 0, requests7d: 0, tokens7d: 0, claudeQuota: unknown, geminiQuota: unknown, quotaKnown: false };
        try {
          const response = await fetch(base + '/api/usage/' + encodeURIComponent(c.id), { headers, signal: AbortSignal.timeout(25000) });
          if (!response.ok) throw new Error('quota HTTP ' + response.status);
          const data: any = await response.json();
          const groups = Array.isArray(data.quotaGroups) ? data.quotaGroups : [];
          const { gemini, claude } = parseOmniQuotaGroups(groups);
          if (gemini) result.geminiQuota = gemini;
          if (claude) result.claudeQuota = claude;
          result.quotaKnown = Boolean(gemini);
          if (!gemini) console.warn('[omni-dashboard] quota unavailable: missing quota windows');
        } catch (error) { console.warn('[omni-dashboard] quota unavailable:', error instanceof Error && /^(quota HTTP [0-9]+|missing quota windows|token unavailable)$/.test(error.message) ? error.message : 'transport or credential error'); }
        return result;
      };
      const next: AccountQuotaStatus[] = [];
      for (let i = 0; i < list.length; i += 3) next.push(...await Promise.all(list.slice(i, i + 3).map(readAccount)));
      accounts = next;
      lastError = null;
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Nie można pobrać danych OmniRoute';
      accounts = [];
    }
  })().finally(() => { inFlight = undefined; });
  return inFlight;
}
setTimeout(() => { void refreshOmniDashboard(); }, 1000).unref();
setInterval(() => { void refreshOmniDashboard(); }, 300000).unref();
