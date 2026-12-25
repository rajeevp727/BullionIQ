import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, readdir, lstat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { filename, MARKER, UnifiedAccountStore } from '../apps/worker/src/unified-account-store.js';
import { createBackup, sealCosmosRecovery } from './private-backup.mjs';
import { convertJsonSnapshot, convertCosmosExport, verifyCapsule } from './cosmos-recovery.mjs';
import { migrateLegacySnapshot,migrateCosmosCapsule,migratePrivateArchive,verifyMigratedArchive } from './unified-migration.mjs';

const sha=x=>createHash('sha256').update(x).digest('hex');
const key=Buffer.alloc(32,11).toString('base64'), wrong=Buffer.alloc(32,12).toString('base64');
const event='monthly:2026-12', date='2026-12-05';
const claimPath=(id,e=event)=>'alert-claims/'+sha(JSON.stringify([id,e]))+'.claim';
const historyPath=id=>'alert-history/'+sha(id)+'.alerts.json';
const ledger=(id,revision='current')=>({id,userId:id,revision,email:id+'@example.test',profile:{name:id,dob:null},
  purchases:[{id:'p1',metal:'gold',weightGrams:1.125,totalPaid:1234.56,date}],targets:{gold:2,silver:200},
  schemaVersion:1,updatedAt:date+'T00:00:00Z'});
const preferences=(id,revision='pref-current')=>({id,userId:id,revision,
  preferences:{gold:{enabled:true,dipPct:5},silver:{enabled:false,dipPct:5},monthlyReminder:true,emailDelivery:true},
  verifiedDeliveryEmail:id+'@example.test'});
const backup=doc=>{const content=JSON.stringify(doc);return {content,sha256:sha(content).toUpperCase()};};
const entry=(path,data)=>({path,bytes:Buffer.from(typeof data==='string'?data:JSON.stringify(data))});
function fixture(ids=['alice','bob']) {
  return {files:ids.flatMap(id=>[
    entry(filename(id),ledger(id)),entry(filename(id)+'.backup',backup(ledger(id,'prior'))),
    entry('alert-preferences/'+filename(id),preferences(id)),entry('alert-preferences/'+filename(id)+'.backup',backup(preferences(id,'pref-prior'))),
    entry(historyPath(id),{accountId:id,events:[{id:event,type:'monthly-reminder',createdDate:date,deliveryStatus:'delivery-uncertain'}]}),
    entry(claimPath(id),id==='alice'?'':{version:1,claimedAt:date+'T01:00:00Z'})
  ])};
}
const get=(plan,id)=>JSON.parse(plan.entries.find(e=>e.name===filename(id)).bytes.toString());
const replace=(snapshot,path,data)=>({files:snapshot.files.map(f=>f.path===path?entry(path,data):f)});
async function setup(t,snapshot=fixture()) {
  const root=await mkdtemp(join(tmpdir(),'bullion-migration-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source=join(root,'split'),archive=join(root,'source.biq'),target=join(root,'unified');
  await mkdir(source,{mode:0o700});
  for(const sub of ['alert-preferences','alert-history','alert-claims'])await mkdir(join(source,sub),{mode:0o700});
  for(const f of snapshot.files)await writeFile(join(source,f.path),f.bytes,{mode:0o600});
  await createBackup(source,archive,key,{offline:true});
  return {root,source,archive,target,snapshot};
}
function cosmosFixture() {
  const original=verifyCapsule(convertJsonSnapshot(fixture()));
  const documents=original.filter(d=>d.kind!=='recovery-hold');
  return convertCosmosExport(Buffer.from(JSON.stringify({version:1,partitionKey:'/userId',documents})),{capture:{
    resourceFingerprint:'a'.repeat(64),containerFingerprint:'b'.repeat(64),sourceDocuments:documents.length,
    observedRu:20,requests:5,capturedAt:date+'T00:00:00Z',strongReads:true,fullScans:2
  }});
}

test('legacy conversion preserves every account section, exact prior revisions and partial claims',()=>{
  const snapshot=fixture(),plan=migrateLegacySnapshot(snapshot);
  assert.equal(plan.entries.length,2);
  for(const id of ['alice','bob']) {
    const data=get(plan,id);
    assert.deepEqual(data.ledger,ledger(id));
    assert.deepEqual(data.ledgerBackup,backup(ledger(id,'prior')));
    assert.deepEqual(data.preferences,preferences(id));
    assert.deepEqual(data.preferencesBackup,backup(preferences(id,'pref-prior')));
    assert.deepEqual(data.events,JSON.parse(snapshot.files.find(f=>f.path===historyPath(id)).bytes).events);
    const original=snapshot.files.find(f=>f.path===claimPath(id)).bytes;
    assert.equal(data.claims[0].legacyClaimSha256,sha(original));
    assert.deepEqual(Buffer.from(data.claims[0].legacyClaimBase64,'base64'),original);
    assert.equal(data.recoveryHold,true);
  }
});
test('legacy conversion preserves exact .NET numeric tokens and backup content',()=>{
  const raw=JSON.stringify(ledger('alice')).replace('1234.56','1234.1234567890123456789012345');
  const plan=migrateLegacySnapshot(replace(fixture(['alice']),filename('alice'),raw));
  assert.match(plan.entries[0].bytes.toString(),/"totalPaid":1234\.1234567890123456789012345/);
});
test('unmatched and missing terminal claims fail closed; partial matching claim is retained',()=>{
  const s=fixture(['alice']);
  assert.throws(()=>migrateLegacySnapshot({files:[...s.files,entry(claimPath('unknown'),'truncated')]}),/UNMATCHED_LEGACY_CLAIM/);
  assert.throws(()=>migrateLegacySnapshot({files:s.files.filter(f=>f.path!==claimPath('alice'))}),/alert history/);
  const data=get(migrateLegacySnapshot(replace(s,claimPath('alice'),'{truncated')),'alice');
  assert.equal(data.claims[0].legacyClaimBase64,Buffer.from('{truncated').toString('base64'));
});
test('source identity, duplicate file, bad backup and orphan previous version fail closed',()=>{
  const s=fixture(['alice']);
  assert.throws(()=>migrateLegacySnapshot(replace(s,filename('alice'),ledger('bob'))),/ACCOUNT_IDENTITY_MISMATCH/);
  assert.throws(()=>migrateLegacySnapshot({files:[...s.files,s.files[0]]}),/INVALID_SOURCE_ENTRY/);
  assert.throws(()=>migrateLegacySnapshot(replace(s,filename('alice')+'.backup',{content:'{}',sha256:'bad'})),/BACKUP_DIGEST_MISMATCH/);
  assert.throws(()=>migrateLegacySnapshot({files:s.files.filter(f=>f.path!==filename('alice'))}),/backup/);
});
test('authenticated F85 capture maps all sections, rotates revisions deterministically and retains holds',()=>{
  const c=cosmosFixture(),plan=migrateCosmosCapsule(c);
  assert.equal(plan.entries.length,2);
  const a=get(plan,'alice'),previous=JSON.parse(a.ledgerBackup.content);
  assert.match(a.ledger.revision,/^migration-[a-f0-9]{64}$/);
  assert.notEqual(a.ledger.revision,previous.revision);
  assert.deepEqual(a.ledger.purchases,ledger('alice').purchases);
  assert.deepEqual(a.preferences.preferences,preferences('alice').preferences);
  assert.equal(a.claims.length,1);
  assert.equal(a.recoveryHold,true);
  assert.equal(migrateCosmosCapsule(c).manifestSha256,plan.manifestSha256);
  assert.throws(()=>migrateCosmosCapsule(convertJsonSnapshot(fixture())),/VERIFIED_F85_CAPTURE_REQUIRED/);
  const noCapture=structuredClone(c);delete noCapture.capture;
  assert.throws(()=>migrateCosmosCapsule(noCapture),/VERIFIED_F85_CAPTURE_REQUIRED/);
});
test('legacy dry run writes nothing; explicit isolated apply reads back exact files without source changes',async t=>{
  const f=await setup(t),before=await readFile(f.archive);
  const dry=await migratePrivateArchive(f.archive,f.target,key,{kind:'legacy'});
  assert.equal(dry.applied,false);await assert.rejects(lstat(f.target),{code:'ENOENT'});
  await assert.rejects(migratePrivateArchive(f.archive,f.target,key,{kind:'legacy',apply:true}),/OFFLINE/);
  await assert.rejects(lstat(f.target),{code:'ENOENT'});
  const result=await migratePrivateArchive(f.archive,f.target,key,{kind:'legacy',apply:true,offline:true});
  assert.equal(result.readBackVerified,true);assert.equal(result.manifestSha256,dry.manifestSha256);
  assert.deepEqual(await verifyMigratedArchive(f.archive,f.target,key,{kind:'legacy',offline:true}),result);
  assert.deepEqual(await readFile(f.archive),before);
  for(const e of f.snapshot.files)assert.deepEqual(await readFile(join(f.source,e.path)),e.bytes);
  for(const name of await readdir(f.target))assert.equal((await lstat(join(f.target,name))).mode&0o077,0);
  const store=new UnifiedAccountStore(f.target);assert.equal((await store.read('alice')).recoveryHold,true);
});
test('wrong key, existing target, tampering, unexpected files and missing marker are rejected',async t=>{
  const f=await setup(t);
  await assert.rejects(migratePrivateArchive(f.archive,f.target,wrong,{kind:'legacy',apply:true,offline:true}),/authentication failed/);
  await assert.rejects(lstat(f.target),{code:'ENOENT'});
  await migratePrivateArchive(f.archive,f.target,key,{kind:'legacy',apply:true,offline:true});
  await assert.rejects(migratePrivateArchive(f.archive,f.target,key,{kind:'legacy',apply:true,offline:true}),/already exists/);
  const path=join(f.target,filename('alice')),raw=await readFile(path);
  await writeFile(path,raw.toString().replace('"current"','"changed"'));
  await assert.rejects(verifyMigratedArchive(f.archive,f.target,key,{kind:'legacy',offline:true}),/TARGET_CONTENT_MISMATCH/);
  await writeFile(path,raw);
  await writeFile(join(f.target,'unexpected'),'x',{mode:0o600});
  await assert.rejects(verifyMigratedArchive(f.archive,f.target,key,{kind:'legacy',offline:true}),/INVENTORY_MISMATCH/);
  await rm(join(f.target,'unexpected'));await rm(join(f.target,MARKER));
  await assert.rejects(verifyMigratedArchive(f.archive,f.target,key,{kind:'legacy',offline:true}));
});
test('encrypted Cosmos archive requires capture and yields isolated readable account files',async t=>{
  const f=await setup(t),archive=join(f.root,'cosmos.biq');
  const bytes=sealCosmosRecovery(cosmosFixture(),key);
  await writeFile(archive,bytes,{mode:0o600});
  const result=await migratePrivateArchive(archive,f.target,key,{kind:'cosmos',apply:true,offline:true});
  assert.equal(result.accounts,2);
  assert.deepEqual(await readFile(archive),bytes);
  assert.equal((await new UnifiedAccountStore(f.target).read('bob')).claims.length,1);
  assert.deepEqual(await verifyMigratedArchive(archive,f.target,key,{kind:'cosmos',offline:true}),result);
});
