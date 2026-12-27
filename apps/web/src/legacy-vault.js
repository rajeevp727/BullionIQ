import {transactAccount,decodeAccount} from './account-json.js';
import {randomKey,encryptJson,decryptJson,parseEncrypted} from './account-crypto.js';
import {captureLegacy,sameCapture,archiveMarker,RECOVERY_LABELS} from './legacy-inventory.js';

export const VAULT_DB='bullioniq-legacy-vault-v1';
const FORMAT='bullioniq-historical-recovery-v1';
const RECORDS='archives',KEYS='archive-keys';
function validId(id){if(typeof id!=='string'||!id.trim()||id.length>512)throw new Error('Verified account required.');}
export function validateArchive(doc,id){
  validId(id);
  if(doc?.format!==FORMAT||Object.keys(doc).length!==3||doc.accountId!==id||!Array.isArray(doc.entries)||doc.entries.length>10000)throw new Error('Invalid historical recovery archive.');
  for(const e of doc.entries)if(!RECOVERY_LABELS.has(e?.label)||typeof e.raw!=='string'||Object.keys(e).length!==2)throw new Error('Invalid historical recovery entry.');
  return doc;
}
function open(factory){
  return new Promise((resolve,reject)=>{
    if(!factory)return reject(new Error('Encrypted archive storage unavailable.'));
    const req=factory.open(VAULT_DB,1);
    req.onupgradeneeded=()=>{req.result.createObjectStore(RECORDS);req.result.createObjectStore(KEYS);};
    req.onblocked=()=>reject(new Error('Close other BullionIQ tabs and retry.'));
    req.onerror=()=>reject(new Error('Encrypted archive storage unavailable.'));
    req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result);};
  });
}
function readPair(db,id){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([RECORDS,KEYS]);const raw=tx.objectStore(RECORDS).get(id),key=tx.objectStore(KEYS).get(id);
    tx.oncomplete=()=>resolve({raw:raw.result,key:key.result});
    tx.onabort=()=>reject(new Error('Encrypted archive read failed.'));
  });
}
async function decodePair(pair,id){
  if(pair.raw===undefined&&pair.key===undefined)return null;
  if(!pair.raw||!pair.key||parseEncrypted(pair.raw)?.keyId!=='archive')throw new Error('Historical archive or key unavailable. Original records retained.');
  return validateArchive(JSON.parse(await decryptJson(pair.raw,pair.key,['legacy-vault',id])),id);
}
function writePair(db,id,before,raw,key,guard){
  return new Promise((resolve,reject)=>{
    let saved=false;
    const tx=db.transaction([RECORDS,KEYS],'readwrite',{durability:'strict'});
    const store=tx.objectStore(RECORDS),keys=tx.objectStore(KEYS);
    tx.oncomplete=()=>resolve(saved);tx.onabort=()=>reject(new Error('Encrypted archive transaction failed.'));
    const previous=store.get(id);
    previous.onsuccess=()=>{
      if(!guard()){tx.abort();return;}
      if(previous.result!==before.raw)return;
      const priorKey=keys.get(id);
      priorKey.onsuccess=()=>{
        if(!guard()){tx.abort();return;}
        if(Boolean(priorKey.result)!==Boolean(before.key))return;
        store.put(raw,id);keys.put(key,id);saved=true;
      };
    };
  });
}
export function createLegacyVault(factory=globalThis.indexedDB){
  return {
    async read(id){
      validId(id);const db=await open(factory);
      try{return await decodePair(await readPair(db,id),id);}finally{db.close();}
    },
    async append(id,entries,guard){
      validId(id);const db=await open(factory);
      try{
        const before=await readPair(db,id);
        const old=await decodePair(before,id);
        const combined=[...(old?.entries??[])];
        const seen=new Set(combined.map(e=>JSON.stringify(e)));
        for(const e of entries){const clean={label:e.label,raw:e.raw};const fingerprint=JSON.stringify(clean);if(!seen.has(fingerprint)){combined.push(clean);seen.add(fingerprint);}}
        const doc=validateArchive({format:FORMAT,accountId:id,entries:combined},id);
        const plain=JSON.stringify(doc),key=await randomKey(),raw=await encryptJson(plain,key,['legacy-vault',id],'archive');
        if(await decryptJson(raw,key,['legacy-vault',id])!==plain)throw new Error('Archive encryption verification failed.');
        if(!guard()||!await writePair(db,id,before,raw,key,guard))throw new Error('Historical records changed. Retry protection.');
        // Verify the actual committed key and bytes via a fresh IDB transaction.
        const persisted=await readPair(db,id);
        if(persisted.raw!==raw||JSON.stringify(await decodePair(persisted,id))!==plain)throw new Error('Archive readback failed. Original records retained.');
        return doc;
      }finally{db.close();}
    }
  };
}
// Called under the existing origin-wide migration lock, after verifying the
// canonical local account is readable. Archive first, then remove matching keys.
export async function protectLegacy(id,{storage=globalThis.localStorage,vault=createLegacyVault(),guard=()=>true,verifyLocal=()=>transactAccount(id,null,{guard})}={}){
  validId(id);
  const check=()=>{if(!guard())throw new Error('Account changed. Original records retained.');};
  check();const canonical=await verifyLocal();check();
  if(!canonical)return 0; // shared-only account, never retire its unmerged local sources
  decodeAccount(JSON.stringify(canonical),id);
  const before=captureLegacy(id,storage);
  if(before.conflict)throw new Error('Conflicting legacy ownership. Original records retained.');
  const old=await vault.read(id);
  if(storage.getItem(archiveMarker(id))!==null&&!old)throw new Error('Historical archive missing. Original records retained.');
  if(!before.entries.length)return 0;
  check();
  const expected=before.entries.map(({label,raw})=>({label,raw}));
  const saved=await vault.append(id,expected,guard);
  check();
  const readback=await vault.read(id);
  if(!readback||JSON.stringify(readback)!==JSON.stringify(saved)||expected.some(e=>!readback.entries.some(x=>x.label===e.label&&x.raw===e.raw)))throw new Error('Historical archive verification failed. Original records retained.');
  check();
  // Recheck the exact source inventory after every asynchronous step.
  if(!sameCapture(before,captureLegacy(id,storage)))throw new Error('Historical records changed. Original records retained.');
  storage.setItem(archiveMarker(id),'1');
  let removed=0;
  for(const entry of before.entries){
    check();
    if(storage.getItem(entry.key)!==entry.raw)throw new Error('Historical records changed. Remaining originals retained.');
    storage.removeItem(entry.key);
    if(storage.getItem(entry.key)!==null)throw new Error('Historical removal could not be confirmed.');
    removed++;
  }
  return removed;
}
export async function historicalRecovery(id,{storage=globalThis.localStorage,vault=createLegacyVault()}={}){
  validId(id);const archive=await vault.read(id);
  if(storage.getItem(archiveMarker(id))!==null&&!archive)throw new Error('Historical archive or key unavailable.');
  const entries=[...(archive?.entries??[])];
  for(const {label,raw} of captureLegacy(id,storage).entries)if(!entries.some(e=>e.label===label&&e.raw===raw))entries.push({label,raw});
  if(!entries.length)throw new Error('No historical recovery records exist for this account.');
  return validateArchive({format:FORMAT,accountId:id,entries},id);
}
