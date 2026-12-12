import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const path = process.env.BULLION_DATA_FILE ?? fileURLToPath(new URL('../../web/public/data/observations.json', import.meta.url));
const reportPath = process.env.BULLION_REPORT_FILE ?? fileURLToPath(new URL('../../web/public/data/report.json', import.meta.url));

export async function readObservations() {
  try {
    const parsed = JSON.parse(await readFile(path, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export async function upsertObservations(incoming) {
  const existing = await readObservations();
  const byId = new Map(existing.map(x => [x.id, x]));
  for (const row of incoming) byId.set(row.id, row);
  const rows = [...byId.values()].sort((a, b) => a.date.localeCompare(b.date) || a.metal.localeCompare(b.metal));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(rows, null, 2) + '\n', 'utf8');
  return rows;
}

export async function saveReport(report) {
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
}
