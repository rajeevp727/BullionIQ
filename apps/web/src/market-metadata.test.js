import test from 'node:test';
import assert from 'node:assert/strict';
import { describeFreshness, marketReportView, sourceLabel } from './market-metadata.js';

test('labels same-day and up-to-four-day observations as fresh', () => {
  assert.deepEqual(describeFreshness('2026-12-12', '2026-12-12'), {
    status: 'fresh', ageDays: 0, label: 'Fresh · updated today'
  });
  assert.deepEqual(describeFreshness('2026-12-08', '2026-12-12'), {
    status: 'fresh', ageDays: 4, label: 'Fresh · 4 days old'
  });
});

test('labels observations older than the BUY freshness cutoff as stale', () => {
  assert.deepEqual(describeFreshness('2026-12-07', '2026-12-12'), {
    status: 'stale', ageDays: 5, label: 'Stale · 5 days old'
  });
});

test('does not invent freshness for missing, malformed or future observations', () => {
  assert.equal(describeFreshness(null, '2026-12-12').status, 'unknown');
  assert.equal(describeFreshness('bad-date', '2026-12-12').status, 'unknown');
  assert.equal(describeFreshness('2026-12-13', '2026-12-12').status, 'invalid');
});

test('prefers per-metal source and falls back to the report source', () => {
  assert.equal(sourceLabel({ source: 'IBJA via India API' }, 'Report source'), 'IBJA via India API');
  assert.equal(sourceLabel({}, 'IBJA benchmark rates via India API'), 'IBJA benchmark rates via India API');
  assert.equal(sourceLabel(null, null), 'Source unavailable');
});

const validRow = { status:'OK', signal:'BUY', asOf:'2026-12-24', priceInrPerGram:12545.2, reasons:['Original analysis'] };
const snapshot = { asOfDate:'2026-12-27', gold:validRow, silver:{...validRow,signal:'WAIT'} };
test('current report retains independent verified BUY and WAIT signals and benchmarks',()=>{
  const view=marketReportView(snapshot,'2026-12-27');
  assert.equal(view.gold.signal,'BUY'); assert.equal(view.silver.signal,'WAIT');
  assert.equal(view.gold.currentBenchmark,true);
  assert.equal(view.gold.freshness.ageDays,3);
  assert.equal(view.reportStatus,'CURRENT_REPORT');
});
test('even a one-day-old analysis is historical and cannot provide a current BUY or benchmark',()=>{
  const view=marketReportView(snapshot,'2026-12-28');
  assert.equal(view.gold.signal,'WAIT'); assert.equal(view.gold.status,'OUTDATED_REPORT');
  assert.equal(view.gold.currentBenchmark,false); assert.equal(view.gold.priceInrPerGram,12545.2);
  assert.equal(view.gold.freshness.ageDays,4);
  assert.equal(snapshot.gold.signal,'BUY'); assert.deepEqual(snapshot.gold.reasons,['Original analysis']);
});
test('age is measured against the current India calendar day rather than the published report date',()=>{
  const view=marketReportView(snapshot,'2026-12-30');
  assert.equal(view.gold.freshness.status,'stale'); assert.equal(view.gold.freshness.ageDays,6);
  assert.equal(view.gold.signal,'WAIT'); assert.equal(view.gold.currentBenchmark,false);
});
test('current report with old, invalid or future observations fails closed per metal',()=>{
  const view=marketReportView({...snapshot,gold:{...validRow,asOf:'2026-12-22'},silver:{...validRow,asOf:'2026-12-28'}},'2026-12-27');
  assert.equal(view.gold.status,'STALE_DATA'); assert.equal(view.gold.signal,'WAIT'); assert.equal(view.gold.currentBenchmark,false);
  assert.equal(view.silver.status,'NO_DATA'); assert.equal(view.silver.priceInrPerGram,null); assert.equal(view.silver.signal,'WAIT');
});
test('bad report dates and malformed prices cannot produce purchase benchmarks or buying signals',()=>{
  for(const asOfDate of [null,'2026-02-30','2026-12-28']) {
    const view=marketReportView({...snapshot,asOfDate},'2026-12-27');
    assert.equal(view.reportStatus,'INVALID_REPORT');assert.equal(view.gold.priceInrPerGram,null);assert.equal(view.gold.signal,'WAIT');
  }
  for(const priceInrPerGram of [0,-1,Infinity,'12500',null]) {
    const view=marketReportView({...snapshot,gold:{...validRow,priceInrPerGram}},'2026-12-27');
    assert.equal(view.gold.priceInrPerGram,null);assert.equal(view.gold.currentBenchmark,false);assert.equal(view.gold.signal,'WAIT');
  }
  assert.equal(marketReportView(null,'2026-12-27'),null);
});
test('worker WAIT or insufficient history is never promoted to BUY or usable current benchmark',()=>{
  const view=marketReportView({...snapshot,gold:{...validRow,status:'INSUFFICIENT_HISTORY'}},'2026-12-27');
  assert.equal(view.gold.signal,'WAIT');assert.equal(view.gold.currentBenchmark,false);
});
