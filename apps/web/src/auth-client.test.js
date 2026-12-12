import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOAuthLoginUrl, exchangeAuthCode, readOAuthCallback, requestEmailOtp, signInWithEmailOtp } from './auth-client.js';

const okJson = body => ({ ok: true, status: 200, json: async () => body });
const failedJson = (status, body) => ({ ok: false, status, json: async () => body });

test('Google OAuth URL includes the BullionIQ app, role and exact callback URI', () => {
  const url = new URL(buildOAuthLoginUrl('https://auth.example.com/', 'google', 'bullioniq', 'https://bullion.example.com/'));
  assert.equal(url.origin, 'https://auth.example.com');
  assert.equal(url.pathname, '/auth/google/login');
  assert.equal(url.searchParams.get('appId'), 'bullioniq');
  assert.equal(url.searchParams.get('role'), 'BullionIQ');
  assert.equal(url.searchParams.get('redirectUri'), 'https://bullion.example.com/');
});

test('Microsoft OAuth URL carries the exact BullionIQ app, role and callback', () => {
  const url = new URL(buildOAuthLoginUrl(
    'https://auth.example.com/',
    'microsoft',
    'bullioniq',
    'https://bullion.example.com/account'
  ));
  assert.equal(url.origin, 'https://auth.example.com');
  assert.equal(url.pathname, '/auth/microsoft/login');
  assert.equal(url.searchParams.get('appId'), 'bullioniq');
  assert.equal(url.searchParams.get('role'), 'BullionIQ');
  assert.equal(url.searchParams.get('redirectUri'), 'https://bullion.example.com/account');
});

test('Microsoft OAuth launch rejects unknown providers and unsafe callback configuration', () => {
  assert.throws(() => buildOAuthLoginUrl('https://auth.example.com', 'facebook', 'bullioniq', 'https://bullion.example.com/'), /Unsupported/);
  assert.throws(() => buildOAuthLoginUrl('https://auth.example.com', 'microsoft', '', 'https://bullion.example.com/'), /application ID/);
  assert.throws(() => buildOAuthLoginUrl('https://auth.example.com', 'microsoft', 'bullioniq', 'javascript:alert(1)'), /HTTP or HTTPS/);
});

test('OTP request posts the exact TriSend payload and accepts 202', async () => {
  const result = await requestEmailOtp('https://auth.example.com/', '  user@example.com ', 'bullioniq', async (url, options) => {
    assert.equal(url, 'https://auth.example.com/auth/email-otp/request');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(options.body), { email: 'user@example.com', appId: 'bullioniq' });
    return { ok: true, status: 202, json: async () => ({ message: 'If eligible, a code was sent.' }) };
  });
  assert.match(result.message, /code was sent/);
});

test('OTP request rejects missing configuration, invalid input and server errors', async () => {
  await assert.rejects(() => requestEmailOtp('', 'user@example.com', 'bullioniq'), /not configured/);
  await assert.rejects(() => requestEmailOtp('https://auth.example.com', '', 'bullioniq'), /required/);
  await assert.rejects(() => requestEmailOtp('https://auth.example.com', 'user@example.com', 'bullioniq', async () => failedJson(429, { message: 'Too many requests' })), /Too many requests/);
});

test('email OTP verification exchanges the one-time auth code for a complete session', async () => {
  const calls = [];
  const session = await signInWithEmailOtp('https://auth.example.com/', {
    email: 'user@example.com', appId: 'bullioniq', otp: '012345'
  }, async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/auth/email-otp/verify')) {
      assert.deepEqual(JSON.parse(options.body), { email: 'user@example.com', appId: 'bullioniq', otp: '012345' });
      return okJson({ authCode: 'short-lived-auth-code', expiresInSeconds: 120 });
    }
    assert.equal(url, 'https://auth.example.com/auth/exchange');
    assert.deepEqual(JSON.parse(options.body), { code: 'short-lived-auth-code', replaceOldest: false });
    return okJson({ accessToken: 'access', refreshToken: 'refresh', user: { id: 'user-1' } });
  });
  assert.equal(calls.length, 2);
  assert.equal(session.accessToken, 'access');
  assert.equal(session.refreshToken, 'refresh');
  assert.equal(session.user.id, 'user-1');
});

test('invalid, expired, reused and throttled OTP responses stop before code exchange', async () => {
  const failures = [
    { message: 'invalid code', status: 400 },
    { message: 'expired code', status: 400 },
    { message: 'code already used', status: 400 },
    { message: 'Too many attempts', status: 429 }
  ];
  for (const { message, status } of failures) {
    let calls = 0;
    await assert.rejects(() => signInWithEmailOtp('https://auth.example.com', {
      email: 'user@example.com', appId: 'bullioniq', otp: '123456'
    }, async () => {
      calls += 1;
      return failedJson(status, { message });
    }), error => error.message === message);
    assert.equal(calls, 1, 'exchange must not run after failed OTP verification');
  }
});

test('OTP verification validates input and rejects a missing auth code', async () => {
  await assert.rejects(() => signInWithEmailOtp('https://auth.example.com', {
    email: 'user@example.com', appId: 'bullioniq', otp: '123'
  }), /six-digit/);
  await assert.rejects(() => signInWithEmailOtp('https://auth.example.com', {
    email: 'user@example.com', appId: 'bullioniq', otp: '123456'
  }, async () => okJson({})), /did not return an authentication code/);
});

test('authorization code exchange rejects incomplete or failed responses', async () => {
  await assert.rejects(() => exchangeAuthCode('https://auth.example.com', 'code', async () => okJson({ accessToken: 'only' })), /incomplete session/);
  await assert.rejects(() => exchangeAuthCode('https://auth.example.com', 'code', async () => failedJson(400, { message: 'expired code' })), /expired code/);
});

test('Google OAuth launch rejects missing app configuration and unsafe callback schemes', () => {
  assert.throws(() => buildOAuthLoginUrl('https://auth.example.com', 'google', '', 'https://bullion.example.com/'), /application ID/);
  assert.throws(() => buildOAuthLoginUrl('https://auth.example.com', 'google', 'bullioniq', 'javascript:alert(1)'), /HTTP or HTTPS/);
  assert.throws(() => buildOAuthLoginUrl('https://auth.example.com', 'google', 'bullioniq', 'not a URL'), /valid OAuth callback URI/);
});

test('OAuth callback extracts the one-time code and provider errors', () => {
  assert.deepEqual(readOAuthCallback('?auth_code=one-time-code'), { authCode: 'one-time-code', authError: null });
  assert.deepEqual(readOAuthCallback('?error=access_denied'), { authCode: null, authError: 'access_denied' });
  assert.deepEqual(readOAuthCallback('?auth_error=invalid_state'), { authCode: null, authError: 'invalid_state' });
  assert.deepEqual(readOAuthCallback(''), { authCode: null, authError: null });
});

test('OAuth callback exchanges only the TriSend one-time code for a complete session', async () => {
  const session = await exchangeAuthCode('https://auth.example.com/', 'oauth-ticket', async (url, options) => {
    assert.equal(url, 'https://auth.example.com/auth/exchange');
    assert.equal(options.method, 'POST');
    assert.deepEqual(JSON.parse(options.body), { code: 'oauth-ticket', replaceOldest: false });
    return okJson({ accessToken: 'access', refreshToken: 'refresh', user: { id: 'google-user' } });
  });
  assert.equal(session.user.id, 'google-user');
});


test('Microsoft OAuth callback returns a one-time code that exchanges into a complete BullionIQ session', async () => {
  const callback = readOAuthCallback('?auth_code=microsoft-one-time-code');
  assert.deepEqual(callback, { authCode: 'microsoft-one-time-code', authError: null });

  const session = await exchangeAuthCode('https://auth.example.com', callback.authCode, async (url, options) => {
    assert.equal(url, 'https://auth.example.com/auth/exchange');
    assert.deepEqual(JSON.parse(options.body), {
      code: 'microsoft-one-time-code',
      replaceOldest: false
    });
    return okJson({
      accessToken: 'microsoft-access',
      refreshToken: 'microsoft-refresh',
      user: { id: 'microsoft-user', email: 'user@outlook.com' }
    });
  });

  assert.equal(session.accessToken, 'microsoft-access');
  assert.equal(session.refreshToken, 'microsoft-refresh');
  assert.equal(session.user.email, 'user@outlook.com');
});

test('Microsoft OAuth provider denial is surfaced without attempting token exchange', async () => {
  const callback = readOAuthCallback('?error=access_denied');
  assert.equal(callback.authError, 'access_denied');
  assert.equal(callback.authCode, null);
});
