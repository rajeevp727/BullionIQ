const STORAGE_KEY = 'bullioniq:purchases:v1';
const METALS = new Set(['gold', 'silver']);
const round2 = value => Math.round((value + Number.EPSILON) * 100) / 100;

export function calculatePurchase(input) {
  const weightGrams = Number(input.weightGrams);
  const ratePerGram = Number(input.ratePerGram);
  const gstPercent = Number(input.gstPercent ?? 3);
  const makingCharges = Number(input.makingCharges ?? 0);
  if (!METALS.has(input.metal)) throw new Error('Metal must be gold or silver.');
  if (!Number.isFinite(weightGrams) || weightGrams < 0.001 || weightGrams > 100000 || Math.abs(weightGrams * 1000 - Math.round(weightGrams * 1000)) > 0.000001) throw new Error('Weight must be between 0.001 and 100000 grams with at most three decimal places.');
  if (!Number.isFinite(ratePerGram) || ratePerGram <= 0) throw new Error('Rate per gram must be greater than zero.');
  if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 100) throw new Error('GST must be between 0 and 100%.');
  if (!Number.isFinite(makingCharges) || makingCharges < 0) throw new Error('Making charges cannot be negative.');
  const metalValue = weightGrams * ratePerGram;
  const taxableValue = metalValue + makingCharges;
  const gstAmount = taxableValue * gstPercent / 100;
  if (![metalValue, taxableValue, gstAmount, taxableValue + gstAmount, (taxableValue + gstAmount) / weightGrams].every(Number.isFinite)) throw new Error('Invoice amount is too large.');
  if (taxableValue + gstAmount > 1000000000) throw new Error('Invoice amount is too large.');
  return { metalValue: round2(metalValue), gstAmount: round2(gstAmount), makingCharges: round2(makingCharges), totalPaid: round2(taxableValue + gstAmount), landedRatePerGram: round2((taxableValue + gstAmount) / weightGrams) };
}

export function validatePurchase(input) {
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date + 'T00:00:00Z')) || new Date(input.date + 'T00:00:00Z').toISOString().slice(0,10) !== input.date || input.date < '0001-01-01') throw new Error('Enter a valid purchase date.');
  const calculated = calculatePurchase(input);
  const purity = String(input.purity ?? '').trim();
  if (!purity) throw new Error('Enter the purchase purity.');
  return {
    id: input.id || (globalThis.crypto?.randomUUID?.() || 'purchase-' + Date.now()),
    date: input.date, metal: input.metal, purity,
    weightGrams: Math.round(Number(input.weightGrams) * 1000) / 1000, ratePerGram: round2(Number(input.ratePerGram)),
    gstPercent: Number(input.gstPercent ?? 3), makingCharges: calculated.makingCharges,
    jeweller: String(input.jeweller ?? '').trim().slice(0, 100),
    notes: String(input.notes ?? '').trim().slice(0, 500), ...calculated
  };
}

export function loadPurchases(storage = globalThis.localStorage) {
  try {
    const parsed = JSON.parse(storage?.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => item && typeof item.id === 'string' && METALS.has(item.metal) && Number.isFinite(item.weightGrams) && item.weightGrams > 0 && Number.isFinite(item.totalPaid) && item.totalPaid >= 0);
  } catch { return []; }
}

export function savePurchases(purchases, storage = globalThis.localStorage) {
  if (!Array.isArray(purchases)) throw new Error('Purchases must be a list.');
  storage?.setItem(STORAGE_KEY, JSON.stringify(purchases));
}

export function getMonthlyProgress(purchases, month, targets = { gold: 2, silver: 200 }) {
  return Object.fromEntries(['gold', 'silver'].map(metal => {
    const grams = purchases.filter(p => p.metal === metal && p.date?.slice(0, 7) === month).reduce((sum, p) => sum + Number(p.weightGrams || 0), 0);
    const target = Number(targets[metal]) || 0;
    return [metal, { grams: Math.round(grams * 1000) / 1000, target, percent: target > 0 ? round2(grams / target * 100) : 0 }];
  }));
}

export function toPurchaseCsv(purchases) {
  const columns = ['date','metal','purity','weightGrams','ratePerGram','metalValue','makingCharges','gstPercent','gstAmount','totalPaid','landedRatePerGram','jeweller','notes'];
  const quote = value => {
    let cell = String(value ?? '');
    if (typeof value === 'string' && (/^[\s\uFEFF]*[=+\-@]/u.test(cell) || /^[\t\r\n]/u.test(cell))) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  };
  return [columns.join(','), ...purchases.map(p => columns.map(key => quote(p[key])).join(','))].join('\n');
}
