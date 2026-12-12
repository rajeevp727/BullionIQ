import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseHistory } from '../src/provider.js';

test('normalises gold 999 per-10g rates to INR per gram with source metadata', () => {
  const rows = normaliseHistory({
    data: [{ date: '2026-12-10', purity: 999, pricePer10g: '72,500.00' }]
  }, 'gold');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'gold-2026-12-10-ibja-999');
  assert.equal(rows[0].date, '2026-12-10');
  assert.equal(rows[0].metal, 'gold');
  assert.equal(rows[0].purity, 999);
  assert.equal(rows[0].priceInrPerGram, 7250);
  assert.equal(rows[0].source, 'IBJA via India API');
  assert.equal(rows[0].sourceUrl, 'https://ibjarates.com/');
  assert.equal(rows[0].sourceUnit, 'INR/10g');
  assert.equal(rows[0].includesGst, false);
  assert.equal(rows[0].includesMakingCharges, false);
});

test('accepts direct INR-per-gram gold benchmark values', () => {
  const rows = normaliseHistory({
    data: [{ rate_date: '2026-12-11T00:00:00Z', priceInrPerGram: 7312.34567 }]
  }, 'gold');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].priceInrPerGram, 7312.3457);
});

test('rejects invalid dates, non-positive prices and explicitly non-999 gold purity', () => {
  const rows = normaliseHistory({
    data: [
      { date: 'not-a-date', pricePer10g: 72000 },
      { date: '2026-02-30', pricePer10g: 72000 },
      { date: '2026-12-10', pricePer10g: 0 },
      { date: '2026-12-10', pricePer10g: -1 },
      { date: '2026-12-10', purity: 916, pricePer10g: 72000 }
    ]
  }, 'gold');
  assert.deepEqual(rows, []);
});

test('returns no observations for malformed provider data envelopes', () => {
  assert.deepEqual(normaliseHistory({ data: null }, 'gold'), []);
  assert.throws(() => normaliseHistory({ data: 'unexpected' }, 'gold'), /Unexpected gold history shape/);
});
