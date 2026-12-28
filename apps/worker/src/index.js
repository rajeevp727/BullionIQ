import { fetchCities } from './city-provider.js';
import { cities, validRate } from './cities.js';
import { collectPreviousCityRates } from './city-history.js';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { fetchHistory } from './provider.js';
import { buildReport } from './analysis.js';
import { upsertObservations, saveReport, readPriorReport } from './store.js';
import { withRetry } from './retry.js';
import { configuredCollectionPlan, completeCollection } from './collection-schedule.js';

// Fixed event names/stages and server-generated run ID; never serialize exception
// objects, provider bodies, credentials, private paths or account-level records.
const runId = randomUUID();
const started = performance.now();
let stage = 'configuration';
const event = (name, fields = {}, level = 'log') =>
  console[level](JSON.stringify({ event: name, runId, ...fields, elapsedMs: Math.round(performance.now() - started) }));

try {
  const plan = configuredCollectionPlan();
  const { startDate, today, timezone } = plan;
  event('collection_started', { startDate, endDate: today, timezone, mode: plan.mode, targetAt: plan.targetAt,
    startedAt: plan.startedAt, delayFromPrimaryMinutes: plan.delayFromPrimaryMinutes });
  if (plan.delayFromPrimaryMinutes > 0)
    event('collection_delayed', { delayFromPrimaryMinutes: plan.delayFromPrimaryMinutes }, 'warn');

  stage = 'market_provider';
  const incoming = await withRetry(() => fetchHistory({ startDate, endDate: today }), { attempts: 3, delayMs: 1500 });
  stage = 'observation_storage';
  const observations = await upsertObservations(incoming);
  stage = 'report_analysis';
  const report = buildReport(observations, today);
  report.cities = await fetchCities(today);
  const missing = Object.keys(cities).filter(city=>!report.cities[city]);
  if (missing.length) event('city_rates_unavailable',{missing},'warn');
  // Preserve the same city's dated quote for up to seven days during source outages.
  const prior = await readPriorReport();
  const previous = prior?.cities;
  report.previousCityRates = collectPreviousCityRates(prior,today);
  for (const id of missing) {
    if (validRate(previous?.[id],today)) report.cities[id]=previous[id];
  }
  report.collection = completeCollection(plan);
  stage = 'report_storage';
  await saveReport(report);
  // Public collection only. Private alerts are evaluated in each browser.
  const summary = {
    collectedAt: new Date().toISOString(), collection: report.collection, startDate, endDate: today,
    importedOrUpdated: incoming.length, storedObservations: observations.length,
    goldStatus: report.gold.status, silverStatus: report.silver.status
  };
  stage = 'workflow_summary';
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFile } = await import('node:fs/promises');
    await appendFile(process.env.GITHUB_STEP_SUMMARY,
      `## BullionIQ market collection\n\n- Run ID: ${runId}\n- Window: ${startDate} to ${today} (Asia/Kolkata)\n- Mode: ${plan.mode}\n- Target: ${plan.targetAt}\n- Actual worker start: ${plan.startedAt}\n- Delay from primary (minutes): ${plan.delayFromPrimaryMinutes ?? 'not scheduled'}\n- Rows imported/updated: ${incoming.length}\n- Stored observations: ${observations.length}\n- Gold: ${report.gold.status}\n- Silver: ${report.silver.status}\n`);
  }
  if (report.gold.status !== 'OK' || report.silver.status !== 'OK')
    event('collection_degraded', { goldStatus: report.gold.status, silverStatus: report.silver.status }, 'warn');
  event('collection_completed', summary);
} catch {
  // Preserve nonzero process status for scheduling/CI without Node's raw exception
  // output or an unsafe retry of an uncertain external send.
  event('collection_failed', { stage }, 'error');
  process.exitCode = 1;
}
