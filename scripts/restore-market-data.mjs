import { readFile, writeFile, mkdir, rename, rm, lstat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('Usage: node scripts/restore-market-data.mjs <backup-directory> [--apply]');
const apply = process.argv.includes('--apply');
const observationsPath = process.env.BULLION_DATA_FILE ?? 'apps/web/public/data/observations.json';
const reportPath = process.env.BULLION_REPORT_FILE ?? 'apps/web/public/data/report.json';

const observations = JSON.parse(await readFile(`${source}/observations.json`, 'utf8'));
const report = JSON.parse(await readFile(`${source}/report.json`, 'utf8'));
if (!Array.isArray(observations)) throw new Error('Backup observations.json must contain an array.');
const ids = new Set();
for (const row of observations) {
  if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !['gold', 'silver'].includes(row.metal) ||
      typeof row.id !== 'string' || !row.id.trim() || ids.has(row.id) ||
      !Number.isFinite(Date.parse(row.date)) || new Date(row.date).toISOString().slice(0,10) !== row.date ||
      !Number.isFinite(row.priceInrPerGram) || row.priceInrPerGram <= 0) {
    throw new Error('Backup contains an invalid observation; restore aborted.');
  }
  ids.add(row.id);
}
if (!report || typeof report !== 'object' || !report.gold || !report.silver) {
  throw new Error('Backup report.json is missing gold/silver analysis; restore aborted.');
}
console.log(JSON.stringify({ observations: observations.length, goldStatus: report.gold.status, silverStatus: report.silver.status, mode: apply ? 'APPLY' : 'DRY RUN' }, null, 2));
if (!apply) {
  console.log('No files changed. Re-run with --apply to replace the current market-data files.');
} else {
  await mkdir(dirname(observationsPath), { recursive: true });
  await mkdir(dirname(reportPath), { recursive: true });
  const targets = [[resolve(observationsPath), observations], [resolve(reportPath), report]];
  if (targets[0][0] === targets[1][0]) throw new Error('Restore targets must be distinct');
  const staged = [];
  const committed = [];
  try {
    for (const [target, value] of targets) {
      let previous;
      try {
        if (!(await lstat(target)).isFile()) throw new Error('Restore target must be a regular file');
        previous = await readFile(target);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const temp = target + '.restore-' + randomUUID();
      staged.push({target,temp,previous});
      await writeFile(temp, JSON.stringify(value,null,2) + '\n', {flag:'wx'});
    }
    for (const entry of staged) {
      await rename(entry.temp,entry.target);
      committed.push(entry);
    }
  } catch (error) {
    const failures = [];
    for (const entry of committed.reverse()) {
      try {
        if (entry.previous === undefined) await rm(entry.target);
        else await writeFile(entry.target,entry.previous);
      } catch (rollbackError) { failures.push(rollbackError); }
    }
    if (failures.length) throw new AggregateError([error,...failures],'Restore and rollback failed');
    throw error;
  } finally {
    for (const entry of staged) await rm(entry.temp,{force:true});
  }
  console.log('Market-data restore completed.');
}
