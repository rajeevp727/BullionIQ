import { cityDailyDifference } from './city-history.js';
import { cities } from './cities.js';
// Explicit India calendar policy: 08:00 IST primary, 08:30 IST recovery.
// These are requested start times, not guarantees of runner availability.
export const TIMEZONE = 'Asia/Kolkata';
export const PRIMARY_CRON = '30 2 * * *';
export const RECOVERY_CRON = '0 3 * * *';
export const EXTRA_RECOVERY_SLOTS = {'30 4 * * *':'10:00','30 6 * * *':'12:00','30 9 * * *':'15:00'};

const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
});
const dateOnly = date => dateFormatter.format(date);
const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const validInstant = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

export function collectionPlan({ now = new Date(), trigger = 'local', cron = '', startDate = '2026-10-02' } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Invalid collection clock');
  const today = dateOnly(now);
  if (!validDay(startDate) || startDate > today)
    throw new Error('ANALYSIS_START_DATE must be a valid date on or before today');
  let mode;
  if (trigger === 'local' && !cron) mode = 'local';
  else if (trigger === 'workflow_dispatch' && !cron) mode = 'manual';
  else if (trigger === 'schedule' && cron === PRIMARY_CRON) mode = 'scheduled-primary';
  else if (trigger === 'schedule' && (cron === RECOVERY_CRON || Object.hasOwn(EXTRA_RECOVERY_SLOTS,cron))) mode = 'scheduled-recovery';
  else throw new Error('Invalid collection trigger or schedule');

  const target = new Date(today + 'T08:00:00+05:30');
  const slotTime = mode === 'scheduled-recovery' ? EXTRA_RECOVERY_SLOTS[cron] || '08:30' : '08:00';
  const slot = new Date(today + 'T' + slotTime + ':00+05:30');
  const scheduled = mode.startsWith('scheduled-');
  if (scheduled && now < slot) throw new Error('Scheduled invocation arrived before its India-time slot; use manual recovery if needed');
  return {
    today, startDate, timezone: TIMEZONE, mode, startedAt: now.toISOString(),
    targetAt: target.toISOString(), scheduledSlotAt: scheduled ? slot.toISOString() : null,
    delayFromPrimaryMinutes: scheduled ? Math.floor((now - target) / 60_000) : null
  };
}

export function configuredCollectionPlan(env = process.env, now = new Date()) {
  return collectionPlan({ now, trigger: env.BULLION_COLLECTION_TRIGGER ?? 'local',
    cron: env.BULLION_COLLECTION_CRON ?? '', startDate: env.ANALYSIS_START_DATE ?? '2026-10-02' });
}

// A recovery run may skip only a committed, complete, non-stale market report
// collected on the current India day at or after the primary slot. Old reports,
// private/local collections, early manual runs and invalid markers never suppress recovery.
export function shouldSkipCollection(plan, report) {
  if (!plan.mode.startsWith('scheduled-') || report?.asOfDate !== plan.today) return false;
  const marker = report.collection;
  if (marker?.version !== 1 || marker.timezone !== TIMEZONE ||
      !['scheduled-primary', 'scheduled-recovery', 'manual'].includes(marker.mode) ||
      marker.targetAt !== plan.targetAt || marker.startDate !== plan.startDate ||
      ![marker.startedAt, marker.completedAt, report.generatedAt].every(validInstant)) return false;
  const started = Date.parse(marker.startedAt), finished = Date.parse(marker.completedAt), generated = Date.parse(report.generatedAt);
  if (started < Date.parse(plan.targetAt) || finished < started || generated < started ||
      generated > finished || finished > Date.parse(plan.startedAt) || dateOnly(new Date(finished)) !== plan.today) return false;
  // A fresh benchmark alone does not establish complete city comparisons.
  // Retry partial snapshots, even if benchmark collection succeeded.
  if (!Object.keys(cities).every(id => ['gold22','gold18','silver'].every(field =>
      cityDailyDifference(report, plan.today, id, field) !== null) &&
      (report.cities?.[id]?.gold24 === null || cityDailyDifference(report, plan.today, id, 'gold24') !== null))) return false;
  return ['gold', 'silver'].every(metal => {
    const row = report[metal];
    return row?.metal === metal && row.status === 'OK' && validDay(row.asOf) && row.asOf <= plan.today &&
      Date.parse(plan.today) - Date.parse(row.asOf) <= 4 * 86400000 &&
      Number.isFinite(row.priceInrPerGram) && row.priceInrPerGram > 0;
  });
}

export function completeCollection(plan, completed = new Date()) {
  if (!(completed instanceof Date) || !Number.isFinite(completed.getTime()) ||
      completed < new Date(plan.startedAt)) throw new Error('Invalid collection completion clock');
  const { today, ...metadata } = plan;
  return { version: 1, ...metadata, completedAt: completed.toISOString() };
}
