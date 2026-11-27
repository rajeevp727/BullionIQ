import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseMetal } from '../src/analysis.js';

const observations = Array.from({ length: 35 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
  return { id: `gold-${date}`, date, metal: 'gold', priceInrPerGram: 10000 - i * 10 };
});

test('insufficient history always returns WAIT', () => {
  const result = analyseMetal('gold', observations.slice(0, 5), '2026-10-05');
  assert.equal(result.signal, 'WAIT');
  assert.equal(result.status, 'INSUFFICIENT_HISTORY');
});

test('missing observations return WAIT', () => {
  const result = analyseMetal('silver', [], '2026-11-04');
  assert.equal(result.signal, 'WAIT');
  assert.equal(result.status, 'NO_DATA');
});

test('stale observations suppress BUY', () => {
  const rows = [...observations, { id: 'gold-old', date: '2026-10-01', metal: 'gold', priceInrPerGram: 5000 }];
  const result = analyseMetal('gold', rows, '2026-11-20');
  assert.equal(result.signal, 'WAIT');
  assert.equal(result.status, 'STALE_DATA');
});
