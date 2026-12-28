import { archiveMarker } from './legacy-inventory.js';
import { randomKey, parseEncrypted, encryptJson, decryptJson, sealBackup } from './account-crypto.js';
import { saveInAndroid } from './native-export.js';
// The only writable authenticated BullionIQ store. No network or auth tokens.
import { DEFAULT_USER_DATA, applyPurchaseOperation, applyPurchaseChanges, migrateLegacyUserDataOnce, hasUncertainRestore } from './cloud-data.js';
import { validateRepairLedger } from './cache-repair.js';
import { normalizeAlertPreferences } from './alert-client.js';
import { evaluateAlerts } from '../../worker/src/alerts.js';

export const DB_NAME = 'bullioniq-private-accounts-v1';
const STORE = 'accounts', KEYS = 'account-keys';
export const DB_VERSION=2;
const FORMAT = 'bullioniq-account-json-v1';
export const MAX_ACCOUNT_JSON = 16000000;
const clone = value => structuredClone(value);
const stamp = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const defaults = () => ({ monthlyReminder: false, emailDelivery: false, gold: {enabled:false,dipPct:5}, silver: {enabled:false,dipPct:5} });
const checkedId = value => {
  if (typeof value !== 'string' || !value.trim() || value.length > 512) throw new Error('Verified account identity required.');
  return value;
};
const fieldNames=new Set(['id','date','metal','purity','weightGrams','ratePerGram','gstPercent','makingCharges','jeweller','notes','metalValue','gstAmount','totalPaid','landedRatePerGram']);
const ledger = value => {
  const data=validateRepairLedger(JSON.stringify(value),5000000);
  for(const purchase of data.purchases) {
    if(Object.keys(purchase).some(key=>!fieldNames.has(key)))throw new Error('Unknown purchase fields. Export the original before recovery.');
    for(const key of ['purity','jeweller','notes'])if(purchase[key]!==undefined && typeof purchase[key]!=='string')throw new Error('Invalid purchase text field.');
    for(const key of ['ratePerGram','gstPercent','makingCharges','metalValue','gstAmount','landedRatePerGram'])if(purchase[key]!==undefined && (!Number.isFinite(purchase[key])||purchase[key]<0))throw new Error('Invalid purchase amount field.');
  }
  return data;
};
const preferences = value => ({...normalizeAlertPreferences(value), emailDelivery:false});
const record = (data, revision = id()) => ({...ledger(data),revision,updatedAt:stamp()});
const validRevision = value => typeof value === 'string' && value.length > 0 && value.length <= 100;
const validStamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
function checkRecord(value) {
  if (!validRevision(value?.revision) || !validStamp(value?.updatedAt)) throw new Error('Invalid ledger revision.');
  return {...ledger(value),revision:value.revision,updatedAt:value.updatedAt};
}
function checkEvents(events) {
  if (!Array.isArray(events) || events.length > 10000) throw new Error('Invalid local alert history.');
  const seen = new Set();
  return events.map(e => {
    if (!e || typeof e.id !== 'string' || seen.has(e.id) || !/^\d{4}-\d{2}-\d{2}$/.test(e.createdDate) || e.deliveryStatus !== 'local-notification') throw new Error('Invalid local alert event.');
    seen.add(e.id);
    if (e.type === 'monthly-reminder' && e.id === 'monthly:'+e.createdDate.slice(0,7)) return {id:e.id,type:e.type,createdDate:e.createdDate,deliveryStatus:e.deliveryStatus};
    if (e.type==='target-price' && ['gold','silver'].includes(e.metal) && e.id==='target:'+e.metal+':'+e.observationDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(e.observationDate) && e.observationDate<=e.createdDate &&
        Number.isFinite(e.targetPrice) && Number.isFinite(e.priceInrPerGram) &&
        e.priceInrPerGram>0 && e.priceInrPerGram<=e.targetPrice)
      return {id:e.id,type:e.type,metal:e.metal,observationDate:e.observationDate,priceInrPerGram:e.priceInrPerGram,targetPrice:e.targetPrice,createdDate:e.createdDate,deliveryStatus:e.deliveryStatus};
    if (e.type !== 'price-dip' || !['gold','silver'].includes(e.metal) || e.id !== 'dip:'+e.metal+':'+e.observationDate || !/^\d{4}-\d{2}-\d{2}$/.test(e.observationDate) || !Number.isFinite(e.priceInrPerGram) || e.priceInrPerGram<=0 || !Number.isFinite(e.dipPct) || e.dipPct<=0 || e.dipPct>100) throw new Error('Invalid local alert event.');
    return {id:e.id,type:e.type,metal:e.metal,observationDate:e.observationDate,priceInrPerGram:e.priceInrPerGram,dipPct:e.dipPct,createdDate:e.createdDate,deliveryStatus:e.deliveryStatus};
  });
}
export function decodeAccount(raw, accountId) {
  checkedId(accountId);
  if (typeof raw !== 'string' || raw.length > MAX_ACCOUNT_JSON) throw new Error('Invalid account JSON size.');
  const doc = JSON.parse(raw);
  if (doc?.format !== FORMAT || doc.accountId !== accountId || !validRevision(doc.revision) || !validRevision(doc.alerts?.revision)) throw new Error('Invalid account JSON or ownership.');
  return {format:FORMAT,accountId,revision:doc.revision,ledger:checkRecord(doc.ledger),
    backup:doc.backup === null ? null : checkRecord(doc.backup),
    alerts:{revision:doc.alerts.revision,preferences:preferences(doc.alerts.preferences),history:checkEvents(doc.alerts.history)}};
}
export function initialAccount(accountId, source=DEFAULT_USER_DATA) {
  return {format:FORMAT,accountId:checkedId(accountId),revision:id(),ledger:record(source),backup:null,
    alerts:{revision:id(),preferences:defaults(),history:[]}};
}
export function changeLedger(doc, patch, baseline) {
  const current = doc.ledger;
  const next = {...current};
  for (const key of ['profile','targets']) if (Object.hasOwn(patch,key)) next[key]=patch[key];
  if (patch.purchaseOperation) {
    const {upsert,deleteId}=patch.purchaseOperation;
    // Editing/deleting a stale invoice must not resurrect or overwrite a concurrent edit.
    const key = upsert?.id ?? deleteId;
    const old = baseline?.purchases.find(p=>p.id===key);
    const now = current.purchases.find(p=>p.id===key);
    // The previous PUT may have committed even if the response was lost.
    if (!old && upsert && now && JSON.stringify(now)===JSON.stringify(upsert)) return doc;
    if (JSON.stringify(old)!==JSON.stringify(now)) throw new Error('Purchase changed in another tab. Reopen purchases and retry.');
    next.purchases=applyPurchaseOperation(current.purchases,patch.purchaseOperation);
  } else if (patch.purchases) {
    next.purchases=applyPurchaseChanges(baseline.purchases,patch.purchases,current.purchases);
  }
  for (const key of ['profile','targets']) if (Object.hasOwn(patch,key) && JSON.stringify(baseline?.[key])!==JSON.stringify(current[key])) throw new Error('Settings changed in another tab. Reopen settings and retry.');
  const updated={...doc,revision:id(),backup:current,ledger:record(next)};
  // Exercise recovery in memory before committing. Never write the rehearsal.
  const restored=restoreLedger(updated,{current:updated.ledger,backup:current});
  if (JSON.stringify(ledger(restored.ledger))!==JSON.stringify(ledger(current)))
    throw new Error('Automatic backup verification failed. No changes saved.');
  return updated;
}
export function restoreLedger(doc, preview) {
  if (!doc.backup || doc.ledger.revision !== preview?.current?.revision || doc.backup.revision !== preview?.backup?.revision) throw new Error('Ledger or backup changed. Reload preview.');
  return {...doc,revision:id(),backup:doc.ledger,ledger:record(doc.backup)};
}
export function changeAlerts(doc, input) {
  if (doc.alerts.revision!==input?.revision) throw new Error('Preferences changed. Reload before saving.');
  if (input.preferences?.emailDelivery) throw new Error('Email delivery requires a server and is unavailable in the static application.');
  return {...doc,revision:id(),alerts:{...doc.alerts,revision:id(),preferences:preferences(input.preferences)}};
}
export function collectLocalAlerts(doc,report,today) {
  const events=evaluateAlerts({report,today,preferences:doc.alerts.preferences,history:doc.alerts.history});
  if (!events.length) return doc;
  return {...doc,revision:id(),alerts:{...doc.alerts,history:checkEvents([...doc.alerts.history,...events.map(e=>({...e,deliveryStatus:'local-notification'}))])}};
}
export function indiaToday(now = new Date()) {
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=key=>parts.find(p=>p.type===key).value;
  return get('year')+'-'+get('month')+'-'+get('day');
}

function openDatabase(factory) {
  return new Promise((resolve,reject)=>{
    if (!factory) return reject(new Error('IndexedDB is unavailable; private changes cannot be saved.'));
    const request=factory.open(DB_NAME,DB_VERSION);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE);if(!request.result.objectStoreNames.contains(KEYS))request.result.createObjectStore(KEYS);};
    request.onerror=()=>reject(new Error('Private account storage is unavailable.'));
    request.onblocked=()=>reject(new Error('Close older BullionIQ tabs and retry.'));
    request.onsuccess=()=>{request.result.onversionchange=()=>request.result.close();resolve(request.result);};
  });
}
// Crypto runs outside IDB transactions; atomically compare exact record bytes
// and commit the ciphertext and non-extractable key together.
function snapshot(db, accountId) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([STORE,KEYS]);
    const raw=tx.objectStore(STORE).get(accountId), key=tx.objectStore(KEYS).get(accountId);
    tx.oncomplete=()=>resolve({raw:raw.result,key:key.result});
    tx.onabort=()=>reject(new Error('Private account storage unavailable.'));
  });
}
function commit(db,accountId,before,raw,key,guard) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([STORE,KEYS],'readwrite',{durability:'strict'});
    const records=tx.objectStore(STORE), keys=tx.objectStore(KEYS);
    let committed=false;
    tx.oncomplete=()=>resolve(committed);
    tx.onabort=()=>reject(new Error('Private JSON transaction failed; no changes were committed.'));
    const request=records.get(accountId);
    request.onsuccess=()=>{
      if(!guard()){tx.abort();return;}
      if(request.result!==before.raw)return;
      const readKey=keys.get(accountId);
      readKey.onsuccess=()=>{
        if(!guard()){tx.abort();return;}
        if(Boolean(readKey.result)!==Boolean(before.key))return;
        keys.put(key,accountId);
        records.put(raw,accountId);committed=true;
      };
    };
  });
}
export async function transactAccount(accountId, mutate, {factory=globalThis.indexedDB,guard=()=>true,seed}={}) {
  checkedId(accountId);
  const check=()=>{if(!guard())throw new Error('Account changed. Sign in again.');};
  check();const db=await openDatabase(factory);
  try {
    for(let attempt=0;attempt<12;attempt++) {
      check();const before=await snapshot(db,accountId);check();
      if(before.raw===undefined&&before.key)throw new Error('Private account record unavailable. Do not overwrite; recover from backup.');
      if(before.raw===undefined&&!mutate)return null;
      const encrypted=before.raw!==undefined&&parseEncrypted(before.raw);
      if(encrypted&&(!before.key||encrypted.keyId!=='device'))throw new Error('Private encryption key unavailable. Restore a portable backup.');
      const context=['device',accountId];
      const current=before.raw===undefined?initialAccount(accountId,seed?.()??DEFAULT_USER_DATA):decodeAccount(encrypted?await decryptJson(before.raw,before.key,context):before.raw,accountId);
      check();const result=mutate?mutate(current):current;
      if(encrypted&&result===current)return result;
      const valid=decodeAccount(JSON.stringify(result),accountId);
      const key=await randomKey(); // fresh device key on every committed document revision
      const raw=await encryptJson(JSON.stringify(valid),key,context,'device');
      if(await decryptJson(raw,key,context)!==JSON.stringify(valid))throw new Error('Private encryption verification failed.');
      check();if(await commit(db,accountId,before,raw,key,guard)){check();return valid;}
    }
    throw new Error('Account changed repeatedly. Retry.');
  } finally {db.close();}
}
// Called under the existing origin-wide migration lock. Old cache bytes remain
// for recovery, but are never used after the first committed IndexedDB object.
export function initializeAccount(accountId, options={}) {
  return transactAccount(accountId,doc=>doc,{...options,seed:()=>{
    if (hasUncertainRestore(accountId)) throw new Error('Legacy restore is uncertain. Export original cache before continuing.');
    // No legacy private records: reserve the unclaimed guest ledger without
    // creating another account document in localStorage.
    const storage=globalThis.localStorage;
    if(storage.getItem(archiveMarker(accountId))!==null)throw new Error('Previous local account missing. Recover from an encrypted backup; no new account created.');
    const base='bullioniq:user-data:v1';
    const key=base+':account:'+encodeURIComponent(accountId);
    const marker=base+':legacy-migrated-to';
    if(storage.getItem(key)===null && storage.getItem(key+':mutation-journal')===null &&
      storage.getItem(base)===null && storage.getItem('bullioniq:purchases:v1')===null) {
      const owner=storage.getItem(marker+':owner');
      const migrated=storage.getItem(marker);
      if(owner && migrated && owner!==migrated)throw new Error('Legacy migration ownership conflict.');
      if(!owner && !migrated)storage.setItem(marker,accountId);
      return DEFAULT_USER_DATA;
    }
    return migrateLegacyUserDataOnce(accountId);
  }});
}
export function alertView(doc) {
  return {revision:doc.alerts.revision,preferences:clone(doc.alerts.preferences),emailDeliveryAvailable:false};
}
export function combineImportedAccount(current,raw) {
  const incoming=decodeAccount(raw,current.accountId);
  // Preserve every local alert record; refuse contradictory duplicate IDs.
  const history=new Map(current.alerts.history.map(e=>[e.id,e]));
  for(const event of incoming.alerts.history) {
    if(history.has(event.id) && JSON.stringify(history.get(event.id))!==JSON.stringify(event)) throw new Error('Conflicting alert history in backup.');
    history.set(event.id,event);
  }
  return {...current,revision:id(),ledger:record(incoming.ledger),backup:current.ledger,
    alerts:{revision:id(),preferences:incoming.alerts.preferences,history:checkEvents([...history.values()])}};
}
// Raw recovery remains available even if the canonical record is damaged.
// It is intentionally read-only and scoped to the validated account.
export async function readAccountRaw(accountId,{factory=globalThis.indexedDB,guard=()=>true}={}) {
  checkedId(accountId);
  if(!guard())throw new Error('Account changed.');
  const db=await openDatabase(factory);
  try {
    const raw=await new Promise((resolve,reject)=>{
      const request=db.transaction(STORE,'readonly').objectStore(STORE).get(accountId);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(new Error('Private record unavailable.'));
    });
    if(!guard())throw new Error('Account changed.');
    if(raw===undefined)return raw;
    try {const encrypted=parseEncrypted(raw);if(!encrypted)return raw;const pair=await snapshot(db,accountId);if(pair.raw!==raw||!pair.key)throw new Error('Account changed or key unavailable.');const plain=await decryptJson(raw,pair.key,['device',accountId]);if(!guard())throw new Error('Account changed.');return plain;}
    catch {if(!guard())throw new Error('Account changed.');return raw;}
  } finally {db.close();}
}
export async function downloadRawAccount(raw,accountId,guard=()=>true) {
  const content=typeof raw==='string'?raw:JSON.stringify(raw);
  if(typeof content!=='string')throw new Error('No private account document to export.');
  const {raw:json,recoveryKey}=await sealBackup(content,accountId);
  if(!guard())throw new Error('Account changed. Export cancelled.');
  if(saveInAndroid('bullioniq-private-account.json',json))return recoveryKey;
  const href=URL.createObjectURL(new Blob([json],{type:'application/json'}));
  const anchor=document.createElement('a');
  try {anchor.href=href;anchor.download='bullioniq-private-account.json';document.body.appendChild(anchor);anchor.click();}
  finally {anchor.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);}
  return recoveryKey;
}
export function downloadAccount(doc,guard) {
  return downloadRawAccount(JSON.stringify(decodeAccount(JSON.stringify(doc),doc.accountId)),doc.accountId,guard);
}
