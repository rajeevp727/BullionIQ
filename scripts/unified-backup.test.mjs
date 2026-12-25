import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,readFile,rm,readdir,chmod,link,symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { createUnifiedBackup,verifyUnifiedBackup,restoreUnifiedBackup } from './unified-backup.mjs';
import { sealUnifiedBackup,openUnifiedBackup,sealCosmosRecovery,REVIEW_MARKER } from './private-backup.mjs';
import { emptyAccount,accountBackup,filename,MARKER,FORMAT,UnifiedAccountStore } from '../apps/worker/src/unified-account-store.js';
import { runConfiguredAlerts } from '../apps/worker/src/run-alerts.js';

async function setup(t) {
  const home=await mkdtemp(join(tmpdir(),'bullion-unified-backup-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const root=join(home,'source'),archive=join(home,'backup.enc'),target=join(home,'restored'),key=randomBytes(32).toString('base64');
  await mkdir(root,{mode:0o700});
  await writeFile(join(root,MARKER),FORMAT,{mode:0o600});
  const data=id=>{
    const doc={...emptyAccount(id),ledger:{id,userId:id,revision:'r2',purchases:[{totalPaid:1234}]},
      preferences:{id,userId:id,revision:'p2',preferences:{gold:{enabled:true,dipPct:5},silver:{enabled:false,dipPct:5},monthlyReminder:false,emailDelivery:true},verifiedDeliveryEmail:id+'@example.test'},
      events:[{id:'claim-1',deliveryStatus:'provider-accepted'}],claims:[{eventId:'claim-1',claimedAt:'2026-12-05T00:00:00Z'}]};
    doc.ledgerBackup=accountBackup({...doc.ledger,revision:'r1'});
    doc.preferencesBackup=accountBackup({...doc.preferences,revision:'p1'});
    return doc;
  };
  const raw=JSON.stringify(data('alice')).replace('"totalPaid":1234','"totalPaid":1234.1234567890123456789012345');
  await writeFile(join(root,filename('alice')),raw,{mode:0o600});
  await writeFile(join(root,filename('bob')),JSON.stringify({...data('bob'),recoveryHold:true}),{mode:0o600});
  return {home,root,archive,target,key,raw,create:()=>createUnifiedBackup(root,archive,key,{offline:true})};
}
test('encrypted unified snapshot restores exact two-account bytes, revisions, history and claims',async t=>{
  const f=await setup(t), summary=await f.create();
  assert.equal(summary.accounts,2);
  assert.deepEqual(await verifyUnifiedBackup(f.archive,f.key),summary);
  const encrypted=await readFile(f.archive,'utf8');
  assert.ok(!encrypted.includes('alice')&&!encrypted.includes('1234.123'));
  const restored=await restoreUnifiedBackup(f.archive,f.target,f.key,{apply:true,offline:true});
  assert.equal(restored.liveDeliveryReviewRequired,true);
  for(const id of ['alice','bob'])assert.deepEqual(await readFile(join(f.target,filename(id))),await readFile(join(f.root,filename(id))));
  const store=new UnifiedAccountStore(f.target), data=await store.read('alice');
  assert.equal(data.ledger.revision,'r2');assert.equal(data.preferences.revision,'p2');
  assert.equal(data.events[0].deliveryStatus,'provider-accepted');assert.equal(data.claims[0].eventId,'claim-1');
  assert.equal((await store.read('bob')).recoveryHold,true);
  assert.match(await readFile(join(f.target,filename('alice')),'utf8'),/1234\.1234567890123456789012345/);
  assert.ok((await readdir(f.target)).includes(REVIEW_MARKER));
});
test('dry run is non-destructive and apply requires offline confirmation',async t=>{
  const f=await setup(t);await f.create();
  assert.equal((await restoreUnifiedBackup(f.archive,f.target,f.key)).applied,false);
  await assert.rejects(readFile(f.target),{code:'ENOENT'});
  await assert.rejects(restoreUnifiedBackup(f.archive,f.target,f.key,{apply:true}),/STOP_API_AND_WORKER/);
  await assert.rejects(createUnifiedBackup(f.root,join(f.home,'another.enc'),f.key),/STOP_API_AND_WORKER/);
});
test('wrong key, modified ciphertext, and legacy authenticated domain cannot restore',async t=>{
  const f=await setup(t);await f.create();
  await assert.rejects(verifyUnifiedBackup(f.archive,randomBytes(32).toString('base64')),/authentication failed/);
  const encrypted=JSON.parse(await readFile(f.archive,'utf8'));
  const bytes=Buffer.from(encrypted.ciphertext,'base64');bytes[0]^=1;encrypted.ciphertext=bytes.toString('base64');
  await writeFile(f.archive,JSON.stringify(encrypted));
  await assert.rejects(restoreUnifiedBackup(f.archive,f.target,f.key,{apply:true,offline:true}),/authentication failed/);
  await writeFile(f.archive,sealCosmosRecovery({version:1},f.key));
  await assert.rejects(verifyUnifiedBackup(f.archive,f.key),/authentication failed/);
  await assert.rejects(readFile(f.target),{code:'ENOENT'});
});
test('authenticated but inconsistent manifest cannot restore',async t=>{
  const f=await setup(t);await f.create();
  const manifest=openUnifiedBackup(await readFile(f.archive),f.key);
  manifest.files.find(e=>e.name===filename('alice')).size++;
  await writeFile(f.archive,sealUnifiedBackup(manifest,f.key));
  await assert.rejects(restoreUnifiedBackup(f.archive,f.target,f.key,{apply:true,offline:true}),/FILE_INTEGRITY_MISMATCH/);
  await assert.rejects(readFile(f.target),{code:'ENOENT'});
});
test('locks, temporary files and unexpected directory entries prevent snapshot',async t=>{
  const f=await setup(t);
  for(const name of [filename('alice')+'.lock',filename('alice')+'.tmp','unknown']) {
    const p=join(f.root,name);await writeFile(p,'',{mode:0o600});
    await assert.rejects(f.create(),/UNEXPECTED_ENTRY_STOP_WRITERS/);await rm(p);
  }
  await assert.rejects(readFile(f.archive),{code:'ENOENT'});
});
test('symlinks, hardlinks, unsafe modes and account identity mismatch fail closed',async t=>{
  const f=await setup(t),a=join(f.root,filename('alice')),b=join(f.root,filename('bob'));
  await chmod(a,0o644);await assert.rejects(f.create(),/UNSAFE_STORAGE_ENTRY/);await chmod(a,0o600);
  const alias=join(f.home,'alias');await link(a,alias);await assert.rejects(f.create(),/UNSAFE_STORAGE_ENTRY/);await rm(alias);
  await rm(a);await symlink(b,a);await assert.rejects(f.create(),/UNSAFE_STORAGE_ENTRY/);await rm(a);
  await writeFile(a,await readFile(b),{mode:0o600});await assert.rejects(f.create(),/ACCOUNT_FILENAME_MISMATCH/);
});
test('archive and existing destination are never overwritten',async t=>{
  const f=await setup(t);await f.create();const before=await readFile(f.archive);
  await assert.rejects(f.create(),/already exists/);
  await mkdir(f.target,{mode:0o700});await writeFile(join(f.target,'keep'),'original',{mode:0o600});
  await assert.rejects(restoreUnifiedBackup(f.archive,f.target,f.key,{apply:true,offline:true}),/already exists/);
  assert.equal(await readFile(join(f.target,'keep'),'utf8'),'original');assert.deepEqual(await readFile(f.archive),before);
  await assert.rejects(createUnifiedBackup(f.root,join(f.root,'bad.enc'),f.key,{offline:true}),/SEPARATE/);
});
test('restored root blocks live delivery before any transport call',async t=>{
  const f=await setup(t);await f.create();await restoreUnifiedBackup(f.archive,f.target,f.key,{apply:true,offline:true});
  const env={BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_STORAGE_PROVIDER:'UnifiedJson',BULLION_ALERT_UNIFIED_DIR:f.target,
    BULLION_ALERT_SIMULATE:'false',BULLION_ALERT_EMAIL_ENABLED:'true',BULLION_TRISEND_MESSAGING_ORIGIN:'https://identity.example.test',
    BULLION_TRISEND_MESSAGING_API_KEY:'synthetic'};
  await assert.rejects(runConfiguredAlerts({},'2026-12-05',env,()=>assert.fail('unexpected network')),/review|reconcil/i);
  assert.equal(await readFile(join(f.target,filename('alice')),'utf8'),f.raw);
});
