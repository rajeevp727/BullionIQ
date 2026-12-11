function readResponseBody(response) {
  return response.json().catch(() => ({}));
}

function responseError(body, fallback) {
  return new Error(body?.message || fallback);
}

function requireApiBase(apiBase) {
  if (!apiBase) throw new Error('TriSend API is not configured.');
  return apiBase.replace(/\/$/, '');
}

export function buildOAuthLoginUrl(apiBase, provider, appId, redirectUri) {
  const base = requireApiBase(apiBase);
  if (!['google', 'microsoft'].includes(provider)) throw new Error('Unsupported sign-in provider.');
  if (!appId?.trim()) throw new Error('A TriSend application ID is required.');
  let callback;
  try { callback = new URL(redirectUri); }
  catch { throw new Error('A valid OAuth callback URI is required.'); }
  if (!['https:', 'http:'].includes(callback.protocol)) throw new Error('The OAuth callback URI must use HTTP or HTTPS.');
  const query = new URLSearchParams({ appId: appId.trim(), role: 'BullionIQ', redirectUri: callback.toString() });
  return base + '/auth/' + provider + '/login?' + query.toString();
}

export function readOAuthCallback(search) {
  const params = new URLSearchParams(search || '');
  return {
    authCode: params.get('auth_code'),
    authError: params.get('error') || params.get('auth_error')
  };
}

export async function requestEmailOtp(apiBase, email, appId, fetchImpl = fetch) {
  const base = requireApiBase(apiBase);
  if (!email?.trim() || !appId) throw new Error('An email address and application ID are required.');
  const response = await fetchImpl(base + '/auth/email-otp/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), appId })
  });
  const body = await readResponseBody(response);
  if (!response.ok) throw responseError(body, 'OTP could not be requested. Please try again.');
  return body;
}

export async function exchangeAuthCode(apiBase, code, fetchImpl = fetch) {
  const base = requireApiBase(apiBase);
  if (!code) throw new Error('A TriSend authorization code is required.');
  const response = await fetchImpl(base + '/auth/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, replaceOldest: false })
  });
  const session = await readResponseBody(response);
  if (!response.ok) throw responseError(session, 'Unable to complete sign-in.');
  if (!session.accessToken || !session.refreshToken) throw new Error('TriSend returned an incomplete session.');
  return session;
}

export async function signInWithEmailOtp(apiBase, { email, appId, otp }, fetchImpl = fetch) {
  const base = requireApiBase(apiBase);
  if (!email?.trim() || !appId || !/^\d{6}$/.test(otp || '')) {
    throw new Error('A valid email address, application ID and six-digit verification code are required.');
  }

  const verificationResponse = await fetchImpl(base + '/auth/email-otp/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), appId, otp })
  });
  const verification = await readResponseBody(verificationResponse);
  if (!verificationResponse.ok) {
    throw responseError(verification, 'OTP verification failed. Check the code or request a new one.');
  }
  if (!verification.authCode) throw new Error('TriSend did not return an authentication code.');

  return exchangeAuthCode(base, verification.authCode, fetchImpl);
}
