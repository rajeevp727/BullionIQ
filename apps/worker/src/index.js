import { fetchHistory } from './provider.js';
import { buildReport } from './analysis.js';
import { upsertObservations, saveReport } from './store.js';
import { withRetry } from './retry.js';
import { runConfiguredAlerts } from './run-alerts.js';

const startDate = process.env.ANALYSIS_START_DATE ?? '2026-10-02';
const timezone = 'Asia/Kolkata';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());

if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(Date.parse(`${startDate}T00:00:00Z`)) || startDate > today) {
  throw new Error(`ANALYSIS_START_DATE must be a valid date on or before today; got ${startDate}`);
}

console.log(`BullionIQ collection: ${startDate} through ${today} (${timezone})`);
const incoming = await withRetry(() => fetchHistory({ startDate, endDate: today }), {
  attempts: 3,
  delayMs: 1500
});
const observations = await upsertObservations(incoming);
const report = buildReport(observations, today);
await saveReport(report);
const alerts = await runConfiguredAlerts(report, today);
if (alerts) console.log(JSON.stringify({ alerts }));
const summary = {
  collectedAt: new Date().toISOString(),
  startDate,
  endDate: today,
  importedOrUpdated: incoming.length,
  storedObservations: observations.length,
  goldStatus: report.gold.status,
  silverStatus: report.silver.status
};
console.log(JSON.stringify({ ...summary, report }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_STEP_SUMMARY,
    `## BullionIQ market collection\n\n- Window: ${startDate} to ${today} (Asia/Kolkata)\n- Rows imported/updated: ${incoming.length}\n- Stored observations: ${observations.length}\n- Gold: ${report.gold.status}\n- Silver: ${report.silver.status}\n`);
}
if (report.gold.status !== 'OK' || report.silver.status !== 'OK') {
  console.warn('One or more metals do not have sufficient fresh data. BUY signals are suppressed.');
}
