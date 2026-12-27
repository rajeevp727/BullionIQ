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
export function hasPendingTargets(userId, storage = globalThis.localStorage) {
  return readPendingFlag(userId,':pending-targets',storage);
}
export function loadDeletedPurchaseIds(userId, storage = globalThis.localStorage) {
  if (!userId) return [];
  const ids = JSON.parse(storage?.getItem(accountStorageKey(userId) + ':deleted-purchases') ?? '[]');
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string')) throw new Error('Invalid pending purchase deletions.');
  return ids;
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
