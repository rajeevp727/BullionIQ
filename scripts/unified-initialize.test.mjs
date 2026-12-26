import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, writeFile, rm, lstat, chmod, symlink, link } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { initializeEmptyRoot,verifyEmptyRoot } from './unified-initialize.mjs';
import { createUnifiedBackup,verifyUnifiedBackup,restoreUnifiedBackup } from './unified-backup.mjs';
import { runConfiguredAlerts } from '../apps/worker/src/run-alerts.js';
import { UnifiedAccountStore,emptyAccount,MARKER,FORMAT,filename } from '../apps/worker/src/unified-account-store.js';

const accept={apply:true,offline:true,confirmedNoData:true};
async function fixture(t) {
  const home=await mkdtemp(join(tmpdir(),'bullion-clean-init-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  return {home,target:join(home,'new-root')};
}
const absent=async path=>assert.rejects(lstat(path),{code:'ENOENT'});
test('dry run validates a new destination without creating files',async t=>{
  const {home,target}=await fixture(t);
  const result=await initializeEmptyRoot(target);
  assert.equal(result.initialized,false);
  assert.equal(result.accounts,0);assert.equal(result.sourceDataIndependentlyVerified,false);
  assert.deepEqual(await readdir(home),[]);await absent(target);
});
test('apply requires explicit offline and no-legacy-data confirmation',async t=>{
  const {target}=await fixture(t);
  await assert.rejects(initializeEmptyRoot(target,{apply:true,confirmedNoData:true}),/STOP_API_AND_WORKER/);
  await assert.rejects(initializeEmptyRoot(target,{apply:true,offline:true}),/NO_EXISTING_DATA_CONFIRMATION/);
  await absent(target);
});
test('exclusive genesis creates exactly one owner-only marker and no phantom accounts',async t=>{
  const {target}=await fixture(t);
  const result=await initializeEmptyRoot(target,accept);
  assert.equal(result.initialized,true);assert.equal(result.accounts,0);
  assert.equal(result.durableHostVerified,false);assert.equal(result.liveDeploymentVerified,false);
  assert.deepEqual(await readdir(target),[MARKER]);
  assert.deepEqual(await readFile(join(target,MARKER)),Buffer.from(FORMAT));
  assert.equal((await lstat(target)).mode&0o7777,0o700);
  assert.equal((await lstat(join(target,MARKER))).mode&0o7777,0o600);
  const store=new UnifiedAccountStore(target);
  assert.deepEqual(await store.preferenceIds(),[]);
  assert.deepEqual(await store.read('synthetic-a'),emptyAccount('synthetic-a'));
  assert.deepEqual(await store.read('synthetic-b'),emptyAccount('synthetic-b'));
  assert.deepEqual(await runConfiguredAlerts({},'2026-12-26',{BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_UNIFIED_DIR:target,BULLION_ALERT_SIMULATE:'true',BULLION_ALERT_EMAIL_ENABLED:'false'},()=>assert.fail('network not allowed')),{accounts:0,created:0,simulated:0});
  assert.deepEqual(await readdir(target),[MARKER]);
  assert.deepEqual(await verifyEmptyRoot(target,{offline:true}),result);
});
test('existing empty, populated, legacy and already initialized roots are never changed',async t=>{
  const {home,target}=await fixture(t);
  await mkdir(target,{mode:0o700});
  await assert.rejects(initializeEmptyRoot(target,accept),/already exists/);
  assert.deepEqual(await readdir(target),[]);
  await writeFile(join(target,'legacy.json'),'preserve',{mode:0o600});
  await assert.rejects(initializeEmptyRoot(target,accept),/already exists/);
  assert.equal(await readFile(join(target,'legacy.json'),'utf8'),'preserve');
  await absent(join(target,MARKER));
  const good=join(home,'good');await initializeEmptyRoot(good,accept);
  await assert.rejects(initializeEmptyRoot(good,accept),/already exists/);
  assert.deepEqual(await readdir(good),[MARKER]);
});
test('unsafe parents, symlinks, relative paths, and repository destinations fail closed',async t=>{
  const {home,target}=await fixture(t);
  await chmod(home,0o755);
  await assert.rejects(initializeEmptyRoot(target,accept),/owner-only/);
  await chmod(home,0o700);
  const alias=join(home,'alias');await symlink(home,alias);
  await assert.rejects(initializeEmptyRoot(join(alias,'never'),accept),/linked/);
  const symlinkTarget=join(home,'linked-root');await symlink(join(home,'missing'),symlinkTarget);
  await assert.rejects(initializeEmptyRoot(symlinkTarget,accept),/already exists/);
  await assert.rejects(initializeEmptyRoot('invalid-relative-root',accept),/canonical absolute/);
  const repo=fileURLToPath(new URL('../',import.meta.url));
  await assert.rejects(initializeEmptyRoot(join(repo,'should-not-create'),accept),/outside the application repository/);
  await absent(target);
});
test('concurrent initializers cannot overwrite each other',async t=>{
  const {target}=await fixture(t);
  const outcomes=await Promise.allSettled([initializeEmptyRoot(target,accept),initializeEmptyRoot(target,accept)]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(outcomes.filter(r=>r.status==='rejected').length,1);
  assert.equal((await verifyEmptyRoot(target,{offline:true})).accounts,0);
});
test('verification rejects unexpected entries, modified marker, wrong permissions and hardlinks',async t=>{
  const {home,target}=await fixture(t);await initializeEmptyRoot(target,accept);
  await assert.rejects(verifyEmptyRoot(target),/STOP_API_AND_WORKER/);
  const extra=join(target,filename('extra'));
  await writeFile(extra,'preserve',{mode:0o600});
  await assert.rejects(verifyEmptyRoot(target,{offline:true}),/ROOT_NOT_PRISTINE/);
  await rm(extra);
  const marker=join(target,MARKER);
  await writeFile(marker,'wrong\n');
  await assert.rejects(verifyEmptyRoot(target,{offline:true}),/format not initialized/);
  await writeFile(marker,FORMAT);
  await chmod(marker,0o400);
  await assert.rejects(verifyEmptyRoot(target,{offline:true}),/PRIVATE_MARKER_MODE/);
  await chmod(marker,0o600);
  const alias=join(home,'linked-marker');await link(marker,alias);
  await assert.rejects(verifyEmptyRoot(target,{offline:true}),/Invalid private storage entry/);
});
test('empty root can be backed up and restored with a conservative delivery review latch',async t=>{
  const {home,target}=await fixture(t);await initializeEmptyRoot(target,accept);
  const archive=join(home,'snapshot.enc'),restored=join(home,'restored'),key=randomBytes(32).toString('base64');
  const snapshot=await createUnifiedBackup(target,archive,key,{offline:true});
  assert.equal(snapshot.accounts,0);
  assert.deepEqual(await verifyUnifiedBackup(archive,key),snapshot);
  const result=await restoreUnifiedBackup(archive,restored,key,{apply:true,offline:true});
  assert.equal(result.accounts,0);assert.equal(result.liveDeliveryReviewRequired,true);
  assert.deepEqual(await new UnifiedAccountStore(restored).preferenceIds(),[]);
});
test('operator CLI dry run and verification use explicit flags, never private CLI execution in CI',async t=>{
  const {target}=await fixture(t),script=fileURLToPath(new URL('./unified-initialize.mjs',import.meta.url));
  const run=(args,ci='false')=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:ci}});
  assert.equal(run(['initialize',target],'true').status,1);
  assert.equal(run(['initialize',target,'--apply']).status,1);await absent(target);
  const dry=run(['initialize',target]);assert.equal(dry.status,0);assert.equal(JSON.parse(dry.stdout).initialized,false);
  const applied=run(['initialize',target,'--apply','--offline','--confirm-no-existing-data']);
  assert.equal(applied.status,0);assert.equal(JSON.parse(applied.stdout).accounts,0);
  const verified=run(['verify',target,'--offline']);assert.equal(verified.status,0);
  assert.equal(JSON.parse(verified.stdout).status,'empty_root_verified');
});
