const PERIOD_DAYS = Object.freeze({ '1D': 1, '7D': 7, '1M': 30, '3M': 90, '6M': 180, '9M': 270, '1Y': 365, All: Infinity, '30D': 30, '90D': 90 });

function validIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function selectHistory(observations, metal, period, asOfDate) {
  const days = PERIOD_DAYS[period];
  if (!Object.hasOwn(PERIOD_DAYS,period) || !validIsoDate(asOfDate) || !Array.isArray(observations)) return [];
  const end = Date.parse(`${asOfDate}T00:00:00Z`);
  const start = end - (days - 1) * 86400000;
  const byDate = new Map();

  for (const row of observations) {
    if (!row || row.metal !== metal || !validIsoDate(row.date)) continue;
    const timestamp = Date.parse(`${row.date}T00:00:00Z`);
    if (timestamp < start || timestamp > end) continue;
    if (!Number.isFinite(row.priceInrPerGram) || row.priceInrPerGram <= 0) continue;
    byDate.set(row.date, row);
  }

  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// Compare actual observations, not chart interpolation. A one-day change
// requires both today's selected observation and the preceding calendar day.
export function historyRupeeChange(observations,metal,period,asOfDate,rows=selectHistory(observations,metal,period,asOfDate)) {
  const latest=rows.at(-1);
  if(!latest)return null;
  const previous=period==='1D'
    ? selectHistory(observations,metal,'7D',asOfDate).find(row=>Date.parse(row.date)===Date.parse(asOfDate)-86400000)
    : rows.length>1?rows[0]:null;
  if(!previous)return null;
  const difference=Math.round((latest.priceInrPerGram-previous.priceInrPerGram)*100)/100||0;
  return {difference,from:previous.date,to:latest.date};
}

export function buildChartPoints(rows, width = 640, height = 180, padding = 18) {
  if (!Array.isArray(rows) || rows.length < 1 ||
      !Number.isFinite(width) || !Number.isFinite(height) ||
      width <= padding * 2 || height <= padding * 2) return [];

  const prices = rows.map(row => row.priceInrPerGram);
  if (prices.some(price => !Number.isFinite(price) || price <= 0)) return [];
  const minimum = Math.min(...prices);
  const maximum = Math.max(...prices);
  const range = maximum - minimum || 1;

  return rows.map((row, index) => ({
    date: row.date,
    priceInrPerGram: row.priceInrPerGram,
    x: rows.length === 1 ? width / 2 : padding + (index / (rows.length - 1)) * (width - padding * 2),
    y: maximum === minimum ? height / 2 : height - padding - ((row.priceInrPerGram - minimum) / range) * (height - padding * 2)
  }));
}

export function buildChartPath(points) {
  if (!Array.isArray(points) || points.length < 2) return '';
  return points.map((point, index) =>
    `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`
  ).join(' ');
}

// Find the actual observation closest to the pointer, never interpolate a price.
export function nearestChartPoint(points, x) {
  if (!Array.isArray(points) || !points.length || !Number.isFinite(x)) return -1;
  let index=0;
  for(let i=1;i<points.length;i++) if(Math.abs(points[i].x-x)<Math.abs(points[index].x-x)) index=i;
  return index;
}
