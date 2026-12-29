import {verifyRepository} from './browser-repository.mjs';
import { createRepositoryRecoveryKey, openRepositoryAccount } from '/apps/web/src/repository-crypto.js';
import { DB_NAME, DB_VERSION, initialAccount, initializeAccount, transactAccount, changeLedger, restoreLedger, changeAlerts, collectLocalAlerts, decodeAccount, combineImportedAccount } from '/apps/web/src/account-json.js';
import { parseEncrypted,sealBackup,openBackup,decryptJson } from '/apps/web/src/account-crypto.js';
import { VAULT_DB,createLegacyVault,protectLegacy,historicalRecovery } from '/apps/web/src/legacy-vault.js';
import { archiveMarker } from '/apps/web/src/legacy-inventory.js';
import { verifyRecoveryBackup } from '/apps/web/src/recovery-verification.js';
import { validatePurchase } from '/apps/web/src/purchase-ledger.js';
const out=document.querySelector('pre');
const results=[];
const pass=(name,condition)=>{if(!condition)throw new Error(name);results.push(name);};
const rejects=async (fn)=>{try{await fn();return false;}catch{return true;}};
const read=accountId=>transactAccount(accountId,null);
const purchase=validatePurchase({id:'gold-one',metal:'gold',purity:'24K',date:'2026-12-05',weightGrams:1.234,ratePerGram:10000});
async function rawRead() {
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open(DB_NAME,DB_VERSION);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  try{return await new Promise((resolve,reject)=>{const req=db.transaction('accounts').objectStore('accounts').getAll();req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
  finally{db.close();}
}
async function access(store,mode,action,dbName=DB_NAME,version=DB_VERSION){
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open(dbName,version);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  try{return await new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);const req=action(tx.objectStore(store));tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}
try {
  if(location.pathname==='/restart') {
    const a=await read('synthetic-a'), b=await read('synthetic-b');
    pass('browser process restart preserves exact account data',a.ledger.purchases.length===1&&a.ledger.purchases[0].id==='gold-two'&&a.alerts.history.length===1&&b.ledger.purchases.length===0&&a.ledger.profile.name==='Synthetic owner'&&a.ledger.profile.dob==='2000-02-29'&&a.ledger.targets.gold===0&&a.ledger.targets.silver===225.5&&b.ledger.profile.name==='');
    pass('single JSON object per account persisted',(await rawRead()).length===2);
    const archive=await createLegacyVault().read(a.accountId);
    pass('historical archive survives browser restart',archive.entries.some(e=>e.raw==='damaged-original-sentinel')&&archive.entries.some(e=>e.raw==='interrupted-new-sentinel')&&localStorage.getItem('bullioniq:user-data:v1:account:'+a.accountId+':repair-original')===null);
  } else {
    pass('two Chromium clients verify encrypted repository CRUD and duplicate suppression with simulated GitHub',await verifyRepository(purchase));
    const legacy=initialAccount('synthetic-a');
    const legacyDB=await new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>req.result.createObjectStore('accounts');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
    await new Promise((resolve,reject)=>{const tx=legacyDB.transaction('accounts','readwrite');tx.objectStore('accounts').put(JSON.stringify(legacy),'synthetic-a');tx.oncomplete=resolve;tx.onabort=reject;});
    legacyDB.close();
    const a=await initializeAccount('synthetic-a'),b=await initializeAccount('synthetic-b');
    pass('plaintext migration preserves exact data',JSON.stringify(a)===JSON.stringify(legacy)&&Boolean(parseEncrypted(await access('accounts','readonly',s=>s.get(a.accountId)))));
    pass('clean initialization and isolation',a.ledger.purchases.length===0&&b.ledger.purchases.length===0&&a.accountId!==b.accountId);
    const previousKey=await access('account-keys','readonly',s=>s.get(a.accountId));
    const two={...purchase,id:'gold-two'};
    const [first,second]=await Promise.all([
      transactAccount(a.accountId,d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},a.ledger)),
      transactAccount(a.accountId,d=>changeLedger(d,{purchaseOperation:{upsert:two}},a.ledger))
    ]);
    let current=await read(a.accountId);
    pass('concurrent independent transactions preserve both purchases',current.ledger.purchases.length===2&&first.ledger.purchases.length+second.ledger.purchases.length===3);
    const changedBytes=await access('accounts','readonly',s=>s.get(a.accountId));
    pass('device key rotates with committed ciphertext',await rejects(()=>decryptJson(changedBytes,previousKey,['device',a.accountId])));
    const edited={...purchase,notes:'edited'};
    current=await transactAccount(a.accountId,d=>changeLedger(d,{purchaseOperation:{upsert:edited}},current.ledger));
    pass('successful update retains previous version',current.ledger.purchases.find(p=>p.id===purchase.id).notes==='edited'&&current.backup.purchases.length===2);
    pass('stale concurrent edit rejected',await rejects(()=>transactAccount(a.accountId,d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},a.ledger))));
    current=await transactAccount(a.accountId,d=>changeLedger(d,{purchaseOperation:{deleteId:purchase.id}},current.ledger));
    pass('successful delete persists one remaining purchase',current.ledger.purchases.length===1&&current.ledger.purchases[0].id===two.id);
    const snapshot=JSON.stringify(current);
    pass('invalid mutation aborts without data loss',await rejects(()=>transactAccount(a.accountId,d=>({...d,accountId:'synthetic-b'})))&&JSON.stringify(await read(a.accountId))===snapshot);
    pass('sign-out guard prevents queued write',await rejects(()=>transactAccount(a.accountId,d=>d,{guard:()=>false}))&&JSON.stringify(await read(a.accountId))===snapshot);
    pass('different account cannot import exported JSON',await rejects(()=>transactAccount(b.accountId,d=>combineImportedAccount(d,snapshot)))&&(await read(b.accountId)).ledger.purchases.length===0);
    const restored=await transactAccount(a.accountId,d=>restoreLedger(d,{current:current.ledger,backup:current.backup}));
    pass('revision-bound restore with rollback',restored.ledger.purchases.length===2&&restored.backup.purchases.length===1);
    pass('stale restore rejected',await rejects(()=>transactAccount(a.accountId,d=>restoreLedger(d,{current:current.ledger,backup:current.backup}))));
    current=await transactAccount(a.accountId,d=>restoreLedger(d,{current:restored.ledger,backup:restored.backup}));
    current=await transactAccount(a.accountId,d=>changeLedger(d,{profile:{name:'Synthetic owner',dob:'2000-02-29'},targets:{gold:0,silver:225.5}},current.ledger));
    current=await transactAccount(a.accountId,d=>changeAlerts(d,{revision:d.alerts.revision,preferences:{...d.alerts.preferences,monthlyReminder:true}}));
    current=await transactAccount(a.accountId,d=>collectLocalAlerts(d,null,'2026-12-05'));
    const repeated=await transactAccount(a.accountId,d=>collectLocalAlerts(d,null,'2026-12-05'));
    pass('local reminder and preferences atomically persisted once',repeated.alerts.history.length===1&&repeated.revision===current.revision);
    const raw=await rawRead();
    pass('exactly two serialized JSON records and no credentials',raw.length===2&&raw.every(x=>typeof x==='string'&&parseEncrypted(x)&&!x.includes('ledger')&&!x.includes('synthetic-a')&&!x.includes('Synthetic owner'))&&(await read(a.accountId)).ledger.purchases.length===1);
    const key=await access('account-keys','readonly',s=>s.get(b.accountId));
    pass('non-extractable device key',key.extractable===false&&key.algorithm.length===256&&await rejects(()=>crypto.subtle.exportKey('raw',key)));
    const original=await access('accounts','readonly',s=>s.get(b.accountId));
    const damaged=parseEncrypted(original);damaged.ciphertext=(damaged.ciphertext[0]==='A'?'B':'A')+damaged.ciphertext.slice(1);
    await access('accounts','readwrite',s=>s.put(JSON.stringify(damaged),b.accountId));
    pass('ciphertext tamper refuses overwrite',await rejects(()=>transactAccount(b.accountId,d=>d))&&(await access('accounts','readonly',s=>s.get(b.accountId)))===JSON.stringify(damaged));
    await access('accounts','readwrite',s=>s.put(original,b.accountId));
    await access('account-keys','readwrite',s=>s.delete(b.accountId));
    pass('missing key refuses overwrite',await rejects(()=>initializeAccount(b.accountId))&&(await access('accounts','readonly',s=>s.get(b.accountId)))===original);
    await access('account-keys','readwrite',s=>s.put(key,b.accountId));
    const backup=await sealBackup(JSON.stringify(current),a.accountId);
    pass('portable encrypted backup requires separate key and identity',await openBackup(backup.raw,a.accountId,backup.recoveryKey)===JSON.stringify(current)&&await rejects(()=>openBackup(backup.raw,b.accountId,backup.recoveryKey)));
    const base='bullioniq:user-data:v1',own=base+':account:'+a.accountId+':repair-original',other=base+':account:'+b.accountId+':repair-original';
    localStorage.setItem(base+':legacy-migrated-to',a.accountId);
    localStorage.setItem(own,'damaged-original-sentinel');
    localStorage.setItem(other,'other-account-sentinel');
    localStorage.setItem(base,'claimed-guest-sentinel');
    const vault=createLegacyVault();
    const protectedCount=await navigator.locks.request('bullioniq:private-ledger:v1',()=>protectLegacy(a.accountId));
    const archived=await vault.read(a.accountId);
    pass('historical archive protects only verified account records',protectedCount===2&&archived.entries.some(e=>e.raw==='damaged-original-sentinel')&&archived.entries.some(e=>e.raw==='claimed-guest-sentinel')&&localStorage.getItem(own)===null&&localStorage.getItem(base)===null&&localStorage.getItem(other)==='other-account-sentinel'&&await vault.read(b.accountId)===null);
    const archivedRaw=await access('archives','readonly',s=>s.get(a.accountId),VAULT_DB,1);
    const archivedKey=await access('archive-keys','readonly',s=>s.get(a.accountId),VAULT_DB,1);
    pass('historical archive stores authenticated ciphertext and nonextractable key',Boolean(parseEncrypted(archivedRaw))&&!archivedRaw.includes('sentinel')&&archivedKey.extractable===false&&await rejects(()=>decryptJson(archivedRaw,archivedKey,['legacy-vault',b.accountId])));
    localStorage.setItem(own,'interrupted-new-sentinel');
    await access('archive-keys','readwrite',s=>s.delete(a.accountId),VAULT_DB,1);
    pass('historical archive missing key retains new plaintext',await rejects(()=>protectLegacy(a.accountId))&&localStorage.getItem(own)==='interrupted-new-sentinel'&&await access('archives','readonly',s=>s.get(a.accountId),VAULT_DB,1)===archivedRaw);
    await access('archive-keys','readwrite',s=>s.put(archivedKey,a.accountId),VAULT_DB,1);
    await protectLegacy(a.accountId);
    const exported=await historicalRecovery(a.accountId);
    const historicBackup=await sealBackup(JSON.stringify(exported),a.accountId);
    const verified=await verifyRecoveryBackup(historicBackup.raw,a.accountId,historicBackup.recoveryKey);
    pass('encrypted historical recovery verified without ledger mutation',verified.kind==='historical'&&verified.entries===3&&await rejects(()=>verifyRecoveryBackup(historicBackup.raw,b.accountId,historicBackup.recoveryKey))&&JSON.stringify(await read(a.accountId))===JSON.stringify(current));
    const restoredFromPortable=combineImportedAccount(initialAccount(a.accountId),await openBackup(backup.raw,a.accountId,backup.recoveryKey));
    pass('portable backup restores a separate synthetic ledger',JSON.stringify(restoredFromPortable.ledger.purchases)===JSON.stringify(current.ledger.purchases)&&JSON.stringify(restoredFromPortable.alerts.history)===JSON.stringify(current.alerts.history));
    localStorage.setItem(archiveMarker('synthetic-missing'),'1');
    pass('missing canonical account with archive marker refuses empty seed',await rejects(()=>initializeAccount('synthetic-missing'))&&await read('synthetic-missing')===null);
    localStorage.removeItem(archiveMarker('synthetic-missing'));
    const sharedKey=createRepositoryRecoveryKey();
    const repositoryA=await openRepositoryAccount(a.accountId,sharedKey);
    const repositoryB=await openRepositoryAccount(a.accountId,sharedKey);
    const repositoryOther=await openRepositoryAccount(b.accountId,sharedKey);
    const encryptedRepo=await repositoryA.seal(current);
    pass('browser repository encryption works across clients and rejects other accounts',
      repositoryA.path===repositoryB.path&&repositoryA.path!==repositoryOther.path&&
      JSON.stringify(await repositoryB.open(encryptedRepo))===JSON.stringify(current)&&
      !encryptedRepo.includes(a.accountId)&&!encryptedRepo.includes(sharedKey)&&await rejects(()=>repositoryOther.open(encryptedRepo)));

  }
  out.textContent=JSON.stringify({status:'passed',results});
} catch(error){out.textContent=JSON.stringify({status:'failed',results,error:error.message});}
