import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAlertPreferences, alertRequest } from '../src/alert-client.js';

const preferences = { monthlyReminder: true, gold: { enabled: true, dipPct: 5 }, silver: { enabled: false, dipPct: 5 } };
test('explicit email consent is preserved, untrusted delivery address is removed', () => {
  assert.equal(normalizeAlertPreferences(preferences).emailDelivery, undefined);
  const value = normalizeAlertPreferences({ ...preferences, emailDelivery: true, verifiedDeliveryEmail: 'other@example.test' });
  assert.equal(value.emailDelivery, true);
  assert.equal(value.verifiedDeliveryEmail, undefined);
  assert.throws(() => normalizeAlertPreferences({ ...preferences, emailDelivery: 'true' }));
});

test('client sends only normalized consent and reads verified availability', async () => {
  let request;
  const result = await alertRequest('https://api.example.test', 'fixture-token', 'preferences',
    { revision: 'new', preferences: { ...preferences, emailDelivery: true }, verifiedDeliveryEmail: 'other@example.test' },
    async (_url, options) => {
      request = JSON.parse(options.body);
      return new Response(JSON.stringify({ revision: 'saved', preferences: request.preferences, emailDeliveryAvailable: true }));
    });
  assert.deepEqual(Object.keys(request).sort(), ['preferences', 'revision']);
  assert.equal(request.preferences.emailDelivery, true);
  assert.equal(result.emailDeliveryAvailable, true);
  await assert.rejects(alertRequest('https://api.example.test', 'fixture-token', 'preferences',
    { revision: 'new', preferences }, async () => new Response('{}', { status: 400 })), /verified email/);
});
