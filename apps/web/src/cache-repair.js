import { loadAccountUserData, normalizeUserData } from './cloud-data.js';
const base = 'bullioniq:user-data:v1';
const migration = base + ':legacy-migrated-to';
const keyFor = id => base + ':account:' + encodeURIComponent(id);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '0001-01-01' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
export function validateRepairLedger(raw, maxLength=1048576) {
  if (typeof raw !== 'string' || raw.length > maxLength) throw new Error('Repair JSON exceeds the supported size.');
  let v;
  try { v = JSON.parse(raw); } catch { throw new Error('Correct the JSON syntax first.'); }
  if (!object(v) || !object(v.profile) || !object(v.targets) || !Array.isArray(v.purchases)) throw new Error('Supply a complete ledger with profile, targets and purchases.');
  if (typeof v.profile.name !== 'string' || v.profile.name.length > 100 || (v.profile.dob !== '' && !validDate(v.profile.dob))) throw new Error('Invalid profile.');
  for (const metal of ['gold','silver']) {
    const t = v.targets[metal];
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > 100000) throw new Error('Invalid targets.');
  }
  if (v.purchases.length > 5000) throw new Error('Maximum 5000 purchases.');
  const ids = new Set();
  for (const p of v.purchases) {
    if (!object(p) || typeof p.id !== 'string' || !p.id.trim() || p.id !== p.id.trim() || p.id.length > 100 || ids.has(p.id)) throw new Error('Purchase IDs must be unique and valid.');
    ids.add(p.id);
    if (!['gold','silver'].includes(p.metal) || !validDate(p.date) || typeof p.weightGrams !== 'number' || !Number.isFinite(p.weightGrams) || p.weightGrams < .001 || p.weightGrams > 100000 || Math.abs(p.weightGrams*1000-Math.round(p.weightGrams*1000)) > .000001 || typeof p.totalPaid !== 'number' || !Number.isFinite(p.totalPaid) || p.totalPaid < 0 || p.totalPaid > 1000000000) throw new Error('Invalid purchase date, metal, weight or amount.');
  }
  return normalizeUserData(v);
}
export function openAccountRepair(userId, storage = globalThis.localStorage) {
  if (typeof userId !== 'string' || !userId.trim() || !storage) throw new Error('Sign in to the affected account.');
  const migrated = storage.getItem(migration);
  const reserved = storage.getItem(migration+':owner');
  if (!migrated || (reserved && reserved !== migrated)) throw new Error('Complete or resolve legacy migration before account repair.');
  const key = keyFor(userId);
  const raw = storage.getItem(key);
  if (raw == null) throw new Error('No account cache to repair.');
  let corrupt = false;
  try { loadAccountUserData(userId, storage); } catch { corrupt = true; }
  if (!corrupt) throw new Error('This cache is readable. Use normal ledger editing instead.');
  // Capture existing synchronization metadata without changing its meaning.
  const suffixes = [':pending-profile', ':pending-targets', ':pending-purchases', ':deleted-purchases'];
  const markers = suffixes.map(s => storage.getItem(key+s));
  if (markers.slice(0,2).some(v=>v!==null && v!=='0' && v!=='1')) throw new Error('Pending settings metadata needs manual recovery.');
  for (const v of markers.slice(2)) {
    if (v===null) continue;
    let ids;
    try { ids=JSON.parse(v); } catch { throw new Error('Pending purchase metadata needs manual recovery.'); }
    if (!Array.isArray(ids) || ids.some(id=>typeof id!=='string')) throw new Error('Pending purchase metadata needs manual recovery.');
  }
  return { userId, raw, markers, migrated, reserved };
}
export function applyAccountRepair(userId, snapshot, corrected, storage = globalThis.localStorage) {
  if (!snapshot || snapshot.userId !== userId) throw new Error('Account changed. Reopen recovery.');
  const fresh = openAccountRepair(userId, storage);
  if (JSON.stringify(fresh)!==JSON.stringify(snapshot)) throw new Error('Cache changed. Reopen recovery.');
  const next = validateRepairLedger(corrected);
  // Existing pending edits must not disappear silently during a repair.
  const pending = snapshot.markers[2]===null ? [] : JSON.parse(snapshot.markers[2]);
  const deleted = snapshot.markers[3]===null ? [] : JSON.parse(snapshot.markers[3]);
  const ids = new Set(next.purchases.map(p=>p.id));
  if (pending.some(id=>!ids.has(id) && !deleted.includes(id))) throw new Error('A pending purchase is missing from the corrected ledger.');
  const key = keyFor(userId);
  const backup = key + ':repair-original';
  if (storage.getItem(backup)!==null) throw new Error('A previous repair backup exists. Export it and resolve it before retrying.');
  storage.setItem(backup, snapshot.raw);
  // If quota or another storage error prevents replacement, original and backup remain.
  storage.setItem(key, JSON.stringify(next));
  return next;
}
