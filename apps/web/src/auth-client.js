function readResponseBody(response) {
  return response.json().catch(() => ({}));
}

function responseError(body, fallback) {
  return new Error(body?.message || fallback);
}

function requireApiBase(apiBase) {
  if (!apiBase) throw new Error('TriSend API is not configured.');
  let url;
  try { url = new URL(apiBase); } catch { throw new Error('Invalid TriSend API origin.'); }
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && local)) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Invalid TriSend API origin.');
  return url.origin;
}

export function buildOAuthLoginUrl(apiBase, provider, appId, redirectUri) {
  const base = requireApiBase(apiBase);
  if (!['google', 'microsoft'].includes(provider)) throw new Error('Unsupported sign-in provider.');
  if (!appId?.trim()) throw new Error('A TriSend application ID is required.');
  let callback;
  try { callback = new URL(redirectUri); }
  catch { throw new Error('A valid OAuth callback URI is required.'); }
  if (!(callback.protocol === 'https:' || (callback.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(callback.hostname))) || callback.username || callback.password || callback.hash) throw new Error('The OAuth callback URI must use HTTP or HTTPS.');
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
    method: 'POST', redirect: 'error', cache: 'no-store',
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
    method: 'POST', redirect: 'error', cache: 'no-store',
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
    method: 'POST', redirect: 'error', cache: 'no-store',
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


export async function validateAuthSession(apiBase, session, fetchImpl = fetch) {
  const base = requireApiBase(apiBase);
  if (!session?.accessToken) throw new Error('An access token is required to validate the session.');

  let activeSession = session;
  let response = await fetchImpl(base + '/auth/me', {
    redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + activeSession.accessToken }
  });

  if (response.status === 401 && activeSession.refreshToken) {
    const refreshResponse = await fetchImpl(base + '/auth/refresh', {
      method: 'POST', redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: activeSession.refreshToken })
    });
    const refreshed = await readResponseBody(refreshResponse);
    if (!refreshResponse.ok) throw responseError(refreshed, 'Your session has expired. Please sign in again.');
    if (!refreshed.accessToken || !refreshed.refreshToken) {
      throw new Error('TriSend returned an incomplete refreshed session.');
    }
    activeSession = refreshed;
    response = await fetchImpl(base + '/auth/me', {
      redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + activeSession.accessToken }
    });
  }

  const user = await readResponseBody(response);
  if (!response.ok) throw responseError(user, 'TriSend could not verify this session. Please sign in again.');
  if (typeof user.id !== 'string' || !user.id.trim() ||
      (user.appId !== undefined && user.appId !== 'bullioniq') ||
      (user.role !== undefined && user.role !== 'BullionIQ'))
    throw new Error('TriSend returned an invalid user identity.');
  return { session: activeSession, user };
}

export async function logoutAuthSession(apiBase, session, fetchImpl = fetch) {
  if (!session?.accessToken) return false;
  const base = requireApiBase(apiBase);
  const response = await fetchImpl(base + '/auth/logout', {
    method: 'POST', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + session.accessToken }
  });
  const body = await readResponseBody(response);
  if (!response.ok) throw responseError(body, 'TriSend could not revoke this session.');
  return true;
}
