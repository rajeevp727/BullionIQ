import { constants } from 'node:fs';
import { open, lstat, readdir, readFile, rename, unlink } from 'node:fs/promises';
import { isAbsolute, resolve, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { evaluateAlerts, pendingAlertDisposition } from './alerts.js';
import { isDeliveryMailbox } from './trisend-email.js';

export const MARKER = '.unified-format';
export const FORMAT = 'bullioniq-unified-v1\n';
export const MAX_BYTES = 32 * 1024 * 1024;
const REPO = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const FIELDS = ['version','accountId','ledger','ledgerBackup','preferences','preferencesBackup','events','claims','recoveryHold'];
const STATUSES = ['pending','simulated','cancelled','expired','delivery-uncertain','provider-accepted'];
const digest = content => createHash('sha256').update(content).digest('hex').toUpperCase();
const validId = id => typeof id === 'string' && id.trim().length > 0 && id.isWellFormed();
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const under = (path, root) => {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel));
};
export const filename = id => {
  if (!validId(id)) throw new Error('Verified account ID required');
  return digest(id) + '.json';
};
export const emptyAccount = id => ({
  version:1, accountId:id, ledger:null, ledgerBackup:null, preferences:null,
  preferencesBackup:null, events:[], claims:[], recoveryHold:false
});
export function accountBackup(doc) {
  const content = JSON.stringify(doc);
  return {content, sha256:digest(content)};
}

function validateDocument(doc, id) {
  if (doc === null) return;
  if (!plain(doc) || doc.id !== id || doc.userId !== id || !validId(doc.revision) || doc.revision === 'new')
    throw new Error('Invalid private account document');
}
function validateBackup(backup, id, active) {
  if (backup === null) return;
  if (!active || !plain(backup) || Object.keys(backup).length !== 2 ||
      typeof backup.content !== 'string' || digest(backup.content) !== backup.sha256)
    throw new Error('Invalid private account backup');
  const doc = JSON.parse(backup.content);
  if (doc === null) throw new Error('Invalid private account backup');
  validateDocument(doc,id);
}
export function validateAccount(data, id) {
  if (!validId(id) || !plain(data) || Object.keys(data).length !== FIELDS.length ||
      FIELDS.some(f => !Object.hasOwn(data,f)) || data.version !== 1 || data.accountId !== id ||
      typeof data.recoveryHold !== 'boolean' || !Array.isArray(data.events) || !Array.isArray(data.claims))
    throw new Error('Invalid unified account envelope');
  validateDocument(data.ledger,id); validateDocument(data.preferences,id);
  validateBackup(data.ledgerBackup,id,data.ledger); validateBackup(data.preferencesBackup,id,data.preferences);
  const claims = new Set();
  for (const c of data.claims) {
    if (!plain(c) || !validId(c.eventId) || claims.has(c.eventId)) throw new Error('Invalid delivery claim');
    claims.add(c.eventId);
  }
  const ids = new Set();
  for (const e of data.events) {
    if (!plain(e) || !validId(e.id) || ids.has(e.id) || !STATUSES.includes(e.deliveryStatus) ||
        (['delivery-uncertain','provider-accepted'].includes(e.deliveryStatus) && !claims.has(e.id)))
      throw new Error('Invalid account alert history');
    ids.add(e.id);
  }
  if (data.preferences !== null) {
    const p = data.preferences.preferences;
    if (typeof p?.monthlyReminder !== 'boolean' ||
        (p.emailDelivery !== undefined && typeof p.emailDelivery !== 'boolean') ||
        !['gold','silver'].every(m => typeof p[m]?.enabled === 'boolean' && Number.isFinite(p[m].dipPct) &&
          p[m].dipPct > 0 && p[m].dipPct <= 100)) throw new Error('Invalid private alert preferences');
  }
  return data;
}

async function privateFile(path) {
  const s = await lstat(path);
  if (!s.isFile() || s.isSymbolicLink() || s.nlink !== 1 || s.uid !== process.getuid() ||
      (s.mode & 0o077) || s.size > MAX_BYTES) throw new Error('Invalid private storage entry');
  return s;
}
async function readPrivate(path) {
  await privateFile(path);
  const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const s = await fd.stat();
    if (!s.isFile() || s.nlink !== 1 || s.uid !== process.getuid() || (s.mode & 0o077) || s.size > MAX_BYTES)
      throw new Error('Invalid private storage entry');
    const bytes = Buffer.alloc(s.size);
    let offset = 0;
    while (offset < bytes.length) {
      const {bytesRead} = await fd.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) throw new Error('Account storage changed during read');
      offset += bytesRead;
    }
    if ((await fd.read(Buffer.alloc(1),0,1,offset)).bytesRead)
      throw new Error('Account storage changed during read');
    return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  } finally { await fd.close(); }
}
export async function syncDirectory(path) {
  const fd = await open(path, 'r');
  try { await fd.sync(); } finally { await fd.close(); }
}
export async function verifyRoot(root) {
  if (process.platform !== 'linux' || !isAbsolute(root) || resolve(root) !== root ||
      under(root, REPO) || under(REPO, root)) throw new Error('Unified JSON requires a private Linux storage root outside the repository');
  for (let p = root;; p = dirname(p)) {
    const s = await lstat(p);
    if (!s.isDirectory() || s.isSymbolicLink() || (p === root && (s.uid !== process.getuid() || s.mode & 0o077)))
      throw new Error('Invalid private storage directory');
    if (p === dirname(p)) break;
  }
  if (await readPrivate(join(root,MARKER)) !== FORMAT) throw new Error('Unified storage format not initialized');
  const names = await readdir(root);
  if (names.some(n=>['alert-preferences','alert-history','alert-claims'].includes(n)||/\.json\.backup$/.test(n)))
    throw new Error('Legacy storage layout requires offline migration');
}
export class UnifiedAccountStore {
  constructor(root) { this.root = root; }
  async #read(id) {
    await verifyRoot(this.root);
    try {
      const raw = await readPrivate(join(this.root,filename(id)));
      return {data:validateAccount(JSON.parse(raw),id),raw};
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await verifyRoot(this.root);
      const data = emptyAccount(id);
      return {data,raw:JSON.stringify(data)};
    }
  }
  async read(id) { return (await this.#read(id)).data; }
  async preferenceIds() {
    await verifyRoot(this.root);
    const accounts = [];
    for (const entry of await readdir(this.root)) {
      if (!/^[A-F0-9]{64}\.json$/.test(entry)) continue;
      const doc = JSON.parse(await readPrivate(join(this.root,entry)));
      if (filename(doc.accountId) !== entry) throw new Error('Private account filename mismatch');
      validateAccount(doc,doc.accountId);
      if (doc.preferences) accounts.push(doc.accountId);
    }
    return accounts;
  }
  async #lock(path) {
    const end = performance.now() + 5000;
    for (;;) {
      await verifyRoot(this.root);
      try { return await open(path, 'wx', 0o600); }
      catch (error) {
        if (error.code !== 'EEXIST' || performance.now() >= end) throw error;
        await delay(30);
      }
    }
  }
  // Node must never reserialize .NET financial values through binary floating point.
  // Keep original numeric tokens of every untouched section (Node 22+ rawJSON).
  async #write(id, data, raw, changed) {
    validateAccount(data,id);
    if (typeof JSON.rawJSON !== 'function') throw new Error('Node raw JSON support required');
    const preserved = JSON.parse(raw, (_key,value,context) =>
      typeof value === 'number' ? JSON.rawJSON(context.source) : value);
    for (const field of changed) {
      // Existing event values may have arrived from an authenticated legacy archive.
      // Runtime transitions only change deliveryStatus; retain their raw numeric tokens.
      if (field === 'events') {
        const prior = new Map(preserved.events.map(e=>[e.id,e]));
        preserved.events = data.events.map(e=>prior.has(e.id)
          ? {...prior.get(e.id),deliveryStatus:e.deliveryStatus} : e);
      } else {
        const prior = new Map(preserved.claims.map(c=>[c.eventId,c]));
        preserved.claims = data.claims.map(c=>prior.get(c.eventId)??c);
      }
    }
    const content = JSON.stringify(preserved);
    if (Buffer.byteLength(content) > MAX_BYTES) throw new Error('Account storage size limit exceeded');
    const path = join(this.root,filename(id)), temp = path + '.' + randomUUID() + '.tmp';
    let fd;
    try {
      fd = await open(temp,'wx',0o600);
      await fd.writeFile(content);
      await fd.sync();
      await fd.close(); fd = null;
      await verifyRoot(this.root);
      try { await privateFile(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      await rename(temp,path);
      await syncDirectory(this.root);
    } finally {
      if (fd) await fd.close();
      try { await unlink(temp); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  // Only the worker-owned event and claim sections can be changed through this method.
  async mutate(id, operation) {
    const lockPath = join(this.root,filename(id)+'.lock');
    const lock = await this.#lock(lockPath);
    try {
      const {data,raw} = await this.#read(id);
      const beforeEvents = JSON.stringify(data.events), beforeClaims = JSON.stringify(data.claims);
      const result = await operation(data);
      const changed = [];
      if (beforeEvents !== JSON.stringify(data.events)) changed.push('events');
      if (beforeClaims !== JSON.stringify(data.claims)) changed.push('claims');
      if (changed.length) await this.#write(id,data,raw,changed);
      return result;
    } finally {
      await lock.close();
      await unlink(lockPath);
    }
  }
}

export class UnifiedAlertHistory {
  constructor(store) { this.store = store; }
  async process(id, input, simulate = false, delivery = null) {
    const initial = await this.store.mutate(id, data => {
      if (delivery && data.recoveryHold) throw new Error('Account requires recovery reconciliation');
      const p = data.preferences?.preferences;
      if (!p) return {created:0,simulated:0,pending:[]};
      const added = evaluateAlerts({...input,preferences:p,history:data.events});
      data.events.push(...added);
      let simulated = 0;
      for (const event of data.events) {
        if (event.deliveryStatus !== 'pending') continue;
        const disposition = pendingAlertDisposition(event,p,input.today);
        const status = disposition !== 'pending' ? disposition : simulate ? 'simulated' : 'pending';
        event.deliveryStatus = status;
        if (status === 'simulated') simulated++;
      }
      return {created:added.length,simulated,pending:data.events.filter(e=>e.deliveryStatus==='pending').map(e=>e.id)};
    });
    const result = {created:initial.created,simulated:initial.simulated};
    if (!delivery || simulate) return result;
    let accepted = 0, uncertain = 0;
    for (const eventId of initial.pending) {
      const claim = await this.store.mutate(id, data => {
        if (data.recoveryHold) throw new Error('Account requires recovery reconciliation');
        const event = data.events.find(e=>e.id===eventId);
        if (event?.deliveryStatus !== 'pending') return null;
        const current = data.preferences;
        const disposition = pendingAlertDisposition(event,current?.preferences,input.today);
        if (disposition !== 'pending') { event.deliveryStatus = disposition; return null; }
        const recipient = current.verifiedDeliveryEmail;
        if (current.preferences.emailDelivery !== true || !isDeliveryMailbox(recipient)) return null;
        event.deliveryStatus = 'delivery-uncertain';
        if (data.claims.some(c=>c.eventId===eventId)) return {existing:true};
        data.claims.push({eventId,claimedAt:new Date().toISOString()});
        return {recipient,event:structuredClone(event)};
      });
      if (!claim) continue;
      if (claim.existing) { uncertain++; continue; }
      // Claim and uncertain status were committed atomically and fsynced before I/O.
      const latest = await this.store.read(id);
      const current = latest.preferences;
      if (latest.recoveryHold || pendingAlertDisposition(claim.event,current?.preferences,input.today) !== 'pending' ||
          current?.preferences.emailDelivery !== true || current.verifiedDeliveryEmail !== claim.recipient) { uncertain++; continue; }
      try { await delivery.send({accountId:id,recipient:claim.recipient,event:claim.event}); }
      catch { uncertain++; continue; }
      await this.store.mutate(id,data=>{
        const event = data.events.find(e=>e.id===eventId);
        if (event?.deliveryStatus !== 'delivery-uncertain' || !data.claims.some(c=>c.eventId===eventId))
          throw new Error('Delivery claim state changed');
        event.deliveryStatus = 'provider-accepted';
      });
      accepted++;
    }
    return {...result,accepted,uncertain};
  }
}
