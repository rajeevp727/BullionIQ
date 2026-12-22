import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, lstat, chmod, rm, symlink, link } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes, createCipheriv } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createBackup, verifyBackup, restoreBackup, REVIEW_MARKER } from './private-backup.mjs';

const test = (name, run) => nodeTest(name, { skip: process.platform === 'win32' ? 'Private backup requires Unix permissions' : false }, run);

const key = Buffer.alloc(32, 7).toString('base64');
const otherKey = Buffer.alloc(32, 8).toString('base64');
const hash = (value, upper = false) => {
  const digest = createHash('sha256').update(value).digest('hex');
  return upper ? digest.toUpperCase() : digest;
};
const file = (path, value) => writeFile(path, typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o600 });
const accountName = user => hash(user, true) + '.json';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'bullioniq-private-backup-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source'), vault = join(root, 'vault'), restore = join(root, 'restored');
  await mkdir(source, { mode: 0o700 }); await mkdir(vault, { mode: 0o700 });
  for (const dir of ['alert-preferences','alert-history','alert-claims']) await mkdir(join(source, dir), { mode: 0o700 });
  const records = new Map();
  for (const id of ['alice','bob']) {
    const doc = { id, userId: id, revision: 'current', email: id + '@example.test', profile: { name: id }, purchases: [] };
    const name = accountName(id);
    records.set(name, JSON.stringify(doc));
    const previous = JSON.stringify({ ...doc, revision: 'previous' });
    records.set(name + '.backup', JSON.stringify({ content: previous, sha256: hash(previous, true) }));
    const prefs = { id, userId: id, revision: 'prefs', preferences: { gold: { enabled: true, dipPct: 5 },
      silver: { enabled: false, dipPct: 3 }, monthlyReminder: true, emailDelivery: true }, verifiedDeliveryEmail: id + '@example.test' };
    records.set('alert-preferences/' + name, JSON.stringify(prefs));
    const prefsPrevious = JSON.stringify({ ...prefs, revision: 'old-prefs' });
    records.set('alert-preferences/' + name + '.backup', JSON.stringify({ content: prefsPrevious, sha256: hash(prefsPrevious, true) }));
    records.set('alert-history/' + hash(id) + '.alerts.json', JSON.stringify({ accountId: id,
      events: [{ id: 'monthly:2026-12', deliveryStatus: 'delivery-uncertain' }] }));
    records.set('alert-claims/' + hash(JSON.stringify([id,'monthly:2026-12'])) + '.claim', id === 'alice' ? '' : JSON.stringify({ version: 1, claimedAt: '2026-12-05T02:30:00Z' }));
  }
  for (const [path, value] of records) await file(join(source,path),value);
  return { root, source, vault, restore, archive: join(vault,'snapshot.biq'), records };
}

test('encrypted offline backup verifies and restores two accounts, prior versions, consent, history and crash claims byte-for-byte', async t => {
  const f = await fixture(t);
  const created = await createBackup(f.source, f.archive, key, { offline: true });
  assert.equal(created.files, f.records.size);
  assert.equal(created.directories, 3);
  assert.deepEqual(await verifyBackup(f.archive, key), created);
  const raw = await readFile(f.archive, 'utf8');
  assert.equal(raw.includes('alice@example.test'), false);
  assert.equal(raw.includes(accountName('alice')), false);
  assert.equal(JSON.parse(raw).algorithm, 'aes-256-gcm');
  const preview = await restoreBackup(f.archive, f.restore, key);
  assert.equal(preview.applied, false);
  await assert.rejects(lstat(f.restore), { code: 'ENOENT' });
  const result = await restoreBackup(f.archive, f.restore, key, { apply: true, offline: true });
  assert.equal(result.applied, true);
  assert.equal(result.liveDeliveryReviewRequired, true);
  for (const [path, value] of f.records) {
    assert.equal(await readFile(join(f.restore,path),'utf8'), value);
    assert.equal((await lstat(join(f.restore,path))).mode & 0o077, 0);
  }
  assert.ok((await lstat(join(f.restore, REVIEW_MARKER))).isFile());
  assert.equal((await lstat(f.archive)).mode & 0o077, 0);
  assert.equal((await lstat(f.restore)).mode & 0o077, 0);
  assert.equal((await readdir(f.vault)).length, 1);
});

test('backup and restore require explicit offline/apply and never overwrite existing files or directories', async t => {
  const f = await fixture(t);
  await assert.rejects(createBackup(f.source,f.archive,key), /offline backup/);
  await createBackup(f.source,f.archive,key,{offline:true});
  const before = await readFile(f.archive);
  await assert.rejects(createBackup(f.source,f.archive,key,{offline:true}), /already exists/);
  assert.deepEqual(await readFile(f.archive),before);
  await assert.rejects(restoreBackup(f.archive,f.restore,key,{apply:true}), /offline restore/);
  await mkdir(f.restore,{mode:0o700});
  await file(join(f.restore,'keep'),'original');
  await assert.rejects(restoreBackup(f.archive,f.restore,key,{apply:true,offline:true}), /already exists/);
  assert.equal(await readFile(join(f.restore,'keep'),'utf8'),'original');
});

test('wrong keys, damaged ciphertext and malformed archive fail before any restoration', async t => {
  const f = await fixture(t);
  await createBackup(f.source,f.archive,key,{offline:true});
  await assert.rejects(verifyBackup(f.archive,otherKey), /authentication failed/);
  await assert.rejects(restoreBackup(f.archive,f.restore,otherKey,{apply:true,offline:true}), /authentication failed/);
  await assert.rejects(lstat(f.restore),{code:'ENOENT'});
  const raw = JSON.parse(await readFile(f.archive,'utf8'));
  let bits = Buffer.from(raw.ciphertext,'base64'); bits[0] ^= 1; raw.ciphertext = bits.toString('base64');
  await file(f.archive,raw);
  await assert.rejects(verifyBackup(f.archive,key), /authentication failed/);
  await file(f.archive,'{');
  await assert.rejects(verifyBackup(f.archive,key), /invalid JSON/);
});

test('unsafe paths, symlinks, hardlinks, unknown files and permissive modes fail closed', async t => {
  const f = await fixture(t);
  const opt = { offline:true };
  await assert.rejects(createBackup('relative',f.archive,key,opt), /canonical absolute/);
  await assert.rejects(createBackup(f.source,join(f.source,'snapshot.biq'),key,opt), /outside the source/);
  await assert.rejects(createBackup(f.source,f.archive,'bad',opt), /32-byte/);
  await chmod(f.source,0o755);
  await assert.rejects(createBackup(f.source,f.archive,key,opt), /owner-only/);
  await chmod(f.source,0o700);
  const fpath = join(f.source,accountName('alice'));
  await chmod(fpath,0o644);
  await assert.rejects(createBackup(f.source,f.archive,key,opt), /owner-only/);
  await chmod(fpath,0o600);
  const linked = join(f.root,'alias');
  await symlink(f.source,linked,'dir');
  await assert.rejects(createBackup(linked,f.archive,key,opt), /linked/);
  const hard = join(f.root,'hard');
  await link(fpath,hard);
  await assert.rejects(createBackup(f.source,f.archive,key,opt), /unlinked/);
  await rm(hard);
  await symlink(fpath,join(f.source,accountName('charlie')));
  await assert.rejects(createBackup(f.source,f.archive,key,opt), /unlinked/);
  await rm(join(f.source,accountName('charlie')));
  await file(join(f.source,'unexpected.tmp'),'orphan');
  await assert.rejects(createBackup(f.source,f.archive,key,opt), /Unexpected/);
  await assert.rejects(lstat(f.archive),{code:'ENOENT'});
});

test('account identity, nested backup digest and alert history identity validation', async t => {
  const f = await fixture(t), name = accountName('alice'), args = [f.source,f.archive,key,{offline:true}];
  await file(join(f.source,name),JSON.stringify({id:'bob',userId:'bob',revision:'x'}));
  await assert.rejects(createBackup(...args), /identity/);
  await file(join(f.source,name),f.records.get(name));
  await file(join(f.source,name+'.backup'),{content:f.records.get(name),sha256:'bad'});
  await assert.rejects(createBackup(...args), /integrity/);
  await file(join(f.source,name+'.backup'),f.records.get(name+'.backup'));
  const path = 'alert-history/' + hash('alice') + '.alerts.json';
  await file(join(f.source,path),{accountId:'bob',events:[]});
  await assert.rejects(createBackup(...args), /history identity/);
  await file(join(f.source,path),f.records.get(path));
  assert.equal((await createBackup(...args)).files, f.records.size);
});

test('authenticated malicious manifest cannot escape root or write duplicate paths', async t => {
  const f = await fixture(t);
  function seal(payload) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(key,'base64'),iv);
    cipher.setAAD(Buffer.from('BullionIQ private JSON backup v1'));
    const data = Buffer.concat([cipher.update(JSON.stringify(payload)),cipher.final()]);
    return {version:1,algorithm:'aes-256-gcm',iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:data.toString('base64')};
  }
  const entry = {path:'../escape',size:0,sha256:hash(''),content:''};
  const manifest = {version:1,createdAt:new Date().toISOString(),directories:[],files:[entry]};
  await file(f.archive,seal(manifest));
  await assert.rejects(restoreBackup(f.archive,f.restore,key,{apply:true,offline:true}), /manifest entry/);
  await assert.rejects(lstat(f.restore),{code:'ENOENT'});
  const marker = {...entry,path:REVIEW_MARKER};
  await file(f.archive,seal({...manifest,files:[marker,marker]}));
  await assert.rejects(verifyBackup(f.archive,key), /manifest entry/);
  await file(f.archive,seal({...manifest,files:[{...marker,sha256:'bad'}]}));
  await assert.rejects(verifyBackup(f.archive,key), /integrity/);
  await assert.rejects(lstat(join(f.root,'escape')),{code:'ENOENT'});
});

test('private backup CLI refuses GitHub Actions and never prints key material', async t => {
  const f = await fixture(t);
  const script = new URL('./private-backup.mjs', import.meta.url);
  const run = spawnSync(process.execPath,[script.pathname,'create',f.source,f.archive,'--offline'],{
    encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'true',BULLION_BACKUP_KEY_BASE64:key}
  });
  assert.equal(run.status,1);
  assert.match(run.stderr,/prohibited in GitHub Actions/);
  assert.equal(run.stderr.includes(key),false);
  await assert.rejects(lstat(f.archive),{code:'ENOENT'});
});

test('size bounds fail without creating archive', async t => {
  const f = await fixture(t);
  await file(join(f.source,REVIEW_MARKER),'x'.repeat(4 * 1024 * 1024 + 1));
  await assert.rejects(createBackup(f.source,f.archive,key,{offline:true}), /size limit/);
  await assert.rejects(lstat(f.archive),{code:'ENOENT'});
});

test('operator CLI creates, verifies, previews and applies only synthetic private fixtures', async t => {
  const f = await fixture(t);
  const script = new URL('./private-backup.mjs', import.meta.url);
  const run = (...args) => {
    // This child uses only this test's temporary synthetic files, never host configuration.
    const result = spawnSync(process.execPath,[script.pathname,...args],{
      encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'false',BULLION_BACKUP_KEY_BASE64:key}
    });
    assert.equal(result.status,0,result.stderr);
    assert.equal(result.stdout.includes('alice@example.test'),false);
    assert.equal(result.stdout.includes(key),false);
    return JSON.parse(result.stdout);
  };
  const created = run('create',f.source,f.archive,'--offline');
  assert.deepEqual(run('verify',f.archive),created);
  assert.equal(run('restore',f.archive,f.restore).applied,false);
  await assert.rejects(lstat(f.restore),{code:'ENOENT'});
  assert.equal(run('restore',f.archive,f.restore,'--apply','--offline').liveDeliveryReviewRequired,true);
});
