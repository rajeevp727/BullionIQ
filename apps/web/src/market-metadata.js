export function isIsoDate(value) {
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

// Static market snapshots can outlive the day on which the worker generated them.
// Never reuse a historical BUY or benchmark as a current buying indication.
export function marketReportView(report, today) {
  if (!report || typeof report !== 'object') return null;
  const reportDate = isIsoDate(report.asOfDate) ? report.asOfDate : null;
  const validReport = Boolean(reportDate && isIsoDate(today) && reportDate <= today);
  const reportStatus = !validReport ? 'INVALID_REPORT' : reportDate === today ? 'CURRENT_REPORT' : 'OUTDATED_REPORT';
  const view = { ...report, asOfDate: validReport ? reportDate : null, reportStatus };
  for (const metal of ['gold', 'silver']) {
    const row = report[metal];
    const freshness = describeFreshness(row?.asOf, today);
    const validPrice = validReport && isIsoDate(row?.asOf) && row.asOf <= reportDate &&
      Number.isFinite(row?.priceInrPerGram) && row.priceInrPerGram > 0;
    let status = ['OK','STALE_DATA','INSUFFICIENT_HISTORY','NO_DATA'].includes(row?.status) ? row.status : 'NO_DATA';
    let reason;
    if (!validReport) { status = 'INVALID_REPORT'; reason = 'Market report date is missing, invalid or in the future. Signal withheld.'; }
    else if (!validPrice) { status = 'NO_DATA'; reason = 'No valid verified observation. Signal withheld.'; }
    else if (reportStatus === 'OUTDATED_REPORT') { status = 'OUTDATED_REPORT'; reason = 'This is a historical report, not today’s analysis. Signal withheld.'; }
    else if (freshness.status !== 'fresh') { status = 'STALE_DATA'; reason = 'Observation is too old for a current buying signal.'; }
    else if (status !== 'OK') { reason = 'The worker did not confirm this observation is suitable for a buying signal.'; }
    const currentBenchmark = validPrice && status === 'OK' && reportStatus === 'CURRENT_REPORT' && freshness.status === 'fresh';
    view[metal] = {
      ...row, asOf: validPrice ? row.asOf : null, priceInrPerGram: validPrice ? row.priceInrPerGram : null,
      freshness: validPrice ? freshness : describeFreshness(null,today), status,
      signal: currentBenchmark && row?.signal === 'BUY' ? 'BUY' : 'WAIT',
      currentBenchmark,
      reasons: reason ? [reason] : Array.isArray(row?.reasons) ? row.reasons.filter(x => typeof x === 'string') : []
    };
  }
  return view;
}

// Compare publication timestamps as well as India calendar dates: a same-day
// recovery can fill previously missing city data. Never regress to an older build.
export function isNewerMarketReport(current, incoming) {
  if (!incoming || !isIsoDate(incoming.asOfDate) || !Number.isFinite(Date.parse(incoming.generatedAt))) return false;
  if (!current || current.offline || !isIsoDate(current.asOfDate)) return true;
  if (incoming.asOfDate !== current.asOfDate) return incoming.asOfDate > current.asOfDate;
  return !Number.isFinite(Date.parse(current.generatedAt)) || Date.parse(incoming.generatedAt) > Date.parse(current.generatedAt);
}
