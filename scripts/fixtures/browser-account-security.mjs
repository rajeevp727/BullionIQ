import { DB_NAME, DB_VERSION, initialAccount, initializeAccount, transactAccount, changeLedger, restoreLedger, changeAlerts, collectLocalAlerts, decodeAccount, combineImportedAccount } from '/apps/web/src/account-json.js';
import { parseEncrypted,sealBackup,openBackup,decryptJson } from '/apps/web/src/account-crypto.js';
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
async function access(store,mode,action){
  const db=await new Promise((resolve,reject)=>{const request=indexedDB.open(DB_NAME,DB_VERSION);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  try{return await new Promise((resolve,reject)=>{const tx=db.transaction(store,mode);const req=action(tx.objectStore(store));tx.oncomplete=()=>resolve(req.result);tx.onabort=()=>reject(tx.error);});}finally{db.close();}
}
try {
  if(location.pathname==='/restart') {
    const a=await read('synthetic-a'), b=await read('synthetic-b');
    pass('browser process restart preserves exact account data',a.ledger.purchases.length===1&&a.ledger.purchases[0].id==='gold-two'&&a.alerts.history.length===1&&b.ledger.purchases.length===0);
    pass('single JSON object per account persisted',(await rawRead()).length===2);
  } else {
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
    current=await transactAccount(a.accountId,d=>changeAlerts(d,{revision:d.alerts.revision,preferences:{...d.alerts.preferences,monthlyReminder:true}}));
    current=await transactAccount(a.accountId,d=>collectLocalAlerts(d,null,'2026-12-05'));
    const repeated=await transactAccount(a.accountId,d=>collectLocalAlerts(d,null,'2026-12-05'));
    pass('local reminder and preferences atomically persisted once',repeated.alerts.history.length===1&&repeated.revision===current.revision);
    const raw=await rawRead();
    pass('exactly two serialized JSON records and no credentials',raw.length===2&&raw.every(x=>typeof x==='string'&&parseEncrypted(x)&&!x.includes('ledger')&&!x.includes('synthetic-a'))&&(await read(a.accountId)).ledger.purchases.length===1);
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
  }
  out.textContent=JSON.stringify({status:'passed',results});
} catch(error){out.textContent=JSON.stringify({status:'failed',results,error:error.message});}
