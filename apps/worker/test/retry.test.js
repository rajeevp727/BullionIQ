import test from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from '../src/retry.js';

test('withRetry returns on a later successful attempt', async () => {
  let calls = 0;
  const waits = [];
  const result = await withRetry(async () => {
    calls++;
    if (calls < 3) throw new Error('temporary upstream failure');
    return 'ok';
  }, { attempts: 3, delayMs: 10, sleep: async ms => waits.push(ms) });
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(waits, [10, 20]);
});

test('withRetry fails after the configured attempt limit', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => { calls++; throw new Error('provider down'); }, {
      attempts: 3, delayMs: 1, sleep: async () => {}
    }),
    /failed after 3 attempts/
  );
  assert.equal(calls, 3);
});
