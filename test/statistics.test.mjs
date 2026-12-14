import test from 'node:test';
import assert from 'node:assert/strict';
import { accountReport, sampleLimits, summarize, recordSwitch } from '../src/statistics.mjs';
import { usage, period } from '../public/statistics.js';

test('daily usage respects Rome midnight, missing windows and resets', () => {
  const account = { id: 'a', auth: 'secret', limits: {} };
  const time = Date.parse('2026-07-05T21:59:00Z');
  const reset = time / 1000 + 500;
  function sample(minutes, remaining, resetsAt = reset) {
    account.limits.fiveHour = { remaining, resetsAt };
    sampleLimits(account, time + minutes * 60000);
  }
  sample(0, 60);
  sample(2, 55);
  sample(3, 54);
  sample(10, 95, reset + 18000);
  sample(11, 92, reset + 18000);
  const data = { accounts: [account] };
  recordSwitch(data, time);
  const result = accountReport(data);
  assert.equal(result.switches['2026-07-05'], 1);
  assert.ok(!JSON.stringify(result).includes('secret'));
  const days = result.accounts[0].days;
  assert.equal(days['2026-07-05'].fiveHour.used, null);
  assert.equal(days['2026-07-06'].fiveHour.remaining, 92);
  assert.equal(usage(Object.values(days), 'fiveHour'), 9);
  assert.equal(usage(Object.values(days), 'weekly'), null);
});
test('calendar weeks start on Monday and span years', () => {
  assert.equal(period('2026-01-04','week'), '2025-12-29');
  assert.equal(period('2026-01-05','week'), '2026-01-05');
  assert.equal(period('2026-01-05','month'), '2026-01');
});
test('projects exclude subagents and count multiple prompts without duplicating time', () => {
  const projects = [{ name: 'A', threads: [{ id: 'main', tokens: 300 }, { id: 'child', tokens: 200, isAgent: true }] }];
  const turn = { started_at: 1704067200, duration_ms: 321, prompts: 2 };
  assert.deepEqual(summarize(projects, [{...turn, thread_id:'main'}, {...turn, thread_id:'child'}]),
    [{name:'A', tokens:300, days:{'2024-01-01':{prompts:2, ms:321}}}]);
});
