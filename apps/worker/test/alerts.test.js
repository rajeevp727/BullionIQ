import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluateAlerts } from '../src/alerts.js';
import { AlertHistory } from './fixtures/alert-history.js';
import { runAlerts, runConfiguredAlerts } from './fixtures/legacy-run-alerts.js';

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
test('private history survives restart and isolates accounts',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'bullion-alert-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const store=new AlertHistory(directory);
  const [a,b]=await Promise.all([store.evaluate('../a',input),store.evaluate('../a',input)]);
  assert.equal(a.length+b.length,2);
  const restarted=new AlertHistory(directory);
  assert.equal((await restarted.read('../a')).length,2);
  assert.deepEqual(await restarted.read('other'),[]);
  await assert.rejects(restarted.simulateDelivery('other',a[0]?.id??b[0].id));
  assert.equal((await readdir(directory)).length,1);
});
test('scheduled runner is idempotent and simulation never claims sent',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'bullion-alert-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const history=new AlertHistory(directory);
  const args={report,today,accounts:[{id:'a',preferences}],history,simulate:true};
  assert.deepEqual(await runAlerts(args),{accounts:1,created:2,simulated:2});
  assert.deepEqual(await runAlerts(args),{accounts:1,created:0,simulated:0});
  assert.ok((await history.read('a')).every(x=>x.deliveryStatus==='simulated'));
  await assert.rejects(runAlerts({...args,accounts:[...args.accounts,...args.accounts]}));
});
test('configured runner is opt-in and refuses relative paths',async t=>{
  assert.equal(await runConfiguredAlerts(report,today,{}),null);
  await assert.rejects(runConfiguredAlerts(report,today,{BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_ACCOUNTS_FILE:'relative'}));
  const directory=await mkdtemp(join(tmpdir(),'bullion-alert-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const config=join(directory,'accounts.json');
  await writeFile(config,JSON.stringify([{id:'a',preferences}]));
  const env={BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_ACCOUNTS_FILE:config,BULLION_ALERT_HISTORY_DIR:join(directory,'history')};
  assert.deepEqual(await runConfiguredAlerts(report,today,env),{accounts:1,created:2,simulated:0});
  assert.ok((await new AlertHistory(env.BULLION_ALERT_HISTORY_DIR).read('a')).every(x=>x.deliveryStatus==='pending'));
});
