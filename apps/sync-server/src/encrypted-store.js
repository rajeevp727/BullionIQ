import { encryptJson,decryptJson,parseEncrypted,unbase64 } from '../../web/src/account-crypto.js';
import { decodeAccount } from '../../web/src/account-json.js';
// Worker secret: JSON keyring with active key id and 32-byte base64 masters.
// HKDF derives a separate AES-256-GCM key per account and key version.
export function encryptedStore(store,secret) {
  const config=JSON.parse(secret);
  if(!config||typeof config.active!=='string'||!config.keys||!Object.hasOwn(config.keys,config.active))throw new Error('Encryption configuration unavailable.');
  const master=new Map();
  for(const [id,value] of Object.entries(config.keys)){
    if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id))throw new Error('Invalid key version.');
    const bytes=unbase64(value);
    if(bytes.length!==32)throw new Error('Invalid master key.');
    master.set(id,crypto.subtle.importKey('raw',bytes,'HKDF',false,['deriveKey']));
    // importKey copies the input before resolving.
    bytes.fill(0);
  }
  async function keyFor(key,id){
    if(!master.has(id))throw new Error('Encryption key version unavailable.');
    return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode('bullioniq-cloud-v1'),info:new TextEncoder().encode(JSON.stringify([key,id]))},await master.get(id),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  }
  async function seal(key,raw){
    const context=['cloud',key], k=await keyFor(key,config.active);
    const encrypted=await encryptJson(raw,k,context,config.active);
    if(await decryptJson(encrypted,k,context)!==raw)throw new Error('Cloud encryption verification failed.');
    return encrypted;
  }
  async function decode(key,existing,accountId){
    const envelope=parseEncrypted(existing.raw);
    const raw=envelope?await decryptJson(existing.raw,await keyFor(key,envelope.keyId),['cloud',key]):existing.raw;
    // Validate original ownership and schema before migrating or replacing.
    decodeAccount(raw,accountId);
    return {raw,needsMigration:!envelope||envelope.keyId!==config.active};
  }
  return {
    async read(key,accountId){
      for(let attempt=0;attempt<4;attempt++){
        const existing=await store.read(key);if(!existing)return null;
        const {raw,needsMigration}=await decode(key,existing,accountId);
        if(!needsMigration)return {revision:existing.revision,raw};
        const updated=await store.compareAndSet(key,existing.revision,await seal(key,raw));
        if(updated)return {revision:updated.revision,raw};
      }
      throw new Error('Concurrent private account migration.');
    },
    async compareAndSet(key,expectedRevision,raw,accountId){
      const existing=await store.read(key);
      if((existing?.revision??null)!==expectedRevision)return null;
      if(existing)await decode(key,existing,accountId); // never overwrite corrupt or inaccessible data
      decodeAccount(raw,accountId);
      const updated=await store.compareAndSet(key,expectedRevision,await seal(key,raw));
      return updated?{revision:updated.revision,raw}:null;
    }
  };
}
