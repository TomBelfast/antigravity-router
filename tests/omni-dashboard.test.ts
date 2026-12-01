import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQuota, parseOmniQuotaGroup, parseOmniQuotaGroups } from '../src/omni-dashboard.js';

test('preserves Gemini when Claude is missing and reads session window', () => {
  const w = (remainingPercentage: number) => ({remainingPercentage, fractionReported:true, quotaSource:'retrieveUserQuotaSummary'});
  const result = parseOmniQuotaGroups([{id:'gemini', windows:{weekly:w(75), session:w(42)}}]);
  assert.equal(result.gemini?.weeklyPercentage, 75);
  assert.equal(result.gemini?.remainingPercentage, 42);
  assert.equal(result.gemini?.sessionKnown, true);
  assert.equal(result.claude, null);
});

test('OmniRoute usage groups preserve reported percentages and unknown session', () => {
  const quota = parseOmniQuotaGroup({windows:{weekly:{remainingPercentage:0.77, resetAt:'2099-01-01T00:00:00Z', fractionReported:true, quotaSource:'retrieveUserQuotaSummary'}}}, 'Gemini');
  assert.ok(quota); assert.equal(quota.weeklyPercentage, 0.77); assert.equal(quota.sessionKnown, false);
  assert.equal(parseOmniQuotaGroup({windows:{weekly:{remainingPercentage:0, fractionReported:false}}}, 'Gemini'), null);
});

test('daily quota preserves fractions and reset times', () => {
  const q = parseQuota({buckets:[{window:'weekly',remainingFraction:0.0077,resetTime:'2099-01-01T00:00:00Z'},{window:'5h',remainingFraction:0.6,resetTime:'2099-01-01T00:00:00Z'}]}, 'Gemini');
  assert.ok(q); assert.equal(q.weeklyPercentage,0.77); assert.equal(q.remainingPercentage,60); assert.equal(q.sessionKnown,true);
});
test('missing five-hour window remains unknown, weekly remains usable', () => {
  const q = parseQuota({buckets:[{window:'weekly',remainingFraction:0}]}, 'Claude');
  assert.ok(q); assert.equal(q.weeklyPercentage,0); assert.equal(q.sessionKnown,false);
});
test('missing or invalid weekly fraction never becomes 100 percent', () => {
  assert.equal(parseQuota({buckets:[{window:'weekly'}]}, 'Claude'),null);
  assert.equal(parseQuota({buckets:[{window:'weekly',remainingFraction:2}]}, 'Claude'),null);
});
