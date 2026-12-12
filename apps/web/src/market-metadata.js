function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function describeFreshness(observationDate, asOfDate) {
  if (!isIsoDate(observationDate) || !isIsoDate(asOfDate)) {
    return { status: 'unknown', ageDays: null, label: 'Freshness unavailable' };
  }
  const ageDays = Math.floor((Date.parse(`${asOfDate}T00:00:00Z`) - Date.parse(`${observationDate}T00:00:00Z`)) / 86400000);
  if (ageDays < 0) return { status: 'invalid', ageDays, label: 'Invalid future observation' };
  if (ageDays > 4) return { status: 'stale', ageDays, label: `Stale · ${ageDays} days old` };
  return { status: 'fresh', ageDays, label: ageDays === 0 ? 'Fresh · updated today' : `Fresh · ${ageDays} day${ageDays === 1 ? '' : 's'} old` };
}

export function sourceLabel(metalData, reportSource) {
  return metalData?.source || reportSource || 'Source unavailable';
}
