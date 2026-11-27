export function buildOAuthLoginUrl(apiBase, provider, appId, redirectUri) {
  if (!apiBase) throw new Error('TriSend API is not configured.');
  if (!['google', 'microsoft'].includes(provider)) throw new Error('Unsupported sign-in provider.');
  const query = new URLSearchParams({ appId, role: 'BullionIQ', redirectUri });
  return apiBase.replace(/\\/$/, '') + '/auth/' + provider + '/login?' + query.toString();
}

export async function exchangeAuthCode(apiBase, code, fetchImpl = fetch) {
  if (!apiBase || !code) throw new Error('A TriSend API URL and authorization code are required.');
  const response = await fetchImpl(apiBase.replace(/\\/$/, '') + '/auth/exchange', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, replaceOldest: false })
  });
  const session = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(session.message || 'Unable to complete provider sign-in.');
  if (!session.accessToken || !session.refreshToken) throw new Error('TriSend returned an incomplete session.');
  return session;
}
