const API_BASE = process.env.BULLION_API_BASE_URL ?? 'https://api.dharun.dev';

async function getJson(url) {
  const headers = { accept: 'application/json' };
  if (process.env.BULLION_API_KEY) headers.authorization = `Bearer ${process.env.BULLION_API_KEY}`;
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Bullion provider requires HTTPS without URL credentials');
  const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) {
    const error = new Error(`Bullion provider returned HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  const payload = await response.json();
  if (!payload || !Object.prototype.hasOwnProperty.call(payload, 'data')) {
    throw new Error('Bullion provider response did not contain a data envelope');
  }
  return payload;
}

const asNumber = value => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = typeof value === 'string' ? Number(value.replaceAll(',', '')) : Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

function firstNumber(row, keys) {
  for (const key of keys) {
    const value = row?.[key];
    const parsed = asNumber(value?.price ?? value?.rate ?? value?.value ?? value);
    if (parsed) return parsed;
  }
  return null;
}

function pricePerGram(row, metal) {
  const direct = firstNumber(row, ['priceInrPerGram', 'price_inr_per_gram', 'pricePerGram', 'price_per_gram', 'perGram']);
  if (direct) return direct;

  if (metal === 'gold') {
    const per10g = firstNumber(row, ['pricePer10g', 'price_per_10g', 'gold999', 'gold_999', 'ratePer10g', 'rate_per_10g']);
    return per10g ? per10g / 10 : null;
  }
  const perKg = firstNumber(row, ['pricePerKg', 'price_per_kg', 'silver999', 'silver_999', 'ratePerKg', 'rate_per_kg']);
  return perKg ? perKg / 1000 : null;
}

export function normaliseHistory(payload, metal) {
  let rows;
  if (Array.isArray(payload.data)) rows = payload.data;
  else if (payload.data && typeof payload.data === 'object') rows = payload.data.history ?? payload.data.rates ?? [];
  else if (payload.data == null) rows = [];
  else throw new Error(`Unexpected ${metal} history shape from provider`);
  if (!Array.isArray(rows)) throw new Error(`Unexpected ${metal} history shape from provider`);
  return rows.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
    if (row.metal != null && String(row.metal).toLowerCase() !== metal) return null;
    if (row.currency != null && String(row.currency).toUpperCase() !== 'INR') return null;
    const rawDate = row.date ?? row.rate_date ?? row.observed_on;
    const date = rawDate == null ? '' : String(rawDate).slice(0, 10);
    const dateIsValid = /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) &&
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
    const declaredPurity = row.purity ?? row.fineness;
    const normalizedPurity = String(declaredPurity ?? '').trim().toLowerCase();
    const purityIsValid = declaredPurity == null ||
      Number(declaredPurity) === 999 ||
      ['999.0', '24k', '24kt', '24 karat', '24 carat'].includes(normalizedPurity);
    const price = pricePerGram(row, metal);
    if (!dateIsValid || !purityIsValid || !price || Number(price.toFixed(4)) <= 0) return null;
    return {
      id: `${metal}-${date}-ibja-999`,
      date,
      metal,
      purity: 999,
      priceInrPerGram: Number(price.toFixed(4)),
      source: 'IBJA via India API',
      sourceUrl: 'https://ibjarates.com/',
      sourceUnit: metal === 'gold' ? 'INR/10g' : 'INR/kg',
      retrievedAt: new Date().toISOString(),
      includesGst: false,
      includesMakingCharges: false
    };
  }).filter(Boolean);
}

export async function fetchHistory({ startDate, endDate }) {
  const start = new Date(`${startDate}T00:00:00+05:30`);
  const end = new Date(`${endDate}T23:59:59+05:30`);
  const days = Math.min(3650, Math.max(1, Math.ceil((end - start) / 86400000) + 1));
  const output = [];
  for (const metal of ['gold', 'silver']) {
    const url = new URL('/v1/bullion/history', API_BASE);
    url.searchParams.set('metal', metal);
    url.searchParams.set('purity', '999');
    url.searchParams.set('days', String(days));
    const payload = await getJson(url);
    const rows = normaliseHistory(payload, metal).filter(x => x.date >= startDate && x.date <= endDate);
    if (rows.length === 0) throw new Error(`Provider returned no usable ${metal} 999 history rows; inspect the upstream payload before enabling collection`);
    output.push(...rows);
  }
  return output;
}
