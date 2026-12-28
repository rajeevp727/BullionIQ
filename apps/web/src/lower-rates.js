import {groups,validRate} from '../../worker/src/cities.js';

// Compare complete sets of current, directly comparable city quotes.
// Tied extremes are not labelled, and two-city groups only label the cheaper city.
export function rateExtremes(report, today, metal, cityGroups = groups) {
  const lower = new Set(), higher = new Set();
  if (!report?.cities || report.offline || report.asOfDate !== today ||
      !['gold','silver'].includes(metal)) return {lower,higher};
  const gold = metal === 'gold';
  for (const ids of Object.values(cityGroups)) {
    if (ids.length < 2) continue;
    const rows = ids.map(id => report.cities[id]);
    if (!rows.every(row => validRate(row,today) && !row.indicative &&
        (gold ? row.date : row.silverDate ?? row.date) === today)) continue;
    const prices = rows.map(row => Math.round((gold ? row.gold24 : row.silver)*100));
    const min = Math.min(...prices), max = Math.max(...prices);
    if (prices.indexOf(min) === prices.lastIndexOf(min)) lower.add(ids[prices.indexOf(min)]);
    if (ids.length > 2 && prices.indexOf(max) === prices.lastIndexOf(max)) higher.add(ids[prices.indexOf(max)]);
  }
  return {lower,higher};
}

export function lowerRates(report, today, metal) {
  return rateExtremes(report,today,metal).lower;
}
