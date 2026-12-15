import { validateRepairLedger } from './cache-repair.js';
import { loadAccountUserData, loadPendingPurchaseIds, loadDeletedPurchaseIds, hasPendingProfile, hasPendingTargets } from './cloud-data.js';

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
export function sameLedger(a,b) {
  const view = v => canonical({profile:v.profile,targets:v.targets,purchases:[...v.purchases].sort((x,y)=>x.id.localeCompare(y.id))});
  return JSON.stringify(view(a))===JSON.stringify(view(b));
}
export function assertRestoreReady(userId, current, storage = globalThis.localStorage) {
  const local = loadAccountUserData(userId,storage);
  if (hasPendingProfile(userId,storage) || hasPendingTargets(userId,storage) || loadPendingPurchaseIds(userId,storage).length || loadDeletedPurchaseIds(userId,storage).length || !sameLedger(local,current)) {
    throw new Error('Local ledger differs or has pending changes. Synchronize and export a private copy before restoring.');
  }
}
function document(body,userId) {
  if (body?.userId !== userId || typeof body.revision !== 'string' || !body.revision || body.revision==='new' && !Array.isArray(body.purchases)) throw new Error('Invalid account or revision in backup response.');
  const {profile,targets,purchases}=body;
  const data=validateRepairLedger(JSON.stringify({profile:profile && {...profile,dob:profile.dob===null?'':profile.dob},targets,purchases}));
  return {...data,revision:body.revision,updatedAt:typeof body.updatedAt==='string'?body.updatedAt:null};
}
async function request(base,token,userId,path,payload,fetchImpl,signal) {
  if (!base || !token || !userId) throw new Error('Sign in and configure the data API to manage backups.');
  const url=new URL(base);
  if (!(url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) || url.username || url.password || url.pathname!=='/' || url.search || url.hash) throw new Error('Invalid data API origin.');
  const response=await fetchImpl(url.origin+'/api/me/'+path,{method:payload?'PUT':'GET',headers:{Authorization:'Bearer '+token,...(payload?{'Content-Type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{}),redirect:'error',cache:'no-store',signal});
  if(response.status===404 && path==='backup' && !payload) return null;
  if(response.status===401) throw new Error('Session expired. Sign in again.');
  if(response.status===409) throw new Error('Ledger or backup changed. Reload the preview.');
  if(response.status===501) throw new Error('Backup is unavailable for the configured storage provider.');
  if(!response.ok) throw new Error('Backup service unavailable. Check the current ledger before retrying.');
  return document(await response.json(),userId);
}
export async function fetchCurrentAccount(base,token,userId,fetchImpl=fetch,signal) {
  return request(base,token,userId,'data',null,fetchImpl,signal);
}
export async function previewAccountBackup(base,token,userId,fetchImpl=fetch,signal) {
  const [current,backup]=await Promise.all([request(base,token,userId,'data',null,fetchImpl,signal),request(base,token,userId,'backup',null,fetchImpl,signal)]);
  return {current,backup};
}
export async function restoreAccountBackup(base,token,userId,preview,fetchImpl=fetch,signal) {
  if (!preview?.current?.revision || !preview?.backup?.revision || preview.backup.revision==='new') throw new Error('Preview an existing backup first.');
  return request(base,token,userId,'backup',{revision:preview.current.revision,backupRevision:preview.backup.revision},fetchImpl,signal);
}
