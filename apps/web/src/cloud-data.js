const STORAGE_KEY = 'bullioniq:user-data:v1';
const PURCHASES_KEY = 'bullioniq:purchases:v1';
const ACCOUNT_STORAGE_PREFIX = 'bullioniq:user-data:v1:account:';
const LEGACY_MIGRATION_KEY = 'bullioniq:user-data:v1:legacy-migrated-to';

export const DEFAULT_USER_DATA = Object.freeze({
  profile: { name: '', dob: '' },
  targets: { gold: 2, silver: 200 },
  purchases: []
});

// Reject damaged caches without modifying their original bytes. Missing keys alone
// are treated as a new ledger.
function readCachedObject(raw) {
  if (raw == null) return {};
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid cached user data.');
  if ('purchases' in value && (!Array.isArray(value.purchases) || value.purchases.some(p => !isPurchase(p)))) throw new Error('Invalid cached purchases.');
  assertPurchaseLimit(value);
  return value;
}
function cacheError() {
  return new Error('Local user data cannot be read safely. Original records were preserved; synchronization is blocked until recovery.');
}
export function loadLocalUserData(storage = globalThis.localStorage) {
  try {
    const raw = readCachedObject(storage?.getItem(STORAGE_KEY));
    if (!Array.isArray(raw.purchases)) {
      const purchases = JSON.parse(storage?.getItem(PURCHASES_KEY) ?? '[]');
      raw.purchases = purchases;
      readCachedObject(JSON.stringify(raw));
    }
    return normalizeUserData(raw);
  } catch { throw cacheError(); }
}

// A migrated or reserved legacy ledger belongs to its owning account. Never
// display it to a signed-out visitor or permit anonymous writes to its keys.
export function legacyLedgerClaimed(storage = globalThis.localStorage) {
  return storage?.getItem(LEGACY_MIGRATION_KEY) != null ||
    storage?.getItem(LEGACY_MIGRATION_KEY + ':owner') != null;
}
export function loadAnonymousUserData(storage = globalThis.localStorage) {
  return legacyLedgerClaimed(storage) ? structuredClone(DEFAULT_USER_DATA) : loadLocalUserData(storage);
}
export function assertAnonymousWritable(storage = globalThis.localStorage) {
  if (legacyLedgerClaimed(storage)) throw new Error('Sign in to edit your private ledger. Local records remain protected.');
}
export function saveAnonymousUserData(data, storage = globalThis.localStorage) {
  assertAnonymousWritable(storage);
  return saveLocalUserData(data, storage);
}

export function loadAccountUserData(userId, storage = globalThis.localStorage) {
  if (!userId) return structuredClone(DEFAULT_USER_DATA);
  try {
    return normalizeUserData(readCachedObject(storage?.getItem(accountStorageKey(userId))));
  } catch { throw cacheError(); }
}

// Migrate the old, unscoped browser ledger to the first account that signs in
// after this update. The migration marker prevents those records being copied
// into any subsequent account on the same browser.
export function migrateLegacyUserDataOnce(userId, storage = globalThis.localStorage) {
  if (!userId || !storage) return structuredClone(DEFAULT_USER_DATA);
  recoverAccountMutation(userId,storage);
  const migratedTo = storage.getItem(LEGACY_MIGRATION_KEY);
  const reservedOwner = storage.getItem(LEGACY_MIGRATION_KEY + ':owner');
  if ([migratedTo, reservedOwner].some(v => v != null && !v.trim())) throw new Error('Invalid legacy migration ownership marker.');
  if (migratedTo !== null && reservedOwner !== null && migratedTo !== reservedOwner) throw new Error('Legacy migration ownership conflict.');
  if ((migratedTo != null && migratedTo !== userId) || (reservedOwner != null && reservedOwner !== userId)) return loadAccountUserData(userId, storage);
  const raw = storage.getItem(accountStorageKey(userId));
  const existing = loadAccountUserData(userId, storage);
  if (migratedTo) return existing;
  const legacy = loadLocalUserData(storage);
  const records = new Map(legacy.purchases.map(p => [p.id,p]));
  for (const p of existing.purchases) records.set(p.id,p);
  if (records.size > 5000) throw new Error('Legacy migration exceeds purchase limit.');
  const next = { ...(raw ? existing : legacy), purchases: [...records.values()] };
  // Reserve ownership before writing, so a failed migration cannot leak to another account.
  const reservationKey = LEGACY_MIGRATION_KEY + ':owner';
  const owner = storage.getItem(reservationKey);
  if (owner != null && owner !== userId) return existing;
  storage.setItem(reservationKey,userId);
  const pending = new Set(loadPendingPurchaseIds(userId,storage));
  const baseline = new Map(existing.purchases.map(p=>[p.id,JSON.stringify(p)]));
  for (const p of next.purchases) if (baseline.get(p.id)!==JSON.stringify(p)) pending.add(p.id);
  const entries = [['',JSON.stringify(next)],
    [':pending-purchases',JSON.stringify([...pending])],
    [':deleted-purchases',JSON.stringify(loadDeletedPurchaseIds(userId,storage))],
    [':pending-profile',hasPendingProfile(userId,storage)||(!raw && (legacy.profile.name || legacy.profile.dob))?'1':'0'],
    [':pending-targets',hasPendingTargets(userId,storage)||(!raw && (legacy.targets.gold!==2 || legacy.targets.silver!==200))?'1':'0']];
  storage.setItem(accountStorageKey(userId)+':mutation-journal',JSON.stringify({userId,entries,legacyMigration:true}));
  recoverAccountMutation(userId,storage);
  return next;
}

export function normalizeUserData(value = {}) {
  value = value && typeof value === 'object' ? value : {};
  const targets = value.targets || {};
  return {
    profile: {
      name: typeof value.profile?.name === 'string' ? value.profile.name.trim().slice(0, 100) : '',
      dob: validProfileDate(value.profile?.dob) ? value.profile.dob : ''
    },
    targets: {
      gold: validTarget(targets.gold, 2),
      silver: validTarget(targets.silver, 200)
    },
    purchases: Array.isArray(value.purchases) ? value.purchases.filter(isPurchase).slice(0, 5000) : []
  };
}

function validProfileDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value &&
    value >= '0001-01-01';
}

function validTarget(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100000 ? value : fallback;
}

function isPurchase(p) {
  return p && typeof p.id === 'string' && ['gold', 'silver'].includes(p.metal) &&
    /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') &&
    Number.isFinite(Number(p.weightGrams)) && Number(p.weightGrams) > 0 &&
    Number.isFinite(Number(p.totalPaid)) && Number(p.totalPaid) >= 0;
}

export function mergeUserData(remote, local, { pendingTargets = false, pendingProfile = undefined, deletedPurchaseIds = [], pendingPurchaseIds = null } = {}) {
  const merged = new Map();
  const pending = pendingPurchaseIds === null ? null : new Set(pendingPurchaseIds);
  for (const item of remote?.purchases || []) {
    if (isPurchase(item)) merged.set(item.id, item);
  }
  for (const item of local?.purchases || []) {
    if (isPurchase(item) && (pending === null || pending.has(item.id))) merged.set(item.id, item);
  }
  for (const id of deletedPurchaseIds) merged.delete(id);
  if (merged.size > 5000) throw new Error('Combined purchases exceed the 5000 record limit. No cloud changes were saved.');
  const localHasProfile = Boolean(local?.profile?.name || local?.profile?.dob);
  return normalizeUserData({
    profile: (pendingProfile ?? localHasProfile) ? local?.profile : remote?.profile,
    targets: pendingTargets ? local?.targets : remote?.targets,
    purchases: [...merged.values()].sort((a, b) => b.date.localeCompare(a.date))
  });
}

function assertPurchaseLimit(data) {
  if (Array.isArray(data?.purchases) && data.purchases.length > 5000) throw new Error('Purchase limit exceeded (5000 records). No changes were saved.');
}

export function saveLocalUserData(data, storage = globalThis.localStorage) {
  assertPurchaseLimit(data);
  const normalized = normalizeUserData(data);
  storage?.setItem(STORAGE_KEY, JSON.stringify(normalized));
  storage?.setItem(PURCHASES_KEY, JSON.stringify(normalized.purchases));
  return normalized;
}

export function saveAccountUserData(userId, data, storage = globalThis.localStorage) {
  assertPurchaseLimit(data);
  if (!userId || !storage) return normalizeUserData(data);
  const normalized = normalizeUserData(data);
  storage.setItem(accountStorageKey(userId), JSON.stringify(normalized));
  return normalized;
}

function accountStorageKey(userId) {
  return ACCOUNT_STORAGE_PREFIX + encodeURIComponent(String(userId));
}

function privateApiOrigin(value) {
  const url = new URL(value);
  if (!(url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) || url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new Error('Invalid data API origin.');
  return url.origin;
}
// Cloud documents are authoritative: never silently repair or truncate a response.
export function validateCloudDocument(body, expectedUserId, { saved = false } = {}) {
  const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const invalid = () => { throw new Error('Invalid cloud data response. Local changes remain pending.'); };
  if (!object(body) || typeof body.userId !== 'string' || !body.userId.trim() ||
      (expectedUserId !== undefined && body.userId !== expectedUserId) ||
      typeof body.revision !== 'string' || !body.revision.trim() || (saved && body.revision === 'new') ||
      !object(body.profile) || !object(body.targets) || !Array.isArray(body.purchases)) invalid();
  if (typeof body.profile.name !== 'string' || body.profile.name.length > 100 ||
      !(body.profile.dob === null || body.profile.dob === '' || validProfileDate(body.profile.dob))) invalid();
  for (const metal of ['gold','silver']) if (validTarget(body.targets[metal], null) === null) invalid();
  assertPurchaseLimit(body);
  const ids = new Set();
  for (const p of body.purchases) {
    if (!object(p) || !isPurchase(p) || !p.id.trim() || p.id.trim() !== p.id || p.id.length > 100 ||
        ids.has(p.id) || !validProfileDate(p.date) || typeof p.weightGrams !== 'number' ||
        p.weightGrams < .001 || p.weightGrams > 100000 ||
        Math.abs(p.weightGrams*1000-Math.round(p.weightGrams*1000)) > .000001 ||
        typeof p.totalPaid !== 'number' || p.totalPaid > 1000000000) invalid();
    ids.add(p.id);
  }
  return { ...normalizeUserData(body), revision: body.revision };
}

export async function fetchUserData(apiUrl, accessToken, fetchImpl = fetch, expectedUserId) {
  if (!apiUrl || !accessToken) throw new Error('Sign in and configure the BullionIQ data API to sync.');
  const response = await fetchImpl(privateApiOrigin(apiUrl) + '/api/me/data', {
    redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + accessToken }
  });
  if (!response.ok) throw new Error(response.status === 401 ? 'Your session expired. Please sign in again.' : 'Could not load your cloud data.');
  const body = await response.json();
  return validateCloudDocument(body, expectedUserId);
}

export async function saveUserData(apiUrl, accessToken, data, fetchImpl = fetch, expectedUserId) {
  if (!apiUrl || !accessToken) throw new Error('Sign in and configure the BullionIQ data API to sync.');
  assertPurchaseLimit(data);
  const response = await fetchImpl(privateApiOrigin(apiUrl) + '/api/me/data', {
    method: 'PUT', redirect: 'error', cache: 'no-store',
    headers: { Authorization: 'Bearer ' + accessToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...normalizeUserData(data), revision: data.revision })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body?.message || 'Could not save your cloud data.');
    error.status = response.status;
    throw error;
  }
  return validateCloudDocument(body, expectedUserId, { saved: true });
}

function readPendingFlag(userId,suffix,storage) {
  if (!userId) return false;
  const value=storage?.getItem(accountStorageKey(userId)+suffix);
  if (value==null || value==='0') return false;
  if (value==='1') return true;
  throw new Error('Invalid pending settings metadata. Original records were preserved.');
}
export function hasPendingProfile(userId, storage = globalThis.localStorage) {
  return readPendingFlag(userId,':pending-profile',storage);
}
export function setPendingProfile(userId, pending, storage = globalThis.localStorage) {
  if (!userId || !storage) return;
  storage.setItem(accountStorageKey(userId) + ':pending-profile', pending ? '1' : '0');
}

export function hasPendingTargets(userId, storage = globalThis.localStorage) {
  return readPendingFlag(userId,':pending-targets',storage);
}
export function setPendingTargets(userId, pending, storage = globalThis.localStorage) {
  if (!userId || !storage) return;
  storage.setItem(accountStorageKey(userId) + ':pending-targets', pending ? '1' : '0');
}

export function loadDeletedPurchaseIds(userId, storage = globalThis.localStorage) {
  if (!userId) return [];
  const ids = JSON.parse(storage?.getItem(accountStorageKey(userId) + ':deleted-purchases') ?? '[]');
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw new Error('Invalid pending purchase deletions.');
  return ids;
}
export function recordPurchaseDeletions(userId, previous, next, storage = globalThis.localStorage) {
  if (!userId || !storage) return;
  const remaining = new Set(next.map(p => p.id));
  const ids = new Set(loadDeletedPurchaseIds(userId, storage));
  for (const p of previous) if (!remaining.has(p.id)) ids.add(p.id);
  storage.setItem(accountStorageKey(userId) + ':deleted-purchases', JSON.stringify([...ids]));
}
export function acknowledgePurchaseDeletions(userId, acknowledged, storage = globalThis.localStorage) {
  if (!userId || !storage) return;
  const ids = loadDeletedPurchaseIds(userId, storage).filter(id => !acknowledged.includes(id));
  storage.setItem(accountStorageKey(userId) + ':deleted-purchases', JSON.stringify(ids));
}

export function createAccountSyncQueue({ locks = null, requireCrossTab = false } = {}) {
  const tails = new Map();
  return function enqueue(userId, operation) {
    const previous = tails.get(userId) || Promise.resolve();
    const result = previous.catch(() => {}).then(() => {
      // One origin-wide lock also protects shared legacy ownership across accounts.
      if (locks && typeof locks.request === 'function')
        return locks.request('bullioniq:private-ledger:v1', { mode:'exclusive' }, operation);
      if (requireCrossTab) throw new Error('Safe ledger coordination is unavailable in this browser. Use a supported secure browser.');
      return operation();
    });
    const tail = result.catch(() => {});
    tails.set(userId, tail);
    tail.then(() => { if (tails.get(userId) === tail) tails.delete(userId); });
    return result;
  };
}

export function applyPurchaseChanges(baselinePurchases, incomingPurchases, currentPurchases) {
      const baseline = new Map(baselinePurchases.map(p => [p.id, p]));
      const incoming = new Map(incomingPurchases.map(p => [p.id, p]));
      const latest = new Map(currentPurchases.map(p => [p.id, p]));
      for (const id of baseline.keys()) if (!incoming.has(id)) latest.delete(id);
      for (const [id, purchase] of incoming) if (JSON.stringify(baseline.get(id)) !== JSON.stringify(purchase)) latest.set(id, purchase);
      return [...latest.values()].sort((a,b) => b.date.localeCompare(a.date));
}

export function loadPendingPurchaseIds(userId, storage = globalThis.localStorage) {
  const raw = storage?.getItem(accountStorageKey(userId) + ':pending-purchases');
  if (raw === null || raw === undefined) return loadAccountUserData(userId, storage).purchases.map(p => p.id);
  const ids = JSON.parse(raw);
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw new Error('Invalid pending purchase changes.');
  return ids;
}
export function recordPendingPurchases(userId, previous, next, storage = globalThis.localStorage) {
  const baseline = new Map(previous.map(p => [p.id, JSON.stringify(p)]));
  const pending = new Set(loadPendingPurchaseIds(userId, storage));
  for (const p of next) if (baseline.get(p.id) !== JSON.stringify(p)) pending.add(p.id);
  storage.setItem(accountStorageKey(userId) + ':pending-purchases', JSON.stringify([...pending]));
}
export function acknowledgePendingPurchases(userId, ids, storage = globalThis.localStorage) {
  storage.setItem(accountStorageKey(userId) + ':pending-purchases', JSON.stringify(loadPendingPurchaseIds(userId, storage).filter(id => !ids.includes(id))));
}

// A clean sign-in must not rotate the server's previous-version backup.
export async function syncAccountOnSignIn(apiUrl, token, local, options, fetchImpl = fetch) {
  if (options.pendingProfile === false && options.pendingTargets === false &&
      Array.isArray(options.pendingPurchaseIds) && options.pendingPurchaseIds.length === 0 &&
      Array.isArray(options.deletedPurchaseIds) && options.deletedPurchaseIds.length === 0)
    return fetchUserData(apiUrl, token, fetchImpl, options.userId);
  return reconcileAndSave(apiUrl, token, local, options, fetchImpl);
}

export async function reconcileAndSave(apiUrl, token, local, options, fetchImpl = fetch) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await fetchUserData(apiUrl, token, fetchImpl, options.userId);
    const merged = mergeUserData(remote, local, options);
    try {
      return await saveUserData(apiUrl, token, { ...merged, revision: remote.revision }, fetchImpl, options.userId);
    } catch (error) {
      if (error.status !== 409 || attempt === 2) throw error;
    }
  }
}

export function applyPurchaseOperation(purchases, operation) {
  const { upsert, deleteId } = operation;
  if (upsert && !deleteId) return [upsert, ...purchases.filter(p => p.id !== upsert.id)].sort((a,b)=>b.date.localeCompare(a.date));
  if (deleteId && !upsert) return purchases.filter(p => p.id !== deleteId);
  throw new Error('Invalid purchase operation.');
}

const mutationSuffixes=['',':pending-purchases',':deleted-purchases',':pending-profile',':pending-targets'];
export function recoverAccountMutation(userId,storage=globalThis.localStorage) {
  const key=accountStorageKey(userId),journalKey=key+':mutation-journal';
  const raw=storage.getItem(journalKey);
  if(raw==null)return;
  const journal=JSON.parse(raw);
  if(journal?.userId!==userId||!Array.isArray(journal.entries)||journal.entries.length!==5||
    !mutationSuffixes.every((suffix,i)=>journal.entries[i]?.[0]===suffix&&typeof journal.entries[i][1]==='string'))
    throw new Error('Invalid local mutation journal. Export private records before recovery.');
  const entries=journal.entries;
  readCachedObject(entries[0][1]);
  for(const [,value] of entries.slice(1,3)){
    const ids=JSON.parse(value);
    if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'))throw new Error('Invalid mutation journal IDs.');
  }
  if(entries.slice(3).some(([,v])=>!['0','1'].includes(v)))throw new Error('Invalid mutation journal flags.');
  if (journal.legacyMigration !== undefined && journal.legacyMigration !== true) throw new Error('Invalid migration journal.');
  if (journal.legacyMigration) {
    const owner=storage.getItem(LEGACY_MIGRATION_KEY+':owner');
    const completed=storage.getItem(LEGACY_MIGRATION_KEY);
    if(owner!==userId || (completed!==null && completed!==userId)) throw new Error('Legacy migration ownership conflict.');
  }
  for(const [suffix,value] of entries)storage.setItem(key+suffix,value);
  if(journal.legacyMigration)storage.setItem(LEGACY_MIGRATION_KEY,userId);
  storage.removeItem(journalKey);
}
export function hasUncertainRestore(userId,storage=globalThis.localStorage){
  return storage.getItem(accountStorageKey(userId)+':restore-uncertain')!=null;
}
export function markUncertainRestore(userId,storage=globalThis.localStorage){
  storage.setItem(accountStorageKey(userId)+':restore-uncertain','1');
}
export function clearUncertainRestore(userId,storage=globalThis.localStorage){
  storage.removeItem(accountStorageKey(userId)+':restore-uncertain');
}
export function commitAccountMutation(userId,current,patch,storage=globalThis.localStorage){
  if(hasUncertainRestore(userId,storage))throw new Error('Restore outcome is uncertain. Sign out and sign in before editing.');
  if(storage.getItem(accountStorageKey(userId)+':mutation-journal')!=null)throw new Error('Local update interrupted. Sign out and sign in to recover before editing.');
  const next={...current,...patch};
  assertPurchaseLimit(next);
  const normalized=normalizeUserData(next);
  const pending=new Set(loadPendingPurchaseIds(userId,storage));
  const deleted=new Set(loadDeletedPurchaseIds(userId,storage));
  if(patch.purchases){
    const before=new Map(current.purchases.map(p=>[p.id,JSON.stringify(p)]));
    const remaining=new Set(normalized.purchases.map(p=>p.id));
    for(const p of current.purchases)if(!remaining.has(p.id)){deleted.add(p.id);pending.delete(p.id);}
    for(const p of normalized.purchases)if(before.get(p.id)!==JSON.stringify(p)){pending.add(p.id);deleted.delete(p.id);}
  }
  const entries=[['',JSON.stringify(normalized)],[':pending-purchases',JSON.stringify([...pending])],[':deleted-purchases',JSON.stringify([...deleted])],[':pending-profile',patch.profile||hasPendingProfile(userId,storage)?'1':'0'],[':pending-targets',patch.targets||hasPendingTargets(userId,storage)?'1':'0']];
  storage.setItem(accountStorageKey(userId)+':mutation-journal',JSON.stringify({userId,entries}));
  recoverAccountMutation(userId,storage);
  return normalized;
}

// Commit the authoritative ledger and acknowledgement metadata as one replayable local transaction.
export function commitSyncAcknowledgement(userId, data, acknowledged, storage=globalThis.localStorage) {
  if (!userId || !storage) throw new Error('Account storage is required.');
  const key=accountStorageKey(userId), journalKey=key+':mutation-journal';
  if(storage.getItem(journalKey)!=null) throw new Error('Local update interrupted. Sign out and sign in to recover before editing.');
  assertPurchaseLimit(data);
  const normalized=normalizeUserData(data);
  const pending=new Set(acknowledged.pendingPurchaseIds), deleted=new Set(acknowledged.deletedPurchaseIds);
  const entries=[['',JSON.stringify(normalized)],
    [':pending-purchases',JSON.stringify(loadPendingPurchaseIds(userId,storage).filter(id=>!pending.has(id)))],
    [':deleted-purchases',JSON.stringify(loadDeletedPurchaseIds(userId,storage).filter(id=>!deleted.has(id)))],
    [':pending-profile',acknowledged.profile?'0':hasPendingProfile(userId,storage)?'1':'0'],
    [':pending-targets',acknowledged.targets?'0':hasPendingTargets(userId,storage)?'1':'0']];
  storage.setItem(journalKey,JSON.stringify({userId,entries}));
  recoverAccountMutation(userId,storage);
  return normalized;
}
