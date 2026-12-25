import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readPreferenceAccounts } from './fixtures/legacy-run-alerts.js';

const filename = id => createHash('sha256').update(id).digest('hex').toUpperCase() + '.json';
const preferences = { gold: { enabled: true, dipPct: 0.1 }, silver: { enabled: false, dipPct: 100 }, monthlyReminder: false };
test('reads only valid account files, not backups or temporary files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bullion-alerts-'));
  try {
    for (const id of ['alice', 'bob']) await writeFile(join(dir, filename(id)), JSON.stringify({ id, userId: id, revision: 'r', preferences }));
    await writeFile(join(dir, filename('alice') + '.backup'), 'invalid');
    const accounts = await readPreferenceAccounts(dir);
    assert.deepEqual(accounts.map(a => a.id).sort(), ['alice', 'bob']);
    assert.deepEqual(accounts[0].preferences, preferences);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('rejects spoofed identity and invalid thresholds', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'bullion-alerts-'));
  try {
    const file = join(dir, filename('alice'));
    await writeFile(file, JSON.stringify({ id: 'bob', userId: 'bob', revision: 'r', preferences }));
    await assert.rejects(readPreferenceAccounts(dir), /identity/);
    await writeFile(file, JSON.stringify({ id: 'alice', userId: 'alice', revision: 'r', preferences: { ...preferences, gold: { enabled: true, dipPct: 0 } } }));
    await assert.rejects(readPreferenceAccounts(dir), /preferences/);
    await assert.rejects(readPreferenceAccounts('relative'), /absolute/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
