import {openBackup,parseEncrypted} from './account-crypto.js';
import {decodeAccount} from './account-json.js';
import {validateArchive} from './legacy-vault.js';
import {RECOVERY_LABELS} from './legacy-inventory.js';
// Read-only verification: no database calls, no account mutation, no recovery-key log.
export async function verifyRecoveryBackup(raw,id,key) {
  if(typeof id!=='string'||!id.trim())throw new Error('Sign in to the backup account.');
  const encrypted=Boolean(parseEncrypted(raw));
  const plain=await openBackup(raw,id,key);
  let doc;try{doc=JSON.parse(plain);}catch{
    if(encrypted)return {kind:'forensic',encrypted,entries:null};
    throw new Error('Invalid account backup.');
  }
  if(doc?.format==='bullioniq-historical-recovery-v1'){
    if(!encrypted)throw new Error('Encrypted historical recovery file required.');
    return {kind:'historical',encrypted,entries:validateArchive(doc,id).entries.length};
  }
  if(doc?.format==='bullioniq-cache-recovery-v1'){
    if(!encrypted||doc.scope!=='account'||!Array.isArray(doc.entries)||doc.entries.some(e=>!RECOVERY_LABELS.has(e?.label)||typeof e.raw!=='string'))throw new Error('Invalid recovery file.');
    return {kind:'historical',encrypted,entries:doc.entries.length};
  }
  if(doc?.format==='bullioniq-account-json-v1'){
    const account=decodeAccount(plain,id);
    return {kind:'account',encrypted,purchases:account.ledger.purchases.length};
  }
  if(encrypted)return {kind:'forensic',encrypted,entries:null};
  throw new Error('Invalid account backup.');
}
