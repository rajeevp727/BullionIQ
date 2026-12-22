export function normalizeAlertPreferences(input) {
  if (typeof input?.monthlyReminder !== 'boolean') throw new Error('Invalid monthly reminder preference.');
  const result = { monthlyReminder: input.monthlyReminder };
  if (input.emailDelivery !== undefined) {
    if (typeof input.emailDelivery !== 'boolean') throw new Error('Invalid email delivery preference.');
    result.emailDelivery = input.emailDelivery;
  }
  for (const metal of ['gold', 'silver']) {
    const rule = input[metal];
    const dipPct = typeof rule?.dipPct === 'string' && rule.dipPct.trim() ? Number(rule.dipPct) : rule?.dipPct;
    if (typeof rule?.enabled !== 'boolean' || !Number.isFinite(dipPct) || dipPct <= 0 || dipPct > 100)
      throw new Error('Enter a dip threshold above 0 and at most 100 for each metal.');
    result[metal] = { enabled: rule.enabled, dipPct };
  }
  return result;
}

export async function alertRequest(base, token, resource, payload, fetchImpl = fetch, signal) {
  if (!base || !token) throw new Error('Sign in and configure the data API to manage alerts.');
  const url = new URL(base);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Invalid data API origin.');
  if (!['preferences','history'].includes(resource) || (payload !== undefined && resource !== 'preferences')) throw new Error('Invalid alert request.');
  const response = await fetchImpl(url.origin + '/api/me/alerts/' + resource, {
    method: payload === undefined ? 'GET' : 'PUT', redirect: 'error', cache: 'no-store', signal,
    headers: { Authorization: 'Bearer ' + token, ...(payload === undefined ? {} : {'Content-Type':'application/json'}) },
    ...(payload === undefined ? {} : {body: JSON.stringify({revision: payload.revision, preferences: normalizeAlertPreferences(payload.preferences)})})
  });
  if (response.status === 401) throw new Error('Session expired. Sign in again.');
  if (response.status === 400) throw new Error('Check the thresholds and verified email requirements.');
  if (response.status === 409) throw new Error('Preferences changed. Reload before saving.');
  if (!response.ok) throw new Error('Alert service is unavailable. Try again.');
  const data = await response.json();
  if (resource === 'history') {
    if (!Array.isArray(data)) throw new Error('Invalid alert history response.');
    return data;
  }
  if (typeof data?.revision !== 'string' || !data.revision) throw new Error('Invalid alert revision.');
  return { revision: data.revision, preferences: normalizeAlertPreferences(data.preferences),
    ...(typeof data.emailDeliveryAvailable === 'boolean' ? { emailDeliveryAvailable: data.emailDeliveryAvailable } : {}) };
}
