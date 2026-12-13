import test from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from '../src/retry.js';

test('withRetry returns on a later successful attempt with bounded exponential delay', async () => {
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
    /failed after 3 attempt/
  );
  assert.equal(calls, 3);
});

test('withRetry does not retry permanent HTTP client errors', async () => {
  let calls = 0;
  await assert.rejects(
    withRetry(async () => {
      calls++;
      const error = new Error('invalid request');
      error.status = 400;
      throw error;
    }, { attempts: 4, sleep: async () => assert.fail('must not sleep') }),
    /failed after 1 attempt/
  );
  assert.equal(calls, 1);
});

test('withRetry retries timeout, rate limit and server errors', async () => {
  for (const status of [408, 429, 500, 503]) {
    let calls = 0;
    const result = await withRetry(async () => {
      calls++;
      if (calls === 1) {
        const error = new Error('temporary');
        error.status = status;
        throw error;
      }
      return 'ok';
    }, { attempts: 2, sleep: async () => {} });
    assert.equal(result, 'ok');
    assert.equal(calls, 2);
  }
});

test('retry settings reject unsafe values before invoking operation', async () => {
  for (const options of [{attempts:6},{attempts:0},{delayMs:-1},{delayMs:30001},{delayMs:NaN}])
    await assert.rejects(withRetry(async()=>assert.fail('unexpected operation'),options));
});
test('retry backoff is capped at thirty seconds',async()=>{
  const waits=[];
  await assert.rejects(withRetry(async()=>{throw new Error('down');},{attempts:5,delayMs:20000,sleep:async ms=>waits.push(ms)}));
  assert.deepEqual(waits,[20000,30000,30000,30000]);
});
