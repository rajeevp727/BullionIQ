import { fetchHistory } from './provider.js';
import { buildReport } from './analysis.js';
import { upsertObservations, saveReport } from './store.js';

const startDate = process.env.ANALYSIS_START_DATE ?? '2026-10-02';
const timezone = 'Asia/Kolkata';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());

if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || Number.isNaN(Date.parse(`${startDate}T00:00:00Z`)) || startDate > today) {
  throw new Error(`ANALYSIS_START_DATE must be a valid date on or before today; got ${startDate}`);
}

console.log(`BullionIQ collection: ${startDate} through ${today} (${timezone})`);
const incoming = await fetchHistory({ startDate, endDate: today });
const observations = await upsertObservations(incoming);
const report = buildReport(observations, today);
await saveReport(report);
console.log(JSON.stringify({ importedOrUpdated: incoming.length, storedObservations: observations.length, report }, null, 2));
if (report.gold.status !== 'OK' || report.silver.status !== 'OK') {
  console.warn('One or more metals do not have sufficient fresh data. BUY signals are suppressed.');
}
