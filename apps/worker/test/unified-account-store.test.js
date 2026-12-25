import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, readdir, rm, chmod, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { emptyAccount,filename,FORMAT,MARKER,UnifiedAccountStore,UnifiedAlertHistory,accountBackup } from '../src/unified-account-store.js';
import { runConfiguredAlerts } from '../src/run-alerts.js';

const today = '2026-12-05';
const report = {asOfDate:today,gold:{status:'OK',signal:'BUY',asOf:today,priceInrPerGram:12000,drawdownFrom30dHighPct:-5}};
const accepted = {status:'sent',channel:'email',id:'12345678-1234-1234-1234-1234567890ab',providerMessageId:'fixture'};
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(),'bullion-unified-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await writeFile(join(root,MARKER),FORMAT,{mode:0o600});
  const account = id => ({
    ...emptyAccount(id),
    ledger:{id,userId:id,revision:'l1',profile:{name:id},purchases:[{weightGrams:1.125,totalPaid:1234}]},
    preferences:{id,userId:id,revision:'p1',preferences:{
      gold:{enabled:true,dipPct:5},silver:{enabled:false,dipPct:5},monthlyReminder:true,emailDelivery:true
    },verifiedDeliveryEmail:id+'@example.test'}
  });
  const save = async (id,doc) => writeFile(join(root,filename(id)),JSON.stringify(doc),{mode:0o600});
  const env = {BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_STORAGE_PROVIDER:'UnifiedJson',BULLION_ALERT_UNIFIED_DIR:root,
    BULLION_ALERT_SIMULATE:'true',BULLION_ALERT_EMAIL_ENABLED:'false'};
  return {root,account,save,env,store:new UnifiedAccountStore(root)};
}

test('unified simulation preserves independent ledger and preferences across restart and accounts', async t=>{
  const f=await setup(t), alice=f.account('alice'), bob=f.account('bob');
  alice.ledgerBackup=accountBackup({...alice.ledger,revision:'prior'});
  await f.save('alice',alice); await f.save('bob',bob);
  assert.deepEqual(await runConfiguredAlerts(report,today,f.env),{accounts:2,created:4,simulated:4});
  assert.deepEqual(await runConfiguredAlerts(report,today,f.env),{accounts:2,created:0,simulated:0});
  const restarted=new UnifiedAccountStore(f.root);
  for(const source of [alice,bob]) {
    const saved=await restarted.read(source.accountId);
    assert.deepEqual(saved.ledger,source.ledger);
    assert.deepEqual(saved.ledgerBackup,source.ledgerBackup);
    assert.deepEqual(saved.preferences,source.preferences);
    assert.equal(saved.events.length,2);
    assert.ok(saved.events.every(e=>e.deliveryStatus==='simulated'));
  }
  assert.deepEqual((await readdir(f.root)).sort(),[MARKER,filename('alice'),filename('bob')].sort());
});
test('atomic pre-send claims prevent duplicate delivery across concurrent workers and restarts',async t=>{
  const f=await setup(t); await f.save('alice',f.account('alice'));
  const env={...f.env,BULLION_ALERT_SIMULATE:'false',BULLION_ALERT_EMAIL_ENABLED:'true',
    BULLION_TRISEND_MESSAGING_ORIGIN:'https://identity.example.test',BULLION_TRISEND_MESSAGING_API_KEY:'fixture-key'};
  let sends=0;
  const fetch=async ()=>{
    sends++;
    const current=await f.store.read('alice');
    assert.ok(current.events.some(e=>e.deliveryStatus==='delivery-uncertain'&&current.claims.some(c=>c.eventId===e.id)));
    return new Response(JSON.stringify(accepted));
  };
  await Promise.all([runConfiguredAlerts(report,today,env,fetch),runConfiguredAlerts(report,today,env,fetch)]);
  await runConfiguredAlerts(report,today,env,fetch);
  assert.equal(sends,2);
  const saved=await f.store.read('alice');
  assert.equal(saved.claims.length,2);
  assert.ok(saved.events.every(e=>e.deliveryStatus==='provider-accepted'));
});
test('uncertain outcome and permanent recovery hold cannot trigger replay',async t=>{
  const f=await setup(t); await f.save('alice',f.account('alice'));
  const env={...f.env,BULLION_ALERT_SIMULATE:'false',BULLION_ALERT_EMAIL_ENABLED:'true',
    BULLION_TRISEND_MESSAGING_ORIGIN:'https://identity.example.test',BULLION_TRISEND_MESSAGING_API_KEY:'fixture-key'};
  let calls=0;const fetch=async()=>{calls++;throw new Error('synthetic');};
  assert.equal((await runConfiguredAlerts(report,today,env,fetch)).uncertain,2);
  assert.equal((await runConfiguredAlerts(report,today,env,fetch)).uncertain,0);
  const saved=await f.store.read('alice');saved.recoveryHold=true;await f.save('alice',saved);
  await assert.rejects(runConfiguredAlerts(report,today,env,fetch),/recovery reconciliation/);
  assert.equal(calls,2);
});
test('worker preserves exact .NET ledger number tokens during event updates',async t=>{
  const f=await setup(t), doc=f.account('alice');
  const raw=JSON.stringify(doc).replace('"totalPaid":1234','"totalPaid":1234.1234567890123456789012345');
  await writeFile(join(f.root,filename('alice')),raw,{mode:0o600});
  await runConfiguredAlerts(report,today,f.env);
  assert.match(await readFile(join(f.root,filename('alice')),'utf8'),/"totalPaid":1234\.1234567890123456789012345/);
});
test('rejects wrong ownership, damaged previous version and unsafe file modes without overwriting',async t=>{
  const f=await setup(t), path=join(f.root,filename('alice'));
  await f.save('alice',f.account('bob'));
  const raw=await readFile(path,'utf8');
  await assert.rejects(runConfiguredAlerts(report,today,f.env),/filename mismatch/);
  assert.equal(await readFile(path,'utf8'),raw);
  const doc=f.account('alice');doc.ledgerBackup={content:'{}',sha256:'bad'};
  await f.save('alice',doc);
  await assert.rejects(runConfiguredAlerts(report,today,f.env),/backup/);
  await f.save('alice',f.account('alice'));await chmod(path,0o644);
  await assert.rejects(runConfiguredAlerts(report,today,f.env),/private storage entry/);
});
test('fails closed on missing format marker, symlink account and mixed legacy config',async t=>{
  const f=await setup(t);
  await f.save('bob',f.account('bob'));
  await symlink(join(f.root,filename('bob')),join(f.root,filename('alice')));
  await assert.rejects(runConfiguredAlerts(report,today,f.env),/private storage entry/);
  await rm(join(f.root,filename('alice')));
  await assert.rejects(runConfiguredAlerts(report,today,{...f.env,BULLION_ALERT_HISTORY_DIR:f.root}),/one unified storage root/);
  await rm(join(f.root,MARKER));
  await assert.rejects(f.store.read('bob'));
});
test('worker rereads consent after claim and never overwrites another account section',async t=>{
  const f=await setup(t);await f.save('alice',f.account('alice'));
  const history=new UnifiedAlertHistory(f.store);
  let calls=0;
  const result=await history.process('alice',{today,report},false,{send:async ()=>{
    calls++;
    const doc=await f.store.read('alice');
    doc.preferences.preferences.emailDelivery=false;
    doc.preferences.revision='p2';doc.preferences.verifiedDeliveryEmail=null;
    await f.save('alice',doc);
  }});
  assert.equal(calls,1);assert.equal(result.accepted,1);
  assert.equal((await f.store.read('alice')).preferences.revision,'p2');
});

test('legacy history numeric tokens survive transitions and newly generated events',async t=>{
  const f=await setup(t),doc=f.account('alice');
  doc.events=[{id:'dip:gold:2026-12-05',type:'price-dip',metal:'gold',observationDate:today,createdDate:today,
    priceInrPerGram:1234,dipPct:5,deliveryStatus:'pending'}];
  const raw=JSON.stringify(doc).replace('"priceInrPerGram":1234','"priceInrPerGram":1234.1234567890123456789012345');
  await writeFile(join(f.root,filename('alice')),raw,{mode:0o600});
  await runConfiguredAlerts(report,today,f.env);
  const saved=await readFile(join(f.root,filename('alice')),'utf8');
  assert.match(saved,/"priceInrPerGram":1234\.1234567890123456789012345/);
  assert.ok(JSON.parse(saved).events.every(e=>e.deliveryStatus==='simulated'));
});

test('only UnifiedJson is accepted; retired and mixed provider configs never access network',async t=>{
  const f=await setup(t);await f.save('alice',f.account('alice'));
  const noNetwork=()=>assert.fail('unexpected network');
  for(const env of [
    {...f.env,BULLION_ALERT_STORAGE_PROVIDER:'Cosmos'},
    {...f.env,BULLION_ALERT_STORAGE_PROVIDER:'Json'},
    {...f.env,BULLION_COSMOS_KEY:'not-a-real-key'},
    {...f.env,GITHUB_ACTIONS:'true'}
  ])await assert.rejects(runConfiguredAlerts(report,today,env,noNetwork));
  assert.deepEqual((await f.store.read('alice')).events,[]);
});
test('retired split root cannot be used even with a valid marker',async t=>{
  const f=await setup(t);await f.save('alice',f.account('alice'));
  const {mkdir}=await import('node:fs/promises');
  await mkdir(join(f.root,'alert-preferences'),{mode:0o700});
  await assert.rejects(runConfiguredAlerts(report,today,f.env),/Legacy storage layout/);
});
test('unified pending lifecycle rechecks changed thresholds, opt-out and expiry without replay',async t=>{
  const f=await setup(t),doc=f.account('alice');await f.save('alice',doc);
  const pending={...f.env,BULLION_ALERT_SIMULATE:'false'};
  assert.equal((await runConfiguredAlerts(report,today,pending)).created,2);
  const current=await f.store.read('alice');
  current.preferences.preferences.gold.dipPct=5.1;await f.save('alice',current);
  await runConfiguredAlerts(null,'2027-01-01',f.env);
  const stored=await f.store.read('alice');
  assert.ok(stored.events.every(e=>['cancelled','expired'].includes(e.deliveryStatus)));
  assert.equal((await runConfiguredAlerts(report,today,f.env)).created,0);
});
test('unified existing legacy claim prevents replay when history is missing',async t=>{
  const f=await setup(t),doc=f.account('alice');
  doc.preferences.preferences.monthlyReminder=false;
  doc.claims.push({eventId:'dip:gold:'+today,claimedAt:null,legacyClaimSha256:'a'.repeat(64)});
  await f.save('alice',doc);
  const env={...f.env,BULLION_ALERT_SIMULATE:'false',BULLION_ALERT_EMAIL_ENABLED:'true',
    BULLION_TRISEND_MESSAGING_ORIGIN:'https://identity.example.test',BULLION_TRISEND_MESSAGING_API_KEY:'fixture-key'};
  const result=await runConfiguredAlerts(report,today,env,()=>assert.fail('unexpected send'));
  assert.equal(result.uncertain,1);assert.equal((await f.store.read('alice')).events[0].deliveryStatus,'delivery-uncertain');
});
