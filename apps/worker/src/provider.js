const API_BASE = process.env.BULLION_API_BASE_URL ?? 'https://api.dharun.dev';

async function getJson(url) {
  const headers = { accept: 'application/json' };
  if (process.env.BULLION_API_KEY) headers.authorization = `Bearer ${process.env.BULLION_API_KEY}`;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Bullion provider returned HTTP ${response.status}`);
  const payload = await response.json();
  if (!payload || !Object.prototype.hasOwnProperty.call(payload, 'data')) {
    throw new Error('Bullion provider response did not contain a data envelope');
  }
  return payload;
}

const number = (...values) => {
  for (const value of values) {
    const parsed = typeof value === 'string' ? Number(value.replaceAll(',', '')) : Number(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
};

function pickRate(row, candidates) {
  for (const key of candidates) {
    const value = row?.[key];
    if (value !== undefined && value !== null) {
      const parsed = number(value?.price, value?.rate, value?.value, value);
      if (parsed) return parsed;
    }
  }
  return null;
}

function normaliseHistory(payload, metal) {
  const rows = Array.isArray(payload.data) ? payload.data : payload.data?.history ?? payload.data?.rates ?? [];
  if (!Array.isArray(rows)) throw new Error(`Unexpected ${metal} history shape from provider`);
  return rows.map(row => {
    const date = row.date ?? row.rate_date ?? row.observed_on;
    const raw = metal === 'gold'
      ? pickRate(row, ['pricePer10g', 'price_per_10g', 'gold999', 'gold_999', 'rate', 'price', 'value'])
      : pickRate(row, ['pricePerKg', 'price_per_kg', 'silver999', 'silver_999', 'rate', 'price', 'value']);
    if (!date || !raw) return null;
    const unitPrice = metal === 'gold' ? raw / 10 : raw / 1000;
    return {
      id: `${metal}-${date}-ibja-999`,
      date: String(date).slice(0, 10),
      metal,
      purity: 999,
      priceInrPerGram: Number(unitPrice.toFixed(4)),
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
    if (rows.length === 0) throw new Error(`Provider returned no usable ${metal} 999 history rows`);
    output.push(...rows);
  }
  return output;
}
