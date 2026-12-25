import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm, lstat, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { auxiliaryId, claimId } from '../apps/worker/src/cosmos-alert-store.js';
import { createBackup, openCosmosRecovery, sealCosmosRecovery } from './private-backup.mjs';
import { convertJsonSnapshot, convertCosmosExport, verifyCapsule, rehearseRecovery, MemoryRecoveryGateway,
  createMigrationArchive, createCosmosArchive, verifyRecoveryArchive, rehearseRecoveryArchive, prepareImportFile, verifyTargetExport } from './cosmos-recovery.mjs';

const hash = value=>createHash('sha256').update(value).digest('hex');
const user='alice', other='बॉब', date='2026-12-05', event='monthly:2026-12';
const key1=Buffer.alloc(32,11).toString('base64'), key2=Buffer.alloc(32,12).toString('base64');
const name=u=>hash(u).toUpperCase()+'.json';
const ledger=(u,name='Current')=>({id:u,userId:u,email:'fixture@example.test',profile:{name,dob:null},targets:{gold:1.25,silver:250},
  purchases:[{id:'purchase-1',metal:'gold',date,weightGrams:1.125,totalPaid:15212.33,notes:'preserve fixture'}],updatedAt:'2026-12-05T00:00:00Z',schemaVersion:1});
const prefs=(u)=>({id:u,userId:u,revision:'pref-1',preferences:{gold:{enabled:true,dipPct:5},silver:{enabled:false,dipPct:5},monthlyReminder:true,emailDelivery:true},
  verifiedDeliveryEmail:'fixture@example.test'});
const history=(u)=>({accountId:u,events:[{id:event,type:'monthly-reminder',createdDate:date,deliveryStatus:'delivery-uncertain'}]});
const claimName=(u,e=event)=>'alert-claims/'+hash(JSON.stringify([u,e]))+'.claim';
const stringify=o=>typeof o==='string'?o:JSON.stringify(o);
const entry=(path,o)=>({path,bytes:Buffer.from(stringify(o))});
const backup=d=>{const content=JSON.stringify(d);return {content,sha256:hash(content).toUpperCase()};};
function source(users=[user,other]) {
  const files=[];
  for(const u of users) {
    const current={...ledger(u),revision:'rev-current'};
    files.push(entry(name(u),current),entry(name(u)+'.backup',backup({...ledger(u,'Previous'),revision:'rev-before'})),
      entry('alert-preferences/'+name(u),prefs(u)),entry('alert-preferences/'+name(u)+'.backup',backup({...prefs(u),revision:'old'})),
      entry('alert-history/'+hash(u)+'.alerts.json',history(u)),entry(claimName(u),u===user?'':{version:1,claimedAt:'2026-12-05T02:30:00Z'}));
  }
  return {files};
}
const exportBytes=(documents)=>Buffer.from(JSON.stringify({version:1,partitionKey:'/userId',documents}));
const doc=(docs,u,kind)=>docs.find(d=>d.userId===u&&(d.kind??'ledger')===kind);
function replace(snapshot,path,object) {snapshot.files=snapshot.files.map(f=>f.path===path?entry(path,object):f);return snapshot;}
function drop(snapshot,path) {snapshot.files=snapshot.files.filter(f=>f.path!==path);return snapshot;}
const one=()=>source([user]);

test('JSON migration preserves both accounts, purchases, targets, prior ledgers, preference backups, full histories and claims',()=>{
  const capsule=convertJsonSnapshot(source()),docs=verifyCapsule(capsule);
  assert.equal(docs.length,14);
  assert.deepEqual(doc(docs,user,'ledger'),{...ledger(user),ttl:-1});
  assert.deepEqual(doc(docs,other,'ledger-backup').content,ledger(other,'Previous'));
  assert.deepEqual(doc(docs,user,'alert-preferences').preferences,prefs(user).preferences);
  assert.deepEqual(doc(docs,user,'alert-preferences').verifiedDeliveryEmail,prefs(user).verifiedDeliveryEmail);
  assert.deepEqual(doc(docs,other,'alert-preferences-backup').preferences,prefs(other).preferences);
  assert.deepEqual(doc(docs,other,'alert-history').events,history(other).events);
  assert.equal(doc(docs,user,'delivery-claim').id,claimId(user,event));
  assert.equal(doc(docs,user,'delivery-claim').claimedAt,null);
  assert.equal(doc(docs,user,'delivery-claim').legacyClaimSha256,hash(''));
  assert.equal(doc(docs,other,'delivery-claim').claimedAt,'2026-12-05T02:30:00Z');
  assert.ok(docs.every(d=>d.ttl===-1&&!('revision' in d)));
  assert.ok(docs.filter(d=>d.kind==='recovery-hold').every(d=>d.reason==='recovery-reconciliation-required'));
});
test('identity collision suffix and Unicode partition keys preserve exact user isolation',()=>{
  const id='__bullioniq-v1-recovery-hold';
  const docs=verifyCapsule(convertJsonSnapshot(source([id,other])));
  assert.equal(doc(docs,id,'recovery-hold').id,auxiliaryId(id,'recovery-hold'));
  assert.notEqual(doc(docs,id,'recovery-hold').id,id);
  assert.equal(doc(docs,other,'ledger').id,other);
});
test('unmatched hash-only legacy claim blocks migration instead of silently dropping it',()=>{
  const s=one();s.files.push(entry(claimName('unknown'),'partial'));
  assert.throws(()=>convertJsonSnapshot(s),/UNMATCHED_LEGACY_CLAIM/);
});
test('partial known claim is retained, and missing claim for terminal delivery fails closed',()=>{
  const s=replace(one(),claimName(user),'{truncated');
  const claim=doc(verifyCapsule(convertJsonSnapshot(s)),user,'delivery-claim');
  assert.equal(claim.claimedAt,null);assert.equal(claim.legacyClaimSha256,hash('{truncated'));
  assert.throws(()=>convertJsonSnapshot(drop(one(),claimName(user))),/TERMINAL_EVENT_WITHOUT_CLAIM/);
});
test('duplicate source paths, cross-account filename and damaged historical content are rejected',()=>{
  const s=one();s.files.push(s.files[0]);assert.throws(()=>convertJsonSnapshot(s),/INVALID_SOURCE_FILE/);
  assert.throws(()=>convertJsonSnapshot(replace(one(),name(user),{...ledger(other),revision:'rev'})),/SOURCE_ACCOUNT_IDENTITY_MISMATCH/);
  assert.throws(()=>convertJsonSnapshot(replace(one(),name(user)+'.backup',{content:'{}',sha256:'bad'})),/SOURCE_BACKUP_CHECKSUM/);
});
test('orphan prior ledger or preference backup cannot be imported as a current record',()=>{
  assert.throws(()=>convertJsonSnapshot(drop(one(),name(user))),/ORPHAN_LEDGER_BACKUP/);
  assert.throws(()=>convertJsonSnapshot(drop(one(),'alert-preferences/'+name(user))),/ORPHAN_PREFERENCES_BACKUP/);
});
test('duplicate purchase IDs, invalid date, weight, target and unsupported account id block conversion',()=>{
  for(const change of [
    {purchases:[ledger(user).purchases[0],ledger(user).purchases[0]]},
    {purchases:[{...ledger(user).purchases[0],date:'2026-02-30'}]},
    {purchases:[{...ledger(user).purchases[0],weightGrams:1.0001}]},
    {targets:{gold:100001,silver:0}}
  ]) assert.throws(()=>convertJsonSnapshot(replace(one(),name(user),{...ledger(user),...change,revision:'rev'})),/INVALID_/);
  assert.throws(()=>convertJsonSnapshot(source(['a/b'])),/UNSUPPORTED_ACCOUNT_ID/);
});
test('decimal finance values are not silently rounded by JavaScript',()=>{
  const raw=JSON.stringify({...ledger(user),revision:'rev'}).replace('15212.33','15212.33000000000001');
  assert.throws(()=>convertJsonSnapshot(replace(one(),name(user),raw)),/UNSAFE_NUMERIC_PRECISION/);
  const safe=JSON.stringify({...ledger(user),revision:'rev'}).replace('15212.33','1521233e-2');
  assert.equal(doc(verifyCapsule(convertJsonSnapshot(replace(one(),name(user),safe))),user,'ledger').purchases[0].totalPaid,15212.33);
});
test('legacy missing opt-in is explicitly false, invalid recipient binding is never enabled',()=>{
  const p=prefs(user);delete p.preferences.emailDelivery;delete p.verifiedDeliveryEmail;
  const d=doc(verifyCapsule(convertJsonSnapshot(replace(one(),'alert-preferences/'+name(user),p))),user,'alert-preferences');
  assert.equal(d.preferences.emailDelivery,false);assert.equal(d.verifiedDeliveryEmail,null);
  assert.throws(()=>convertJsonSnapshot(replace(one(),'alert-preferences/'+name(user),{...prefs(user),verifiedDeliveryEmail:'bad'})),/INVALID_DELIVERY_BINDING/);
});
test('invalid history identity, duplicate events and private extra event fields are rejected',()=>{
  const path='alert-history/'+hash(user)+'.alerts.json';
  assert.throws(()=>convertJsonSnapshot(replace(one(),path,history(other))),/SOURCE_HISTORY_IDENTITY_MISMATCH/);
  assert.throws(()=>convertJsonSnapshot(replace(one(),path,{accountId:user,events:[...history(user).events,...history(user).events]})),/INVALID_HISTORY_EVENT/);
  assert.throws(()=>convertJsonSnapshot(replace(one(),path,{accountId:user,events:[{...history(user).events[0],recipient:'secret@example.test'}]})),/INVALID_MONTHLY_EVENT/);
});
test('Cosmos export strips ONLY provider metadata, recreates holds, preserves known claim without history',()=>{
  const documents=verifyCapsule(convertJsonSnapshot(source())).filter(d=>d.kind!=='recovery-hold'&&d.kind!=='alert-history');
  const capsule=convertCosmosExport(exportBytes(documents.map(d=>({...d,_etag:'"old"',_ts:23,_rid:'metadata',_self:'metadata',_attachments:'metadata'}))));
  const restored=verifyCapsule(capsule);
  assert.equal(restored.length,12);
  assert.equal(doc(restored,user,'delivery-claim').id,claimId(user,event));
  assert.equal(doc(restored,user,'ledger')._etag,undefined);
  assert.ok(doc(restored,other,'recovery-hold'));
});
test('duplicate Cosmos identities, unknown kind, positive TTL and wrong export partition are refused',()=>{
  const docs=verifyCapsule(convertJsonSnapshot(one()));
  assert.throws(()=>convertCosmosExport(exportBytes([...docs,docs[0]])),/DUPLICATE_DOCUMENT/);
  assert.throws(()=>convertCosmosExport(exportBytes([{...docs[0],kind:'unknown'}])),/INVALID_KIND_OR_TTL/);
  assert.throws(()=>convertCosmosExport(exportBytes([{...ledger(user),ttl:5}])),/INVALID_TTL/);
  assert.throws(()=>convertCosmosExport(Buffer.from(JSON.stringify({version:1,partitionKey:'/id',documents:docs}))),/INVALID_EXPORT_CONTRACT/);
});
test('Cosmos typed backup and claim IDs cannot cross accounts, malformed hold rejects recovery',()=>{
  const docs=verifyCapsule(convertJsonSnapshot(one()));
  const backupDoc=doc(docs,user,'ledger-backup'),claim=doc(docs,user,'delivery-claim'),hold=doc(docs,user,'recovery-hold');
  assert.throws(()=>convertCosmosExport(exportBytes([{...backupDoc,content:ledger(other)}])),/LEDGER_IDENTITY_OR_FIELDS/);
  assert.throws(()=>convertCosmosExport(exportBytes([{...claim,id:'wrong'}])),/DOCUMENT_IDENTITY_MISMATCH/);
  assert.throws(()=>convertCosmosExport(exportBytes([{...hold,reason:'released'}])),/INVALID_RECOVERY_HOLD/);
});
test('oversize current/prior pair is rejected before atomic Cosmos ledger limit',()=>{
  const normal=ledger(user);const large={...normal,purchases:[{...normal.purchases[0],notes:'x'.repeat(930000)}]};
  const now={...large,ttl:-1};
  const prev={id:auxiliaryId(user,'ledger-backup'),userId:user,kind:'ledger-backup',ttl:-1,content:large};
  assert.throws(()=>convertCosmosExport(exportBytes([now,prev])),/ATOMIC_LEDGER_SIZE_LIMIT/);
});
test('manifest rejects changed body, changed digest, record order and missing hold',()=>{
  let c=convertJsonSnapshot(one());c.records[0].document.userId='different';
  assert.throws(()=>verifyCapsule(c),/DOCUMENT_CHECKSUM_MISMATCH/);
  c=convertJsonSnapshot(one());c.manifestSha256='0'.repeat(64);assert.throws(()=>verifyCapsule(c),/MANIFEST_CHECKSUM_MISMATCH/);
  c=convertJsonSnapshot(one());c.records.reverse();assert.throws(()=>verifyCapsule(c),/MANIFEST_ORDER_OR_NORMALIZATION/);
  c=convertJsonSnapshot(one());c.records=c.records.filter(r=>r.document.kind!=='recovery-hold');
  assert.throws(()=>verifyCapsule(c),/RECOVERY_HOLD_MISSING/);
});
test('recovery creates holds first, isolates users, and verifies complete read-back with no external networking',async()=>{
  const c=convertJsonSnapshot(source()),g=new MemoryRecoveryGateway(),order=[];
  const original=g.create.bind(g);g.create=async d=>{order.push(d.kind);await original(d);};
  const result=await rehearseRecovery(c,g);
  assert.deepEqual(order.slice(0,2),['recovery-hold','recovery-hold']);
  assert.equal(result.accounts,2);assert.equal(result.documents,14);
  assert.equal(result.readBackVerified,true);assert.equal(result.liveCosmosVerified,false);
  assert.equal(result.liveDeliveryReviewRequired,true);
  assert.ok(!JSON.stringify(result).includes('fixture@example.test'));
  assert.equal(doc(await g.list(),other,'ledger').id,other);
  await assert.rejects(rehearseRecovery(c,g),/RECOVERY_TARGET_NOT_EMPTY/);
});
test('wrong target partition, TTL or preexisting item fails before any create',async()=>{
  const c=convertJsonSnapshot(one());
  for(const metadata of [{partitionKey:'/id',defaultTtl:null},{partitionKey:'/userId',defaultTtl:600}]) {
    const g={probe:async()=>metadata,list:async()=>[],create:async()=>assert.fail('must not write')};
    await assert.rejects(rehearseRecovery(c,g),/INCOMPATIBLE_RECOVERY_TARGET/);
  }
  const g=new MemoryRecoveryGateway();await g.create({id:'x',userId:'x'});
  await assert.rejects(rehearseRecovery(c,g),/RECOVERY_TARGET_NOT_EMPTY/);
});
test('aborted restore leaves holds but never claims success; retry on partially populated target refused',async()=>{
  const c=convertJsonSnapshot(source()),g=new MemoryRecoveryGateway(),original=g.create.bind(g);
  g.create=async d=>{if(d.kind!=='recovery-hold')throw new Error('fixture interruption');await original(d);};
  await assert.rejects(rehearseRecovery(c,g),/fixture interruption/);
  assert.equal((await g.list()).length,2);assert.ok((await g.list()).every(d=>d.kind==='recovery-hold'));
  await assert.rejects(rehearseRecovery(c,g),/RECOVERY_TARGET_NOT_EMPTY/);
});
test('read-back corruption of a valid financial amount fails integrity verification',async()=>{
  const c=convertJsonSnapshot(one()),g=new MemoryRecoveryGateway(),original=g.create.bind(g);
  g.create=async d=>{if(!d.kind)d.purchases[0].totalPaid+=1;await original(d);};
  await assert.rejects(rehearseRecovery(c,g),/RECOVERY_READBACK_MISMATCH/);
});
async function fsFixture(t) {
  const parent=await mkdtemp(join(tmpdir(),'bullioniq-cosmos-recovery-'));
  t.after(()=>rm(parent,{recursive:true,force:true}));
  const root=join(parent,'source');await mkdir(root,{mode:0o700});
  for(const d of ['alert-preferences','alert-history','alert-claims'])await mkdir(join(root,d),{mode:0o700});
  for(const f of source().files)await writeFile(join(root,f.path),f.bytes,{mode:0o600});
  return {parent,root,jsonArchive:join(parent,'json.biq'),cosmosArchive:join(parent,'cosmos.biq'),exportPath:join(parent,'export.json')};
}
test('F75 archive authenticates end-to-end, migration capsule encrypted with independent key and rehearsed',async t=>{
  const f=await fsFixture(t);
  await createBackup(f.root,f.jsonArchive,key1,{offline:true});
  await assert.rejects(createMigrationArchive(f.jsonArchive,f.cosmosArchive,key1,key2),/OFFLINE_CONFIRMATION_REQUIRED/);
  await assert.rejects(createMigrationArchive(f.jsonArchive,f.cosmosArchive,key1,key1,{offline:true}),/INDEPENDENT_RECOVERY_KEY_REQUIRED/);
  const r=await createMigrationArchive(f.jsonArchive,f.cosmosArchive,key1,key2,{offline:true});
  assert.equal(r.documents,14);assert.equal(r.accounts,2);
  const contents=await readFile(f.cosmosArchive);assert.ok(!contents.includes('fixture@example.test'));assert.equal((await lstat(f.cosmosArchive)).mode&0o077,0);
  await assert.rejects(verifyRecoveryArchive(f.cosmosArchive,key1),/authentication failed/);
  await assert.rejects(createMigrationArchive(f.jsonArchive,f.cosmosArchive,key1,key2,{offline:true}),/already exists/);
  assert.deepEqual(await readFile(f.cosmosArchive),contents);
  assert.equal((await rehearseRecoveryArchive(f.cosmosArchive,key2)).readBackVerified,true);
  assert.equal((await verifyRecoveryArchive(f.cosmosArchive,key2)).integrityVerified,true);
});
test('protected Cosmos export to recovery archive, no overwrites and rejects public-readable input',async t=>{
  const f=await fsFixture(t);
  const docs=verifyCapsule(convertJsonSnapshot(source()));
  await writeFile(f.exportPath,exportBytes(docs),{mode:0o644});
  await assert.rejects(createCosmosArchive(f.exportPath,f.cosmosArchive,key2,{offline:true}),/owner-only/);
  await chmod(f.exportPath,0o600);
  const r=await createCosmosArchive(f.exportPath,f.cosmosArchive,key2,{offline:true});assert.equal(r.source,'cosmos-export-v1');
  assert.equal((await rehearseRecoveryArchive(f.cosmosArchive,key2)).documents,14);
});
test('wrong archive format, changed ciphertext and authenticated altered manifest are refused',async t=>{
  const f=await fsFixture(t);await createBackup(f.root,f.jsonArchive,key1,{offline:true});
  await assert.rejects(verifyRecoveryArchive(f.jsonArchive,key1),/authentication failed/);
  const c=convertJsonSnapshot(one());
  const ciphertext=JSON.parse(sealCosmosRecovery(c,key2));
  const bit=Buffer.from(ciphertext.ciphertext,'base64');bit[0]^=1;ciphertext.ciphertext=bit.toString('base64');
  await writeFile(f.cosmosArchive,JSON.stringify(ciphertext),{mode:0o600});
  await assert.rejects(verifyRecoveryArchive(f.cosmosArchive,key2),/authentication failed/);
  c.manifestSha256='0'.repeat(64);
  await writeFile(f.cosmosArchive,sealCosmosRecovery(c,key2),{mode:0o600});
  await assert.rejects(verifyRecoveryArchive(f.cosmosArchive,key2),/MANIFEST_CHECKSUM_MISMATCH/);
  assert.throws(()=>openCosmosRecovery(sealCosmosRecovery(c,key2),key1),/authentication failed/);
});
test('private CLI rejects public CI and sanitizes paths and credentials on failure',()=>{
  const cli=fileURLToPath(new URL('./cosmos-recovery.mjs',import.meta.url));
  const env={...process.env,BULLION_COSMOS_RECOVERY_KEY_BASE64:'PRIVATE_KEY_SENTINEL'};
  for(const ci of ['true','false']){
    const r=spawnSync(process.execPath,[cli,'verify','/private/SENSITIVE_PATH_SENTINEL'],{encoding:'utf8',env:{...env,GITHUB_ACTIONS:ci}});
    assert.equal(r.status,1);assert.ok(!r.stderr.includes('SENSITIVE_PATH_SENTINEL'));assert.ok(!r.stderr.includes('PRIVATE_KEY_SENTINEL'));
    if(ci==='true')assert.match(r.stderr,/PRIVATE_COMMAND_DISABLED_IN_CI/);
  }
});

test('explicit owner-only import handoff is created only after verification and full rehearsal, with holds first',async t=>{
  const f=await fsFixture(t);await createBackup(f.root,f.jsonArchive,key1,{offline:true});
  await createMigrationArchive(f.jsonArchive,f.cosmosArchive,key1,key2,{offline:true});
  const target=join(f.parent,'private-import.json');
  await assert.rejects(prepareImportFile(f.cosmosArchive,target,key2,{offline:true}),/EXPLICIT_PRIVATE_PLAINTEXT_REQUIRED/);
  await assert.rejects(lstat(target),{code:'ENOENT'});
  const r=await prepareImportFile(f.cosmosArchive,target,key2,{offline:true,privatePlaintext:true});
  assert.equal(r.status,'private_import_file_prepared');assert.equal(r.privatePlaintext,true);
  assert.equal((await lstat(target)).mode&0o077,0);
  const raw=JSON.parse(await readFile(target,'utf8'));
  assert.ok(raw.documents.slice(0,2).every(d=>d.kind==='recovery-hold'));
  assert.equal(verifyCapsule(convertCosmosExport(await readFile(target))).length,14);
  await assert.rejects(prepareImportFile(f.cosmosArchive,target,key2,{offline:true,privatePlaintext:true}),/already exists/);
});

test('complete target export verifies independent document equality despite ordering and native metadata',()=>{
  const c=convertJsonSnapshot(source()),docs=verifyCapsule(c);
  const raw=exportBytes(docs.reverse().map(d=>({...d,_etag:'"new"',_rid:'fixture',_ts:1})));
  const r=verifyTargetExport(c,raw);assert.equal(r.status,'offline_target_export_verified');assert.equal(r.readBackVerified,true);
  assert.equal(r.documents,14);assert.equal(r.liveCosmosVerified,false);
});
test('target comparison refuses missing hold, missing/extra account, changed purchase or TTL without rebuilding them',()=>{
  const c=convertJsonSnapshot(source()),docs=verifyCapsule(c);
  assert.throws(()=>verifyTargetExport(c,exportBytes(docs.filter(d=>d.kind!=='recovery-hold'))),/RECOVERY_HOLD_MISSING/);
  assert.throws(()=>verifyTargetExport(c,exportBytes(docs.filter(d=>d.userId!==other))),/TARGET_EXPORT_MISMATCH/);
  const changed=structuredClone(docs);doc(changed,user,'ledger').purchases[0].totalPaid+=3;
  assert.throws(()=>verifyTargetExport(c,exportBytes(changed)),/TARGET_EXPORT_MISMATCH/);
  const noTtl=structuredClone(docs);delete noTtl[0].ttl;
  assert.throws(()=>verifyTargetExport(c,exportBytes(noTtl)),/TARGET_TTL_MISSING_OR_INVALID/);
  const extra=verifyCapsule(convertJsonSnapshot(source(['charlie'])));
  assert.throws(()=>verifyTargetExport(c,exportBytes([...docs,...extra])),/TARGET_EXPORT_MISMATCH/);
});
