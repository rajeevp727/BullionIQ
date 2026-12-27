import test from 'node:test';
import assert from 'node:assert/strict';
import { initialAccount, decodeAccount, changeLedger, restoreLedger, changeAlerts, collectLocalAlerts, indiaToday, combineImportedAccount } from './account-json.js';
import { validatePurchase } from './purchase-ledger.js';
const purchase=validatePurchase({id:'p1',date:'2026-12-05',metal:'gold',purity:'24K',weightGrams:1.234,ratePerGram:10000});
test('single account envelope roundtrips ledger, backup, settings, alert history and owner',()=>{
  const a=initialAccount('a');
  const b=changeLedger(a,{purchaseOperation:{upsert:purchase}},a.ledger);
  assert.deepEqual(decodeAccount(JSON.stringify(b),'a'),b);
  assert.equal(b.ledger.purchases[0].weightGrams,1.234);
  assert.equal(b.backup.purchases.length,0);
  assert.throws(()=>decodeAccount(JSON.stringify(b),'b'),/ownership/);
});
test('update and delete succeed without resurrections; previous version retained',()=>{
  const a=initialAccount('a');
  const b=changeLedger(a,{purchaseOperation:{upsert:purchase}},a.ledger);
  const edited={...purchase,notes:'edited'};
  const c=changeLedger(b,{purchaseOperation:{upsert:edited}},b.ledger);
  const d=changeLedger(c,{purchaseOperation:{deleteId:purchase.id}},c.ledger);
  assert.equal(d.ledger.purchases.length,0);
  assert.deepEqual(d.backup.purchases,[edited]);
  assert.throws(()=>changeLedger(d,{purchaseOperation:{upsert:purchase}},b.ledger),/changed/);
});
test('concurrent unrelated invoice additions preserved, stale settings rejected',()=>{
  const a=initialAccount('a');
  const b=changeLedger(a,{purchaseOperation:{upsert:purchase}},a.ledger);
  const c=changeLedger(b,{purchaseOperation:{upsert:{...purchase,id:'p2'}}},a.ledger);
  assert.equal(c.ledger.purchases.length,2);
  const d=changeLedger(c,{targets:{gold:4,silver:250}},c.ledger);
  assert.throws(()=>changeLedger(d,{targets:{gold:9,silver:250}},c.ledger),/changed/);
});
test('revision-bound rollback rejects stale preview and retains previous current',()=>{
  const a=initialAccount('a');
  const b=changeLedger(a,{purchaseOperation:{upsert:purchase}},a.ledger);
  const c=restoreLedger(b,{current:b.ledger,backup:b.backup});
  assert.equal(c.ledger.purchases.length,0);
  assert.deepEqual(c.backup.purchases,[purchase]);
  assert.throws(()=>restoreLedger(c,{current:b.ledger,backup:b.backup}),/changed/);
});
test('alert rules atomically update and email cannot be enabled',()=>{
  const a=initialAccount('a');
  const input={revision:a.alerts.revision,preferences:{...a.alerts.preferences,monthlyReminder:true}};
  const b=changeAlerts(a,input);
  assert.equal(b.alerts.preferences.monthlyReminder,true);
  assert.throws(()=>changeAlerts(b,input),/changed/);
  assert.throws(()=>changeAlerts(b,{revision:b.alerts.revision,preferences:{...b.alerts.preferences,emailDelivery:true}}),/unavailable/);
  assert.deepEqual(b.ledger,a.ledger);
});
test('local India reminder and dip history deduplicate; stale prices never create a dip',()=>{
  const a=initialAccount('a');
  const b=changeAlerts(a,{revision:a.alerts.revision,preferences:{...a.alerts.preferences,monthlyReminder:true,gold:{enabled:true,dipPct:3}}});
  const today='2026-12-05';
  const report={asOfDate:today,gold:{status:'OK',signal:'BUY',asOf:today,priceInrPerGram:10000,drawdownFrom30dHighPct:-4}};
  assert.equal(indiaToday(new Date('2026-12-04T19:00Z')),today);
  const next=collectLocalAlerts(b,report,today);
  assert.equal(next.alerts.history.length,2);
  assert.ok(next.alerts.history.every(e=>e.deliveryStatus==='local-notification'));
  assert.equal(collectLocalAlerts(next,report,today),next);
  assert.equal(collectLocalAlerts(b,{...report,asOfDate:'2026-12-04'},today).alerts.history.length,1);
});
test('import must be same-account valid JSON and keeps previous current and alerts',()=>{
  const a=initialAccount('a');
  const b=changeLedger(a,{purchaseOperation:{upsert:purchase}},a.ledger);
  const c=combineImportedAccount(b,JSON.stringify(a));
  assert.equal(c.ledger.purchases.length,0);
  assert.equal(c.backup.purchases.length,1);
  assert.throws(()=>combineImportedAccount(b,JSON.stringify(initialAccount('b'))),/ownership/);
  assert.throws(()=>combineImportedAccount(b,'{'));
});
test('invalid, duplicate and oversized records are rejected without mutating original',()=>{
  const a=initialAccount('a');
  assert.throws(()=>decodeAccount(JSON.stringify({...a,ledger:{...a.ledger,purchases:[purchase,purchase]}}),'a'),/unique/);
  assert.throws(()=>changeLedger(a,{profile:{name:'x'.repeat(101),dob:''}},a.ledger),/profile/);
  assert.equal(a.ledger.purchases.length,0);
});
test('canonical account supports 5000 purchases, rejects overflow and permits deletion',()=>{
  const purchases=Array.from({length:5000},(_,i)=>({...purchase,id:'p'+i}));
  const a=initialAccount('a',{profile:{name:'',dob:''},targets:{gold:2,silver:200},purchases});
  assert.equal(decodeAccount(JSON.stringify(a),'a').ledger.purchases.length,5000);
  assert.throws(()=>changeLedger(a,{purchaseOperation:{upsert:{...purchase,id:'overflow'}}},a.ledger),/5000/i);
  const deleted=changeLedger(a,{purchaseOperation:{deleteId:'p0'}},a.ledger);
  const replacement=changeLedger(deleted,{purchaseOperation:{upsert:{...purchase,id:'replacement'}}},deleted.ledger);
  assert.equal(replacement.ledger.purchases.length,5000);assert.equal(a.ledger.purchases.length,5000);
});
test('canonical profile clearing preserves fractional and zero targets and rejects stale settings',()=>{
  const a=initialAccount('a');
  const b=changeLedger(a,{profile:{name:'Owner',dob:'2000-01-01'},targets:{gold:0,silver:2.25}},a.ledger);
  const c=changeLedger(b,{profile:{name:'',dob:''}},b.ledger);
  assert.deepEqual(c.ledger.profile,{name:'',dob:''});assert.deepEqual(c.ledger.targets,{gold:0,silver:2.25});
  assert.throws(()=>changeLedger(c,{profile:{name:'Stale',dob:''}},b.ledger),/changed/);
});
