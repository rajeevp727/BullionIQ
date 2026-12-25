import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile, readdir, chmod } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { runConfiguredAlerts } from './fixtures/legacy-run-alerts.js';
import { AlertHistory } from './fixtures/alert-history.js';
import { DeliveryClaims } from './fixtures/delivery-claims.js';

const today = '2026-12-05';
const report = { asOfDate: today, gold: { status: 'OK', signal: 'BUY', asOf: today, priceInrPerGram: 12000, drawdownFrom30dHighPct: -5 } };
const prefs = { gold: { enabled: true, dipPct: 5 }, silver: { enabled: false, dipPct: 5 }, monthlyReminder: true, emailDelivery: true };
const accepted = { status: 'sent', channel: 'email', id: '12345678-1234-1234-1234-1234567890ab', providerMessageId: 'fixture' };

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'bullioniq-live-alert-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const preferences = join(root, 'alert-preferences'), history = join(root, 'alert-history'), claims = join(root, 'alert-claims');
  await mkdir(preferences, { mode: 0o700 });
  const env = { BULLION_ALERTS_ENABLED: 'true', BULLION_ALERT_SIMULATE: 'false', BULLION_ALERT_EMAIL_ENABLED: 'true',
    BULLION_ALERT_PREFERENCES_DIR: preferences, BULLION_ALERT_HISTORY_DIR: history, BULLION_ALERT_CLAIMS_DIR: claims,
    BULLION_TRISEND_MESSAGING_ORIGIN: 'https://identity.example.test', BULLION_TRISEND_MESSAGING_API_KEY: 'fixture-key' };
  async function save(id, p = prefs, recipient = 'alice@example.test') {
    const name = createHash('sha256').update(id).digest('hex').toUpperCase() + '.json';
    await writeFile(join(preferences, name), JSON.stringify({ id, userId: id, revision: 'fixture', preferences: p, verifiedDeliveryEmail: recipient }), { mode: 0o600 });
  }
  return { env, save, history: new AlertHistory(history), claims: new DeliveryClaims(claims), claimsDirectory: claims };
}

test('configured consent sends once per account/event and persists provider acceptance', async t => {
  const f = await setup(t); await f.save('alice');
  const calls = [];
  const fetch = async (_url, opts) => {
    calls.push(JSON.parse(opts.body));
    assert.ok((await f.history.read('alice')).some(e => e.deliveryStatus === 'delivery-uncertain'));
    assert.ok((await readdir(f.claimsDirectory)).length >= 1);
    return new Response(JSON.stringify(accepted));
  };
  assert.deepEqual(await runConfiguredAlerts(report, today, f.env, fetch), { accounts: 1, created: 2, simulated: 0, accepted: 2, uncertain: 0 });
  assert.deepEqual(await runConfiguredAlerts(report, today, f.env, fetch), { accounts: 1, created: 0, simulated: 0, accepted: 0, uncertain: 0 });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.recipient === 'alice@example.test'));
  assert.ok((await f.history.read('alice')).every(e => e.deliveryStatus === 'provider-accepted'));
  assert.equal(JSON.stringify(await f.history.read('alice')).includes('alice@example.test'), false);
});

test('missing consent, legacy records and unverified recipient are not sent', async t => {
  const f = await setup(t);
  await f.save('opted-out', { ...prefs, emailDelivery: false });
  const { emailDelivery, ...legacy } = prefs;
  await f.save('legacy', legacy);
  await f.save('missing', prefs, null);
  await f.save('invalid', prefs, 'bad@example.test,other@example.test');
  const result = await runConfiguredAlerts(report, today, f.env, () => { assert.fail('unexpected send'); });
  assert.equal(result.accepted, 0);
  assert.equal(result.created, 8);
  assert.deepEqual(await readdir(f.claimsDirectory), []);
});

test('provider uncertainty remains terminal even across worker restarts', async t => {
  const f = await setup(t); await f.save('alice');
  let count = 0;
  const fail = async () => { count++; throw new Error('private failure'); };
  assert.equal((await runConfiguredAlerts(report, today, f.env, fail)).uncertain, 2);
  assert.equal((await runConfiguredAlerts(report, today, f.env, fail)).uncertain, 0);
  assert.equal(count, 2);
  assert.ok((await f.history.read('alice')).every(e => e.deliveryStatus === 'delivery-uncertain'));
});

test('existing durable claim after crash prevents external side effect', async t => {
  const f = await setup(t); await f.save('alice', { ...prefs, monthlyReminder: false });
  await f.claims.claim('alice', 'dip:gold:' + today);
  assert.equal((await runConfiguredAlerts(report, today, f.env, () => assert.fail('unexpected send'))).uncertain, 1);
  assert.equal((await f.history.read('alice'))[0].deliveryStatus, 'delivery-uncertain');
});

test('changed consent is reread before next event; legacy and simulation cannot send', async t => {
  const f = await setup(t); await f.save('alice');
  let count = 0;
  const fetch = async () => {
    count++; await f.save('alice', { ...prefs, emailDelivery: false });
    return new Response(JSON.stringify(accepted));
  };
  assert.equal((await runConfiguredAlerts(report, today, f.env, fetch)).accepted, 1);
  assert.equal(count, 1);
  await assert.rejects(runConfiguredAlerts(report, today, { ...f.env, BULLION_ALERT_SIMULATE: 'true' }, fetch));
  await assert.rejects(runConfiguredAlerts(report, today, { ...f.env, BULLION_ALERT_SIMULATE: undefined }, fetch));
  await assert.rejects(runConfiguredAlerts(report, today, { ...f.env, BULLION_ALERT_PREFERENCES_DIR: undefined, BULLION_ALERT_ACCOUNTS_FILE: '/legacy' }, fetch));
  await assert.rejects(runConfiguredAlerts(report, today, { ...f.env, BULLION_ALERT_CLAIMS_DIR: f.env.BULLION_ALERT_HISTORY_DIR }, fetch));
  assert.equal(count, 1);
});

test('insecure private preference mode fails before any send', { skip: process.platform === 'win32' }, async t => {
  const f = await setup(t); await f.save('alice');
  await chmod(f.env.BULLION_ALERT_PREFERENCES_DIR, 0o755);
  await assert.rejects(runConfiguredAlerts(report, today, f.env, () => assert.fail('unexpected send')), /Private alert directory/);
});


test('disaster-restore review marker blocks live delivery but leaves simulation available', async t => {
  const f = await setup(t); await f.save('alice');
  const { dirname } = await import('node:path');
  const marker = join(dirname(f.env.BULLION_ALERT_PREFERENCES_DIR), '.restore-review-required');
  await writeFile(marker, 'Reconcile claims and consent', { mode: 0o600 });
  let calls = 0;
  const fetch = async () => { calls++; return new Response(JSON.stringify(accepted)); };
  await assert.rejects(runConfiguredAlerts(report, today, f.env, fetch), /requires delivery-claim and consent reconciliation/);
  assert.equal(calls, 0);
  const simulated = await runConfiguredAlerts(report, today, { ...f.env, BULLION_ALERT_EMAIL_ENABLED: 'false', BULLION_ALERT_SIMULATE: 'true' }, fetch);
  assert.equal(simulated.simulated, 2);
  assert.equal(calls, 0);
});

test('a review marker appearing during a run stops subsequent delivery', async t => {
  const f = await setup(t); await f.save('alice');
  const { dirname } = await import('node:path');
  const marker = join(dirname(f.env.BULLION_ALERT_PREFERENCES_DIR), '.restore-review-required');
  let calls = 0;
  const fetch = async () => {
    calls++;
    await writeFile(marker, 'Review required', { mode: 0o600 });
    return new Response(JSON.stringify(accepted));
  };
  await assert.rejects(runConfiguredAlerts(report, today, f.env, fetch), /requires delivery-claim and consent reconciliation/);
  assert.equal(calls, 1);
  assert.equal((await f.history.read('alice')).filter(e => e.deliveryStatus === 'provider-accepted').length, 1);
});
