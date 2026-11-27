const STORAGE_KEY = 'bullioniq:user-data:v1';
const PURCHASES_KEY = 'bullioniq:purchases:v1';

export const DEFAULT_USER_DATA = Object.freeze({
  profile: { name: '', dob: '' },
  targets: { gold: 2, silver: 200 },
  purchases: []
});

export function loadLocalUserData(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(STORAGE_KEY) || '{}');
    const purchases = JSON.parse(storage?.getItem(PURCHASES_KEY) || '[]');
    return normalizeUserData({ ...raw, purchases: Array.isArray(raw.purchases) ? raw.purchases : purchases });
  } catch {
    return structuredClone(DEFAULT_USER_DATA);
  }
}

export function normalizeUserData(value = {}) {
  const targets = value.targets || {};
  return {
    profile: {
      name: String(value.profile?.name || '').trim().slice(0, 100),
      dob: /^\d{4}-\d{2}-\d{2}$/.test(value.profile?.dob || '') ? value.profile.dob : ''
    },
    targets: {
      gold: validTarget(targets.gold, 2),
      silver: validTarget(targets.silver, 200)
    },
    purchases: Array.isArray(value.purchases) ? value.purchases.filter(isPurchase).slice(0, 5000) : []
  };
}

function validTarget(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100000 ? number : fallback;
}

function isPurchase(p) {
  return p && typeof p.id === 'string' && ['gold', 'silver'].includes(p.metal) &&
    /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') &&
    Number.isFinite(Number(p.weightGrams)) && Number(p.weightGrams) > 0 &&
    Number.isFinite(Number(p.totalPaid)) && Number(p.totalPaid) >= 0;
}

export function mergeUserData(remote, local) {
  const merged = new Map();
  for (const item of [...(remote?.purchases || []), ...(local?.purchases || [])]) {
    if (isPurchase(item)) merged.set(item.id, item);
  }
  const localHasProfile = Boolean(local?.profile?.name || local?.profile?.dob);
  const localHasTargets = local?.targets && (Number(local.targets.gold) !== 2 || Number(local.targets.silver) !== 200);
  return normalizeUserData({
    profile: localHasProfile ? local.profile : remote?.profile,
    targets: localHasTargets ? local.targets : remote?.targets,
    purchases: [...merged.values()].sort((a, b) => b.date.localeCompare(a.date))
  });
}

export function saveLocalUserData(data, storage = globalThis.localStorage) {
  const normalized = normalizeUserData(data);
  storage?.setItem(STORAGE_KEY, JSON.stringify(normalized));
  storage?.setItem(PURCHASES_KEY, JSON.stringify(normalized.purchases));
  return normalized;
}

export async function fetchUserData(apiUrl, accessToken, fetchImpl = fetch) {
  if (!apiUrl || !accessToken) throw new Error('Sign in and configure the BullionIQ data API to sync.');
  const response = await fetchImpl(apiUrl.replace(/\/$/, '') + '/api/me/data', {
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  if (!response.ok) throw new Error(response.status === 401 ? 'Your session expired. Please sign in again.' : 'Could not load your cloud data.');
  return normalizeUserData(await response.json());
}

export async function saveUserData(apiUrl, accessToken, data, fetchImpl = fetch) {
  if (!apiUrl || !accessToken) throw new Error('Sign in and configure the BullionIQ data API to sync.');
  const response = await fetchImpl(apiUrl.replace(/\/$/, '') + '/api/me/data', {
    method: 'PUT',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify(normalizeUserData(data))
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || 'Could not save your cloud data.');
  return normalizeUserData(body);
}
