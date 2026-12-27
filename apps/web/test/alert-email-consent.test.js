import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAlertPreferences } from '../src/alert-client.js';

const preferences = { monthlyReminder: true, gold: { enabled: true, dipPct: 5 }, silver: { enabled: false, dipPct: 5 } };
test('explicit email consent is preserved, untrusted delivery address is removed', () => {
  assert.equal(normalizeAlertPreferences(preferences).emailDelivery, undefined);
  const value = normalizeAlertPreferences({ ...preferences, emailDelivery: true, verifiedDeliveryEmail: 'other@example.test' });
  assert.equal(value.emailDelivery, true);
  assert.equal(value.verifiedDeliveryEmail, undefined);
  assert.throws(() => normalizeAlertPreferences({ ...preferences, emailDelivery: 'true' }));
});
