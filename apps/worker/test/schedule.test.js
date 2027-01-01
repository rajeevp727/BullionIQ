import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectionPlan, completeCollection, shouldSkipCollection, PRIMARY_CRON, RECOVERY_CRON, EXTRA_RECOVERY_SLOTS } from '../src/collection-schedule.js';
import { cities } from '../src/cities.js';
const workflow = readFileSync(new URL('../../../.github/workflows/daily-bullion.yml', import.meta.url), 'utf8');
const slot = (value, trigger = 'schedule', cron = PRIMARY_CRON, startDate = '2026-10-02') =>
  collectionPlan({ now: new Date(value), trigger, cron, startDate });

test('daily primary is configured at 08:00 IST and bounded recoveries after 08:00 IST', () => {
  const crons = [...workflow.matchAll(/- cron: '([^']+)'/g)].map(m => m[1]);
  assert.deepEqual(crons, [PRIMARY_CRON, RECOVERY_CRON, ...Object.keys(EXTRA_RECOVERY_SLOTS)]);
  assert.equal(PRIMARY_CRON, '30 2 * * *');
  assert.equal(RECOVERY_CRON, '0 3 * * *');
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date('2026-12-12T02:30:00Z'));
  assert.equal(time, '08:00');
  assert.doesNotMatch(workflow, /cron: '30 3 \* \* \*'/);
});

test('collection writes are restricted to main schedule/manual triggers; validation is read-only', () => {
  assert.match(workflow, /validate:\s*\n\s*if: github.event_name == 'pull_request' \|\| github.event_name == 'push'/);
  assert.match(workflow, /collect-and-analyse:\s*\n\s*if: github.ref == 'refs\/heads\/main' && \(github.event_name == 'schedule' \|\| github.event_name == 'workflow_dispatch'\)/);
  assert.match(workflow, /^permissions:\s*\n\s*contents: read/m);
  assert.doesNotMatch(workflow, /BULLION_ALERTS_ENABLED/);
  assert.doesNotMatch(workflow, /BULLION_ALERT_EMAIL_ENABLED/);
  assert.match(workflow, /ref: main/);
});

test('collection is serialized, bounded, skips unnecessary installs and backs up before persistence', () => {
  assert.match(workflow, /group: bullioniq-market-collection-main/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /timeout-minutes: 10/);
  assert.match(workflow, /if-no-files-found: error/);
  assert.match(workflow, /name: Install\s*\n\s*if: steps.preflight.outputs.skip == 'false'/);
  assert.ok(workflow.indexOf('Archive market data backup') < workflow.indexOf('Persist observations and report'));
  assert.ok(workflow.indexOf('Check collection timing') < workflow.indexOf('Run worker tests'));
});

test('primary and recovery expose actual start and distinguish late execution', () => {
  const primary = slot('2026-12-21T02:30:00.000Z');
  assert.equal(primary.today, '2026-12-21');
  assert.equal(primary.targetAt, '2026-12-21T02:30:00.000Z');
  assert.equal(primary.delayFromPrimaryMinutes, 0);
  assert.equal(slot('2026-12-21T09:20:25.047Z').delayFromPrimaryMinutes, 410);
  const recovery = slot('2026-12-21T03:00:00Z', 'schedule', RECOVERY_CRON);
  assert.equal(recovery.mode, 'scheduled-recovery');
  assert.equal(recovery.scheduledSlotAt, '2026-12-21T03:00:00.000Z');
  assert.equal(recovery.delayFromPrimaryMinutes, 30);
});

test('calendar is India-local across UTC day, month and year boundaries', () => {
  for (const [instant, expected] of [
    ['2026-12-31T18:29:59Z', '2026-12-31'],
    ['2026-12-31T18:30:00Z', '2027-01-01'],
    ['2027-01-31T18:30:00Z', '2027-02-01'],
    ['2028-02-28T18:30:00Z', '2028-02-29']
  ]) assert.equal(slot(instant, 'local', '').today, expected);
});

test('early scheduled runs and unknown or malformed trigger/window fail closed; manual recovery works anytime', () => {
  assert.throws(() => slot('2026-12-21T02:29:59Z'), /before its India-time slot/);
  assert.throws(() => slot('2026-12-21T02:59:59Z', 'schedule', RECOVERY_CRON), /before its India-time slot/);
  assert.throws(() => slot('2026-12-21T03:00:00Z', 'schedule', '30 3 * * *'));
  assert.throws(() => slot('2026-12-21T03:00:00Z', 'push', ''));
  assert.throws(() => slot('2026-12-21T03:00:00Z', 'workflow_dispatch', PRIMARY_CRON));
  for (const start of ['2026-02-30', '2026-12-22', '2026-1-01', 'invalid'])
    assert.throws(() => slot('2026-12-21T03:00:00Z', 'local', '', start));
  assert.throws(() => collectionPlan({ now: new Date('invalid') }));
  assert.equal(slot('2026-12-21T01:00:00Z', 'workflow_dispatch', '').mode, 'manual');
});

function successfulReport(mode = 'schedule', cron = PRIMARY_CRON, start = '2026-12-21T02:30:00Z', date = '2026-12-21') {
  const previous = slot(start, mode, cron);
  const quote = {date, gold24:12000,gold22:11000,gold18:9000,silver:180};
  const prior = {...quote,date:new Date(Date.parse(date)-86400000).toISOString().slice(0,10)};
  const all = row => Object.fromEntries(Object.keys(cities).map(id=>[id,row]));
  return { cities:all(quote), previousCityRates:{gold:all(prior),silver:all(prior)}, asOfDate: date, generatedAt: new Date(Date.parse(start) + 1000).toISOString(),
    collection: completeCollection(previous, new Date(Date.parse(start) + 2000)),
    gold: { metal: 'gold', status: 'OK', asOf: date, priceInrPerGram: 12000 },
    silver: { metal: 'silver', status: 'OK', asOf: date, priceInrPerGram: 180 } };
}

test('same-day successful primary, recovery or manual-after-target skips duplicate scheduled collection', () => {
  const recovery = slot('2026-12-21T03:00:00Z', 'schedule', RECOVERY_CRON);
  const latePrimary = slot('2026-12-21T09:20:00Z');
  assert.equal(shouldSkipCollection(recovery, successfulReport()), true);
  assert.equal(shouldSkipCollection(latePrimary, successfulReport('schedule', RECOVERY_CRON, '2026-12-21T03:00:00Z')), true);
  assert.equal(shouldSkipCollection(latePrimary, successfulReport('workflow_dispatch', '', '2026-12-21T03:30:00Z')), true);
  assert.equal(shouldSkipCollection(slot('2026-12-21T09:20:00Z', 'workflow_dispatch', ''), successfulReport()), false);
});

test('legacy, stale, partial, future, invalid and early reports do not suppress recovery', () => {
  const recovery = slot('2026-12-21T03:00:00Z', 'schedule', RECOVERY_CRON);
  const valid = successfulReport();
  for (const report of [
    null, {}, { ...valid, collection: undefined }, { ...valid, asOfDate: '2026-12-20' },
    { ...valid, collection: { ...valid.collection, completedAt: '2026-12-21T04:00:00.000Z' } },
    { ...valid, collection: { ...valid.collection, startDate: '2026-10-03' } },
    { ...valid, collection: { ...valid.collection, completedAt: 'invalid' } },
    { ...valid, gold: { ...valid.gold, status: 'STALE_DATA' } },
    { ...valid, silver: { ...valid.silver, asOf: '2026-12-16' } },
    { ...valid, silver: { ...valid.silver, priceInrPerGram: 0 } },
    successfulReport('workflow_dispatch', '', '2026-12-21T01:00:00Z'),
    successfulReport('local', '', '2026-12-21T02:40:00Z')
  ]) assert.equal(shouldSkipCollection(recovery, report), false);
  assert.equal(shouldSkipCollection(recovery, { ...valid, silver: { ...valid.silver, asOf: '2026-12-17' } }), true);
  assert.throws(() => completeCollection(recovery, new Date('2026-12-21T02:59:00Z')));
});

test('same-day benchmark success without complete city day changes cannot suppress recovery', () => {
  const recovery = slot('2026-12-21T03:00:00Z', 'schedule', RECOVERY_CRON);
  const report=successfulReport();
  assert.equal(shouldSkipCollection(recovery, {...report, cities:{}}), false);
  assert.equal(shouldSkipCollection(recovery, {...report, previousCityRates:{...report.previousCityRates, silver:{}}}), false);
  assert.equal(shouldSkipCollection(recovery,{...report,cities:{...report.cities,hyderabad:{...report.cities.hyderabad,silverDate:'2026-12-20'}}}),false);
});

test('additional recovery slots retry partial reports without bypassing timing',()=>{
  const plan=slot('2027-01-01T04:30:00Z','schedule','30 4 * * *');
  assert.equal(plan.today,'2027-01-01');
  assert.equal(plan.mode,'scheduled-recovery');
  assert.equal(plan.delayFromPrimaryMinutes,120);
  assert.equal(shouldSkipCollection(plan,null),false);
  assert.throws(()=>slot('2027-01-01T04:29:59Z','schedule','30 4 * * *'));
});
