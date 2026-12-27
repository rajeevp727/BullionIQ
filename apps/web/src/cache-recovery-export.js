import { sealBackup } from './account-crypto.js';
import { saveInAndroid } from './native-export.js';
// Recovery exports deliberately preserve raw bytes, including malformed JSON.
const LEGACY_KEY = 'bullioniq:user-data:v1';
const PURCHASES_KEY = 'bullioniq:purchases:v1';
const MIGRATION_KEY = LEGACY_KEY + ':legacy-migrated-to';
const PENDING_SUFFIXES = [':pending-profile', ':pending-targets', ':pending-purchases', ':deleted-purchases'];

export function buildCacheRecoveryExport(userId, storage = globalThis.localStorage) {
  if (!storage) throw new Error('Browser storage is unavailable.');
  const entries = [];
  const read = (key, label) => {
    const raw = storage.getItem(key);
    if (raw !== null && raw !== undefined) entries.push({ label, raw });
  };
  const migrated = storage.getItem(MIGRATION_KEY);
  const owner = storage.getItem(MIGRATION_KEY + ':owner');
  const id = userId == null ? null : String(userId);
  if (id !== null && !id.trim()) throw new Error('Invalid account scope.');
  if (id !== null) {
    const key = LEGACY_KEY + ':account:' + encodeURIComponent(id);
    read(key, 'account-ledger');
    for (const suffix of PENDING_SUFFIXES) read(key + suffix, suffix.slice(1));
    read(key + ':repair-original', 'repair-original');
    read(key + ':mutation-journal', 'mutation-journal');
    read(key + ':restore-uncertain', 'restore-uncertain');
  }
  // Unscoped legacy records must not be exported by another account after
  // migration or a reserved migration, including after sign-out.
  if (id === null ? migrated == null && owner == null : (migrated === id || owner === id) && (migrated == null || migrated === id) && (owner == null || owner === id)) {
    read(LEGACY_KEY, 'legacy-ledger');
    read(PURCHASES_KEY, 'legacy-purchases');
  }
  if (!entries.length) throw new Error('No recoverable cache records exist in this scope.');
  return { format: 'bullioniq-cache-recovery-v1', scope: id === null ? 'unclaimed-local' : 'account', entries };
}

export async function downloadCacheRecovery(userId, storage = globalThis.localStorage, doc = globalThis.document, url = globalThis.URL, guard=()=>true) {
  const data = buildCacheRecoveryExport(userId, storage);
  const {raw:json,recoveryKey}=await sealBackup(JSON.stringify(data),userId==null?null:String(userId));
  if(!guard())throw new Error('Account changed. Export cancelled.');
  if (saveInAndroid('bullioniq-private-cache-recovery.json', json)) return recoveryKey;
  const blob = new Blob([json], { type: 'application/json' });
  const href = url.createObjectURL(blob);
  const anchor = doc.createElement('a');
  try {
    anchor.href = href;
    anchor.download = 'bullioniq-private-cache-recovery.json';
    doc.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Give the browser time to initiate the download before revoking the URL.
    setTimeout(() => url.revokeObjectURL(href), 1000);
  }
  return recoveryKey;
}
