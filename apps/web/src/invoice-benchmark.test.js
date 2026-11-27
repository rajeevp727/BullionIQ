import test from 'node:test';
import assert from 'node:assert/strict';
import { compareInvoiceToBenchmark, normalizePurity } from './invoice-benchmark.js';

test('normalizes common karat labels and numeric fineness', () => {
  assert.equal(normalizePurity('22K'), 916);
  assert.equal(normalizePurity('24k'), 999);
  assert.equal(normalizePurity('18K'), 750);
  assert.equal(normalizePurity('916'), 916);
});

test('rejects unsupported purity and metal', () => {
  assert.throws(() => normalizePurity('14K'), /Purity/);
  assert.throws(() => compareInvoiceToBenchmark({ metal: 'platinum', purity: '999', benchmarkRatePerGram: 7000, landedRatePerGram: 7100 }), /Metal/);
});

test('compares 22K invoice landed rate with purity-adjusted 999 benchmark', () => {
  const result = compareInvoiceToBenchmark({ metal: 'gold', purity: '22K', benchmarkRatePerGram: 7000, landedRatePerGram: 6800 });
  assert.equal(result.purity, 916);
  assert.equal(result.adjustedBenchmarkPerGram, 6418.42);
  assert.equal(result.differencePerGram, 381.58);
  assert.equal(result.assessment, 'ABOVE BENCHMARK');
});

test('returns null when no verified benchmark is available', () => {
  assert.equal(compareInvoiceToBenchmark({ metal: 'silver', purity: '999', benchmarkRatePerGram: null, landedRatePerGram: 200 }), null);
});
