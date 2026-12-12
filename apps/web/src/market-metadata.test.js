import test from 'node:test';
import assert from 'node:assert/strict';
import { describeFreshness, sourceLabel } from './market-metadata.js';

test('labels same-day and up-to-four-day observations as fresh', () => {
  assert.deepEqual(describeFreshness('2026-12-12', '2026-12-12'), {
    status: 'fresh', ageDays: 0, label: 'Fresh · updated today'
  });
  assert.deepEqual(describeFreshness('2026-12-08', '2026-12-12'), {
    status: 'fresh', ageDays: 4, label: 'Fresh · 4 days old'
  });
});

test('labels observations older than the BUY freshness cutoff as stale', () => {
  assert.deepEqual(describeFreshness('2026-12-07', '2026-12-12'), {
    status: 'stale', ageDays: 5, label: 'Stale · 5 days old'
  });
});

test('does not invent freshness for missing, malformed or future observations', () => {
  assert.equal(describeFreshness(null, '2026-12-12').status, 'unknown');
  assert.equal(describeFreshness('bad-date', '2026-12-12').status, 'unknown');
  assert.equal(describeFreshness('2026-12-13', '2026-12-12').status, 'invalid');
});

test('prefers per-metal source and falls back to the report source', () => {
  assert.equal(sourceLabel({ source: 'IBJA via India API' }, 'Report source'), 'IBJA via India API');
  assert.equal(sourceLabel({}, 'IBJA benchmark rates via India API'), 'IBJA benchmark rates via India API');
  assert.equal(sourceLabel(null, null), 'Source unavailable');
});
