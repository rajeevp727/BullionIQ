import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

test('market files are written to web data directory from worker workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bullion-store-'));
  try {
    const worker = join(root, 'apps', 'worker');
    const src = join(worker, 'src');
    await mkdir(src, { recursive: true });
    const modulePath = join(src, 'store.mjs');
    await copyFile(new URL('../src/store.js', import.meta.url), modulePath);
    const env = { ...process.env };
    delete env.BULLION_DATA_FILE;
    delete env.BULLION_REPORT_FILE;
    const row = { id: 'gold-2026-12-11', date: '2026-12-11', metal: 'gold', priceInrPerGram: 10000 };
    execFileSync(process.execPath, ['--input-type=module', '-e',
      'import { upsertObservations, saveReport } from ' + JSON.stringify(pathToFileURL(modulePath).href) +
      '; await upsertObservations(' + JSON.stringify([row]) + '); await saveReport({ status: "OK" });'
    ], { cwd: worker, env });
    const data = join(root, 'apps', 'web', 'public', 'data');
    assert.deepEqual(JSON.parse(await readFile(join(data, 'observations.json'), 'utf8')), [row]);
    assert.deepEqual(JSON.parse(await readFile(join(data, 'report.json'), 'utf8')), { status: 'OK' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
