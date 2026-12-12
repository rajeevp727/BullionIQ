import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const workflow = readFileSync(new URL('../../../.github/workflows/daily-bullion.yml', import.meta.url), 'utf8');

test('daily collection is scheduled at 08:00 IST every day', () => {
  const cron = workflow.match(/schedule:\s*\n\s*- cron: '([^']+)'/)?.[1];
  assert.equal(cron, '30 2 * * *');
  const time = new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date('2026-12-12T02:30:00Z'));
  assert.equal(time, '08:00');
});
test('old 09:00 IST schedule is not configured', () => {
  assert.doesNotMatch(workflow, /cron: '30 3 \* \* \*'/);
});
test('pull requests cannot run collection or persist market data', () => {
  assert.match(workflow, /collect-and-analyse:\s*\n\s*if: github.event_name != 'pull_request'/);
});
test('collection is serialized and missing backup files fail the job', () => {
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /if-no-files-found: error/);
  assert.ok(workflow.indexOf('Archive market data backup') < workflow.indexOf('Persist observations and report'));
});
