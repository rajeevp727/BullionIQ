import {groups,validRate} from '../../worker/src/cities.js';

// A state needs a complete set of comparable city quotes. Regional estimates
// cannot identify a cheaper city, even if they differ from a retail quote.
export function lowerRates(report, today, metal) {
  const lower = new Set();
  if (!report?.cities || report.offline || report.asOfDate !== today) return lower;
  const gold = metal === 'gold';
  for (const ids of Object.values(groups)) {
    if (ids.length < 2) continue;
    const rows = ids.map(id => report.cities[id]);
    if (!rows.every(row => validRate(row,today) && !row.indicative &&
        (gold ? row.date : row.silverDate ?? row.date) === today)) continue;
    const prices = rows.map(row => Math.round((gold ? row.gold24 : row.silver)*100));
    const min = Math.min(...prices);
    if (prices.indexOf(min) === prices.lastIndexOf(min)) lower.add(ids[prices.indexOf(min)]);
  }
  return lower;
}
