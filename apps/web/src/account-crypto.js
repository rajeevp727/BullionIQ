// Web Crypto authenticated encryption: bind data to account and purpose.
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
export const ENCRYPTED_FORMAT='bullioniq-aes-gcm-v1';
export const MAX_CIPHERTEXT=64_000_000;
export function base64(bytes) {
  let out=''; for(let i=0;i<bytes.length;i+=8192)out+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(out);
}
export function unbase64(value) {
  if(typeof value!=='string'||value.length>MAX_CIPHERTEXT+128||value.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw new Error('Invalid encryption encoding.');
  return Uint8Array.from(atob(value),c=>c.charCodeAt(0));
}
export const randomKey=()=>crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
export async function importKey(encoded) {
  const bytes=unbase64(encoded);if(bytes.length!==32)throw new Error('Invalid encryption key.');
  try{return await crypto.subtle.importKey('raw',bytes,'AES-GCM',false,['encrypt','decrypt']);}finally{bytes.fill(0);}
}
export function parseEncrypted(raw) {
  if(typeof raw!=='string'||raw.length>MAX_CIPHERTEXT+512)throw new Error('Invalid encrypted document size.');
  const doc=JSON.parse(raw);
  if(doc?.format!==ENCRYPTED_FORMAT)return null;
  if(Object.keys(doc).length!==4||typeof doc.keyId!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(doc.keyId)||typeof doc.iv!=='string'||doc.iv.length!==16||typeof doc.ciphertext!=='string'||doc.ciphertext.length>MAX_CIPHERTEXT)throw new Error('Invalid encrypted document.');
  return doc;
}
function aad(context,keyId){return encoder.encode(JSON.stringify([ENCRYPTED_FORMAT,context,keyId]));}
export async function encryptJson(raw,key,context,keyId) {
  if(typeof raw!=='string'||raw.length>48_000_000)throw new Error('Private document exceeds supported size.');
  const bytes=encoder.encode(raw);
  if(bytes.length>48_000_000-16)throw new Error('Private document exceeds supported size.');
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=base64(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(context,keyId),tagLength:128},key,bytes)));
  if(ciphertext.length>MAX_CIPHERTEXT)throw new Error('Encrypted document exceeds supported size.');
  return JSON.stringify({format:ENCRYPTED_FORMAT,keyId,iv:base64(iv),ciphertext});
}
export async function decryptJson(raw,key,context) {
  const doc=parseEncrypted(raw);
  if(!doc)throw new Error('Encrypted document required.');
  const iv=unbase64(doc.iv),ciphertext=unbase64(doc.ciphertext);
  if(iv.length!==12||ciphertext.length<16)throw new Error('Invalid encrypted document.');
  try{return decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(context,doc.keyId),tagLength:128},key,ciphertext));}
  catch{throw new Error('Cannot decrypt document: wrong key, account or damaged data.');}
}
// A new random recovery key per portable backup; never store it in the file.
export async function sealBackup(raw,accountId) {
  const bytes=crypto.getRandomValues(new Uint8Array(32));const recoveryKey=base64(bytes);bytes.fill(0);
  const key=await importKey(recoveryKey),context=['backup',accountId];
  const sealed=await encryptJson(raw,key,context,'backup');
  if(sealed.length>64_000_000||await decryptJson(sealed,key,context)!==raw)throw new Error('Portable backup verification failed or file exceeds supported size.');
  return {raw:sealed,recoveryKey};
}
export async function openBackup(raw,accountId,recoveryKey) {
  const doc=parseEncrypted(raw);
  if(!doc)return raw;
  if(doc.keyId!=='backup')throw new Error('Not a portable encrypted backup.');
  if(typeof recoveryKey!=='string'||recoveryKey.trim().length!==44)throw new Error('Enter the saved 44-character recovery key.');
  return decryptJson(raw,await importKey(recoveryKey.trim()),['backup',accountId]);
}
