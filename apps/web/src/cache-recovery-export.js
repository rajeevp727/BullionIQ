import { sealBackup } from './account-crypto.js';
import { saveInAndroid } from './native-export.js';
import {captureLegacy} from './legacy-inventory.js';
// Recovery exports preserve exact original bytes, including malformed JSON.
export function buildCacheRecoveryExport(userId, storage = globalThis.localStorage) {
  const id=userId==null?null:String(userId);
  const entries=captureLegacy(id,storage).entries.map(({label,raw})=>({label,raw}));
  if(!entries.length)throw new Error('No recoverable cache records exist in this scope.');
  return {format:'bullioniq-cache-recovery-v1',scope:id===null?'unclaimed-local':'account',entries};
}
export async function downloadCacheRecovery(userId, storage = globalThis.localStorage, doc = globalThis.document, url = globalThis.URL, guard=()=>true) {
  const data = userId==null?buildCacheRecoveryExport(null,storage):await (await import('./legacy-vault.js')).historicalRecovery(String(userId),{storage});
  const {raw:json,recoveryKey}=await sealBackup(JSON.stringify(data),userId==null?null:String(userId));
  if(!guard())throw new Error('Account changed. Export cancelled.');
  if (saveInAndroid('bullioniq-private-cache-recovery.json', json)) return recoveryKey;
  const blob = new Blob([json], { type: 'application/json' });
  const href = url.createObjectURL(blob);
  const anchor = doc.createElement('a');
  try {
    anchor.href = href;
    anchor.download = 'bullioniq-private-cache-recovery.json';
    doc.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Give the browser time to initiate the download before revoking the URL.
    setTimeout(() => url.revokeObjectURL(href), 1000);
  }
  return recoveryKey;
}
