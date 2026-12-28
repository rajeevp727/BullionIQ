import { cities, validRate } from './cities.js';

const metals = ['gold', 'silver'];
const rowDate = (row, metal) => metal === 'silver' ? row?.silverDate ?? row?.date : row?.date;
const record = value => value && typeof value === 'object' && !Array.isArray(value);

export function yesterday(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day) return null;
  return new Date(Date.parse(day) - 86400000).toISOString().slice(0,10);
}

function validPrevious(row, day, metal) {
  const previous = yesterday(day);
  return Boolean(previous && validRate(row, day) && rowDate(row, metal) === previous);
}

// Preserve exactly yesterday's same-location quote independently for each metal.
// A same-day rerun must not replace yesterday with today's values.
export function collectPreviousCityRates(prior, day) {
  const result = { gold: {}, silver: {} };
  if (!prior || prior.offline || !yesterday(day) || prior.asOfDate > day) return result;
  for (const metal of metals) {
    for (const id of Object.keys(cities)) {
      const row = [prior.cities?.[id], prior.previousCityRates?.[metal]?.[id]]
        .find(candidate => validPrevious(candidate, day, metal));
      if (row) result[metal][id] = row;
    }
  }
  return result;
}

export function validPreviousCityRates(value, day) {
  return Boolean(record(value) && Object.keys(value).length === metals.length &&
    metals.every(metal => Object.hasOwn(value,metal) && record(value[metal]) &&
      Object.entries(value[metal]).every(([id,row]) =>
        Object.hasOwn(cities,id) && validPrevious(row,day,metal))));
}

export function cityDailyDifference(report, day, id, field, multiplier = 1) {
  if (!report || report.offline || report.asOfDate !== day || !Object.hasOwn(cities,id) ||
      !['gold24','gold22','gold18','silver'].includes(field) ||
      (multiplier !== 1 && !(field === 'silver' && multiplier === 1000))) return null;
  const metal = field === 'silver' ? 'silver' : 'gold';
  const current = report.cities?.[id], previous = report.previousCityRates?.[metal]?.[id];
  if (!validRate(current,day) || rowDate(current,metal) !== day ||
      !validPrevious(previous,day,metal) || Boolean(current.indicative) !== Boolean(previous.indicative) ||
      !Number.isFinite(current[field]) || !Number.isFinite(previous[field])) return null;
  // Compare at the displayed precision; integer paise avoids floating-point drift.
  const now = Math.round(current[field]*multiplier*100);
  const before = Math.round(previous[field]*multiplier*100);
  return Number.isSafeInteger(now) && Number.isSafeInteger(before) ? (now-before)/100 : null;
}
