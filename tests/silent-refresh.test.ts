import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { renderDashboardHtml } from '../src/ui.js';

test('account limits show Gemini without disabled Claude quota', () => {
  const html = renderDashboardHtml();
  const start = html.indexOf('    function getBarColor(');
  const end = html.indexOf('    function renderKeys(', start);
  const list: any = {}; const summary: any = {style:{}};
  const context: any = {cachedStats:null, document:{getElementById:(id: string) => id === 'accountsList' ? list : summary}, patchMarkup:(el: any, text: string) => el.html = text, escapeHtml:(s: string) => s, formatResetTime:() => '1h'};
  vm.runInNewContext(html.slice(start, end), context);
  context.renderAccounts([{email:'test@example.com',quotaKnown:false,geminiQuota:{weeklyPercentage:75,remainingPercentage:42,sessionKnown:true},claudeQuota:{}}]);
  assert.match(list.html, /75%/); assert.match(list.html, /42%/); assert.match(list.html, /quota-bar-fill/); assert.doesNotMatch(list.html, /Claude/);
});

test('accounts sort by remaining Gemini quota with exhausted last', () => {
  const html = renderDashboardHtml();
  const start = html.indexOf('    function getBarColor(');
  const end = html.indexOf('    function renderKeys(', start);
  const list: any = {}; const summary: any = {style:{}};
  const context: any = {document:{getElementById:(id: string) => id === 'accountsList' ? list : summary}, patchMarkup:(el: any, text: string) => el.html = text, escapeHtml:(s: string) => s, formatResetTime:() => '1h'};
  vm.runInNewContext(html.slice(start, end), context);
  const account = (email: string, weekly: number | undefined, session: number | undefined) => ({email, status:'active', geminiQuota:{weeklyPercentage:weekly, sessionKnown:session !== undefined, remainingPercentage:session}});
  context.renderAccounts([account('zero5h',90,0),account('low',20,40),account('unknown',undefined,undefined),account('high',90,80),account('zero7d',0,100)]);
  const names = ['high','low','unknown','zero5h','zero7d'];
  assert.deepEqual(names.map(n => list.html.indexOf('<strong>'+n+'</strong>') >= 0 ? list.html.indexOf('<strong>'+n+'</strong>') : list.html.indexOf('>'+n+'</div>')), names.map(n => list.html.indexOf('>'+n+'</div>')).slice().sort((a,b)=>a-b));
});

test('refreshing a chart updates the existing instance without animation', () => {
  const html = renderDashboardHtml();
  const start = html.indexOf('    function updateChart(');
  const end = html.indexOf('    function renderTimeline(', start);
  assert.ok(start >= 0 && end > start, 'chart update helper exists');
  const context: any = { Chart: class { constructor() { throw new Error('chart must not be recreated'); } } };
  vm.runInNewContext(html.slice(start, end), context);
  const calls: string[] = [];
  const chart = { data: {}, options: {}, update: (mode: string) => calls.push(mode) };
  const result = context.updateChart(chart, {}, { data: { labels: ['new'] }, options: { responsive: true } });
  assert.equal(result, chart);
  assert.deepEqual(chart.data, { labels: ['new'] });
  assert.deepEqual(calls, ['none']);
});

test('status updates preserve existing card nodes and change only their content', () => {
  const html = renderDashboardHtml();
  const start = html.indexOf('    function updateChart(');
  const end = html.indexOf('    function renderTimeline(', start);
  const context: any = {};
  vm.runInNewContext(html.slice(start, end), context);
  const textNode = (value: string): any => ({ nodeType: 3, nodeName: '#text', nodeValue: value });
  const makeElement = (value: string): any => ({
    nodeType: 1, nodeName: 'DIV', attributes: [], childNodes: [textNode(value)],
    hasAttribute: () => false, getAttribute: () => null,
    removeAttribute: () => { throw new Error('unchanged attribute removed'); },
    setAttribute: () => { throw new Error('unchanged attribute replaced'); },
    replaceWith: () => { throw new Error('card replaced'); },
  });
  const current = makeElement('50%');
  const originalText = current.childNodes[0];
  context.patchNode(current, makeElement('49%'));
  assert.equal(current.childNodes[0], originalText);
  assert.equal(originalText.nodeValue, '49%');
});
