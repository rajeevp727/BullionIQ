import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { runConfiguredAlerts, runAlerts } from './fixtures/legacy-run-alerts.js';
import { AlertHistory } from './fixtures/alert-history.js';
import { pendingAlertDisposition } from '../src/alerts.js';

const today='2026-12-05';
const row={status:'OK',signal:'BUY',asOf:today,priceInrPerGram:13000,drawdownFrom30dHighPct:-5};
const report={asOfDate:today,gold:row,silver:{...row,priceInrPerGram:180}};
const enabled={gold:{enabled:true,dipPct:5},silver:{enabled:true,dipPct:5},monthlyReminder:true};
const disabled={gold:{enabled:false,dipPct:5},silver:{enabled:false,dipPct:5},monthlyReminder:false};
async function setup(t){
 const root=await mkdtemp(join(tmpdir(),'bullion-lifecycle-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const prefs=join(root,'prefs'), history=join(root,'history');await mkdir(prefs);
 const env={BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_PREFERENCES_DIR:prefs,BULLION_ALERT_HISTORY_DIR:history};
 const save=async(id,preferences)=>writeFile(join(prefs,createHash('sha256').update(id).digest('hex').toUpperCase()+'.json'),JSON.stringify({id,userId:id,revision:'r1',preferences}));
 return {env,save,history,prefs};
}
test('configured preferences and restart preserve per-account opt-out and deduplication',async t=>{
 const {env,save,history}=await setup(t);
 await save('alice',enabled);await save('bob',disabled);
 assert.deepEqual(await runConfiguredAlerts(report,today,env),{accounts:2,created:3,simulated:0});
 await save('alice',{...enabled,gold:{enabled:false,dipPct:5},monthlyReminder:false});
 const sim={...env,BULLION_ALERT_SIMULATE:'true'};
 assert.deepEqual(await runConfiguredAlerts(report,today,sim),{accounts:2,created:0,simulated:1});
 const store=new AlertHistory(history);
 assert.deepEqual(Object.fromEntries((await store.read('alice')).map(x=>[x.id,x.deliveryStatus])),{'dip:gold:2026-12-05':'cancelled','dip:silver:2026-12-05':'simulated','monthly:2026-12':'cancelled'});
 assert.deepEqual(await store.read('bob'),[]);
 await save('alice',enabled);
 assert.deepEqual(await runConfiguredAlerts(report,today,sim),{accounts:2,created:0,simulated:0});
});
test('pending stale observations expire; monthly reminders expire after calendar month',async t=>{
 const {env,save,history}=await setup(t);await save('alice',enabled);
 await runConfiguredAlerts(report,today,env);
 const next='2027-01-01';
 assert.deepEqual(await runConfiguredAlerts(null,next,{...env,BULLION_ALERT_SIMULATE:'true'}),{accounts:1,created:0,simulated:0});
 assert.ok((await new AlertHistory(history).read('alice')).every(e=>e.deliveryStatus==='expired'));
});
test('threshold change cancels a pending price alert at stricter boundary',()=>{
 const event={type:'price-dip',metal:'gold',createdDate:today,observationDate:today,dipPct:5,priceInrPerGram:13000};
 assert.equal(pendingAlertDisposition(event,enabled,'2026-12-09'),'pending');
 assert.equal(pendingAlertDisposition(event,enabled,'2026-12-10'),'expired');
 assert.equal(pendingAlertDisposition(event,{...enabled,gold:{enabled:true,dipPct:5.01}},today),'cancelled');
 assert.equal(pendingAlertDisposition({...event,priceInrPerGram:0},enabled,today),'cancelled');
});
test('malformed preference identity fails closed before any simulation',async t=>{
 const {env,save,history,prefs}=await setup(t);await save('alice',enabled);
 await runConfiguredAlerts(report,today,env);
 await writeFile(join(prefs,'A'.repeat(64)+'.json'),JSON.stringify({id:'bob',userId:'bob',revision:'r1',preferences:enabled}));
 await assert.rejects(runConfiguredAlerts(report,today,{...env,BULLION_ALERT_SIMULATE:'true'}),/identity/);
 assert.ok((await new AlertHistory(history).read('alice')).every(e=>e.deliveryStatus==='pending'));
});
test('storage failure rejects run and subsequent retry is idempotent',async t=>{
 const {env,save,history}=await setup(t);await save('alice',enabled);
 await writeFile(history,'not a directory');
 await assert.rejects(runConfiguredAlerts(report,today,{...env,BULLION_ALERT_SIMULATE:'true'}));
 await rm(history);
 assert.deepEqual(await runConfiguredAlerts(report,today,{...env,BULLION_ALERT_SIMULATE:'true'}),{accounts:1,created:3,simulated:3});
 assert.deepEqual(await runConfiguredAlerts(report,today,{...env,BULLION_ALERT_SIMULATE:'true'}),{accounts:1,created:0,simulated:0});
});
test('terminal cancellation cannot be changed to simulated',async t=>{
 const {history}=await setup(t);
 const store=new AlertHistory(history);
 await runAlerts({report,today,accounts:[{id:'alice',preferences:enabled}],history:store});
 await store.transitionPending('alice','monthly:2026-12','cancelled');
 await assert.rejects(store.simulateDelivery('alice','monthly:2026-12'),/transition/);
});
