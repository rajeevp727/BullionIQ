import test from 'node:test';
import assert from 'node:assert/strict';
import { createTriSendEmailSender, isDeliveryMailbox } from '../src/trisend-email.js';

const origin = 'https://identity.example.test';
const apiKey = 'synthetic-fixture-key';
const monthly = { id: 'monthly:2026-12', type: 'monthly-reminder', createdDate: '2026-12-05' };
const input = { accountId: 'alice', recipient: 'alice@example.test', event: monthly };
const accepted = { id: '12345678-1234-1234-1234-1234567890ab', status: 'sent', channel: 'email', providerMessageId: 'provider-fixture' };
function setup(response = accepted) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return new Response(JSON.stringify(response), { status: 200 });
  };
  return { calls, send: createTriSendEmailSender({ origin, apiKey, fetchImpl }) };
}

test('TriSend email uses the real message contract without exposing provider key in payload', async () => {
  const { calls, send } = setup();
  assert.deepEqual(await send(input), { messageId: accepted.id, providerMessageId: accepted.providerMessageId });
  const [{ url, options, body }] = calls;
  assert.equal(url, origin + '/v1/messages');
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
  assert.equal(options.headers.Authorization, 'Bearer ' + apiKey);
  assert.equal(body.channel, 'email');
  assert.equal(body.recipient, input.recipient);
  assert.equal(typeof body.subject, 'string');
  assert.ok(body.body.length > 0);
  assert.match(body.idempotencyKey, /^bullioniq-[a-f0-9]{64}$/);
  assert.equal(JSON.stringify(body).includes(apiKey), false);
});

test('stable per-account event idempotency key differs across accounts and alert events', async () => {
  const { calls, send } = setup();
  await send(input);
  await send({ ...input, recipient: 'new@example.test' });
  await send({ ...input, accountId: 'bob', recipient: 'bob@example.test' });
  await send({ ...input, event: { type: 'price-dip', id: 'dip:gold:2026-12-05', metal: 'gold', observationDate: '2026-12-05', priceInrPerGram: 12000, dipPct: 5 } });
  assert.equal(calls[0].body.idempotencyKey, calls[1].body.idempotencyKey);
  assert.equal(new Set([calls[0].body.idempotencyKey, calls[2].body.idempotencyKey, calls[3].body.idempotencyKey]).size, 3);
});

test('invalid configuration or input fails before transport', async () => {
  for (const base of ['http://example.test', origin + '/', origin + '/path', 'https://user@identity.example.test', origin + '?q=x'])
    assert.throws(() => createTriSendEmailSender({ origin: base, apiKey }));
  for (const key of ['', 'x\ny', ' x', 'a'.repeat(513)])
    assert.throws(() => createTriSendEmailSender({ origin, apiKey: key }));
  const { calls, send } = setup();
  for (const recipient of ['a@example.test,b@example.test', 'Alice <a@example.test>', 'a@example.test\n', '..a@example.test', 'a'.repeat(65) + '@example.test'])
    await assert.rejects(send({ ...input, recipient }), /identity/);
  assert.equal(isDeliveryMailbox('first+tag@example.test'), true);
  await assert.rejects(send({ ...input, accountId: '' }), /identity/);
  await assert.rejects(send({ ...input, event: { ...monthly, id: 'monthly:2027-01' } }), /event/);
  assert.equal(calls.length, 0);
});

test('malformed success cannot be accepted as sent', async () => {
  for (const value of [null, {}, { ...accepted, status: 'delivered' }, { ...accepted, id: 'not-a-guid' }, { ...accepted, channel: 'sms' }, { ...accepted, providerMessageId: ' ' }]) {
    const { send } = setup(value);
    await assert.rejects(send(input), /acceptance could not be confirmed/);
  }
});

test('transport failure, HTTP failure and timeout are not retried or logged as sent', async () => {
  for (const handler of [
    async () => { throw new Error('private provider error'); },
    async () => new Response('sensitive response', { status: 502 }),
    async () => new Response('{', { status: 200 }),
    async (_url, opts) => new Promise((_resolve, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason), { once: true }))
  ]) {
    let calls = 0;
    // Keep timeout test's event loop alive; Node timeout signals do not hold the loop.
    const keepAlive = setInterval(() => {}, 50);
    try {
      const send = createTriSendEmailSender({ origin, apiKey, timeoutMs: 5,
        fetchImpl: async (...args) => { calls++; return handler(...args); } });
      await assert.rejects(send(input), error => error.message === 'TriSend email acceptance could not be confirmed');
      assert.equal(calls, 1);
    } finally { clearInterval(keepAlive); }
  }
});
