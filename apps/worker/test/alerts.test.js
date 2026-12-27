import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAlerts } from '../src/alerts.js';

const today = '2026-12-05';
const row = { status:'OK', signal:'BUY', asOf:today, priceInrPerGram:13000, drawdownFrom30dHighPct:-3 };
const report = { asOfDate:today, gold:{...row}, silver:{...row, priceInrPerGram:180, drawdownFrom30dHighPct:-2} };
const preferences = { gold:{enabled:true,dipPct:3}, silver:{enabled:true,dipPct:3}, monthlyReminder:true };
const input = { report, preferences, today };

test('independent thresholds, exact boundary and fifth-day reminder', () => {
  assert.deepEqual(evaluateAlerts(input).map(x=>x.id), ['dip:gold:2026-12-05','monthly:2026-12']);
  assert.equal(evaluateAlerts({...input, preferences:{...preferences,gold:{enabled:false,dipPct:3}}}).length,1);
  assert.equal(evaluateAlerts({...input,today:'2026-12-06'}).length,0);
});
test('rejects stale, future, invalid and WAIT observations', () => {
  for (const change of [{status:'STALE_DATA'},{signal:'WAIT'},{asOf:'2026-11-30'},{asOf:'2026-12-06'},{priceInrPerGram:0},{drawdownFrom30dHighPct:-101},{asOf:'2026-11-31'}]) {
    assert.equal(evaluateAlerts({...input,report:{...report,gold:{...row,...change}},preferences:{gold:preferences.gold}}).length,0);
  }
  assert.throws(()=>evaluateAlerts({...input,today:'2026-02-30'}));
});
test('deduplication uses observation and calendar-month IDs', () => {
  const history=evaluateAlerts(input);
  assert.deepEqual(evaluateAlerts({...input,history}),[]);
});
test('invalid thresholds and disabled preferences produce no alerts', () => {
  for (const dipPct of [0,-1,101,NaN,'3']) assert.equal(evaluateAlerts({...input,preferences:{gold:{enabled:true,dipPct}}}).length,0);
  assert.deepEqual(evaluateAlerts({...input,preferences:{}}),[]);
});
