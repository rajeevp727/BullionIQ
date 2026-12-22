import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { collectionPlan } from '../src/collection-schedule.js';

const workerUrl = new URL('../src/index.js', import.meta.url).href;

test('mocked public manual collection writes timing evidence and ignores private alert configuration', async t => {
  const root = await mkdtemp(join(tmpdir(), 'bullion-collection-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const startDate = '2000-01-01';
  const today = collectionPlan({ startDate }).today;
  const dataPath = join(root, 'observations.json'), reportPath = join(root, 'report.json');
  const code = `
    globalThis.fetch = async url => {
      const metal = new URL(url).searchParams.get('metal');
      if (!['gold','silver'].includes(metal)) throw new Error('Unexpected request');
      return new Response(JSON.stringify({ data: [{ date: ${JSON.stringify(today)}, priceInrPerGram: metal === 'gold' ? 12000 : 180 }] }));
    };
    await import(${JSON.stringify(workerUrl)});
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    encoding: 'utf8', timeout: 10000,
    env: { ...process.env, ANALYSIS_START_DATE: startDate, BULLION_API_BASE_URL: 'https://market.example.test',
      BULLION_DATA_FILE: dataPath, BULLION_REPORT_FILE: reportPath, BULLION_COLLECTION_TRIGGER: 'workflow_dispatch',
      BULLION_COLLECTION_CRON: '', BULLION_ALERTS_ENABLED: 'true', BULLION_ALERT_EMAIL_ENABLED: 'true',
      BULLION_ALERT_PREFERENCES_DIR: '', BULLION_ALERT_ACCOUNTS_FILE: '', GITHUB_STEP_SUMMARY: '' }
  });
  assert.equal(result.status, 0, result.stderr);
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  assert.equal(report.asOfDate, today);
  assert.equal(report.collection.mode, 'manual');
  assert.equal(report.collection.version, 1);
  assert.equal(report.collection.startDate, startDate);
  assert.equal(report.collection.scheduledSlotAt, null);
  assert.equal(report.collection.targetAt, today + 'T02:30:00.000Z');
  assert.ok(Date.parse(report.collection.completedAt) >= Date.parse(report.collection.startedAt));
  assert.equal(JSON.parse(await readFile(dataPath, 'utf8')).length, 2);
  assert.equal(report.gold.status, 'INSUFFICIENT_HISTORY');
  assert.equal(report.silver.signal, 'WAIT');
});
