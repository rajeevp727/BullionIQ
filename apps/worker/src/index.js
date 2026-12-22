import { fetchHistory } from './provider.js';
import { buildReport } from './analysis.js';
import { upsertObservations, saveReport } from './store.js';
import { withRetry } from './retry.js';
import { runConfiguredAlerts } from './run-alerts.js';

import { configuredCollectionPlan, completeCollection } from './collection-schedule.js';

const plan = configuredCollectionPlan();
const { startDate, today, timezone } = plan;
console.log(JSON.stringify({ collectionStarted: plan }));
if (plan.delayFromPrimaryMinutes > 0)
  console.warn(`Collection started ${plan.delayFromPrimaryMinutes} minute(s) after the 08:00 IST target.`);

console.log(`BullionIQ collection: ${startDate} through ${today} (${timezone})`);
const incoming = await withRetry(() => fetchHistory({ startDate, endDate: today }), {
  attempts: 3,
  delayMs: 1500
});
const observations = await upsertObservations(incoming);
const report = buildReport(observations, today);
report.collection = completeCollection(plan);
await saveReport(report);
// GitHub public collection never processes private alert preferences.
const alerts = plan.mode === 'local' ? await runConfiguredAlerts(report, today) : null;
if (alerts) console.log(JSON.stringify({ alerts }));
const summary = {
  collectedAt: new Date().toISOString(),
  collection: report.collection,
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
    `## BullionIQ market collection\n\n- Window: ${startDate} to ${today} (Asia/Kolkata)\n- Mode: ${plan.mode}\n- Target: ${plan.targetAt}\n- Actual worker start: ${plan.startedAt}\n- Delay from primary (minutes): ${plan.delayFromPrimaryMinutes ?? 'not scheduled'}\n- Rows imported/updated: ${incoming.length}\n- Stored observations: ${observations.length}\n- Gold: ${report.gold.status}\n- Silver: ${report.silver.status}\n`);
}
if (report.gold.status !== 'OK' || report.silver.status !== 'OK') {
  console.warn('One or more metals do not have sufficient fresh data. BUY signals are suppressed.');
}
