import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOAuthLoginUrl, exchangeAuthCode } from './auth-client.js';

test('Google OAuth URL includes the BullionIQ app, role and exact callback URI', () => {
  const url = new URL(buildOAuthLoginUrl('https://auth.example.com/', 'google', 'bullioniq', 'https://bullion.example.com/'));
  assert.equal(url.origin, 'https://auth.example.com');
  assert.equal(url.pathname, '/auth/google/login');
  assert.equal(url.searchParams.get('appId'), 'bullioniq');
  assert.equal(url.searchParams.get('role'), 'BullionIQ');
  assert.equal(url.searchParams.get('redirectUri'), 'https://bullion.example.com/');
});

test('Microsoft OAuth URL is supported and unknown providers are rejected', () => {
  assert.ok(buildOAuthLoginUrl('https://auth.example.com', 'microsoft', 'bullioniq', 'https://bullion.example.com/').includes('/auth/microsoft/login?'));
  assert.throws(() => buildOAuthLoginUrl('https://auth.example.com', 'facebook', 'bullioniq', 'https://bullion.example.com/'), /Unsupported/);
});

test('authorization code exchange returns only a complete token session', async () => {
  const session = await exchangeAuthCode('https://auth.example.com/', 'one-time-code', async (url, options) => {
    assert.equal(url, 'https://auth.example.com/auth/exchange');
    assert.equal(JSON.parse(options.body).code, 'one-time-code');
    return { ok: true, json: async () => ({ accessToken: 'access', refreshToken: 'refresh' }) };
  });
  assert.equal(session.accessToken, 'access');
  assert.equal(session.refreshToken, 'refresh');
});

test('authorization code exchange rejects incomplete or failed responses', async () => {
  await assert.rejects(() => exchangeAuthCode('https://auth.example.com', 'code', async () => ({ ok: true, json: async () => ({ accessToken: 'only' }) })), /incomplete session/);
  await assert.rejects(() => exchangeAuthCode('https://auth.example.com', 'code', async () => ({ ok: false, json: async () => ({ message: 'expired code' }) })), /expired code/);
});
