// Persist only the non-secret reconnect requirement, not the token, key,
// account path or decrypted repository records.
async function key(accountId) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(accountId));
  return 'bullioniq:repository-mode:'+Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function repositoryModeRequired(accountId,storage=globalThis.localStorage) {
  return storage.getItem(await key(accountId))==='1';
}
export async function requireRepositoryMode(accountId,required,storage=globalThis.localStorage) {
  const name=await key(accountId);
  if(required)storage.setItem(name,'1');
  else storage.removeItem(name);
  if((storage.getItem(name)==='1')!==required)throw new Error('Repository mode could not be saved.');
}
