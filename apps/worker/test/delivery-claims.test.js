import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, readdir, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeliveryClaims } from './fixtures/delivery-claims.js';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'bullioniq-claims-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return join(root, 'claims');
}

test('claim survives adapter restart and isolates accounts and events', async t => {
  const dir = await fixture(t);
  assert.equal(await new DeliveryClaims(dir).claim('a', 'event'), true);
  const restarted = new DeliveryClaims(dir);
  assert.equal(await restarted.claim('a', 'event'), false);
  assert.equal(await restarted.claim('b', 'event'), true);
  assert.equal(await restarted.claim('a', 'other'), true);
});

test('concurrent claims permit exactly one delivery', async t => {
  const dir = await fixture(t);
  const results = await Promise.all(Array.from({ length: 16 }, () => new DeliveryClaims(dir).claim('a', 'event')));
  assert.equal(results.filter(Boolean).length, 1);
});

test('invalid identities fail closed and boundary identities remain valid', async t => {
  const dir = await fixture(t);
  const claims = new DeliveryClaims(dir);
  assert.throws(() => new DeliveryClaims('relative'));
  for (const value of ['', ' ', null, 42, 'a'.repeat(257)]) {
    await assert.rejects(claims.claim(value, 'event'));
    await assert.rejects(claims.claim('a', value));
  }
  assert.equal(await claims.claim('a'.repeat(256), '../event'), true);
  assert.match((await readdir(dir))[0], /^[a-f0-9]{64}\.claim$/);
});

test('insecure directory and symlink fail closed', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t);
  await mkdir(dir, { mode: 0o755 });
  const { chmod } = await import('node:fs/promises');
  await chmod(dir, 0o755);
  await assert.rejects(new DeliveryClaims(dir).claim('a', 'event'));
  await chmod(dir, 0o700);
  const link = dir + '-link';
  await symlink(dir, link, 'dir');
  await assert.rejects(new DeliveryClaims(link).claim('a', 'event'));
});
