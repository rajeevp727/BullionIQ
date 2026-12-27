import { decodeAccount } from '../../apps/web/src/account-json.js';
import { validateAuthSession } from '../../apps/web/src/auth-client.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateSyncOrigin(value) {
  if(value!=='https://auth.trisend.rajeevstech.in')throw new Error('Private sync must use the existing TriSend origin.');
  return value;
}
const refreshing=new WeakMap(), tails=new WeakMap();
// All client instances sharing one authenticated session serialize operations.
// A delayed poll cannot publish a snapshot behind a later local mutation.
function ordered(session,operation) {
  if(!session||typeof session!=='object')return Promise.reject(new Error('Account changed. Sign in again.'));
  const result=(tails.get(session)||Promise.resolve()).catch(()=>{}).then(operation);
  const tail=result.catch(()=>{});
  tails.set(session,tail);
  tail.then(()=>{if(tails.get(session)===tail)tails.delete(session);});
  return result;
}
export function createSyncClient({origin,trisendBase,fetchImpl=fetch,refresh=validateAuthSession}) {
  const endpoint=validateSyncOrigin(origin)+'/auth/account-data';
  if(trisendBase.replace(/\/$/,'')!==origin)throw new Error('Private sync identity origin mismatch.');
  function check(session,guard) {
    if(!guard()||!session?.accessToken||typeof session?.user?.id!=='string')throw new Error('Account changed. Sign in again.');
  }
  async function renew(session,guard,usedToken) {
    check(session,guard);
    if(session.accessToken!==usedToken)return;
    let pending=refreshing.get(session);
    if(!pending){
      pending=Promise.resolve().then(()=>refresh(trisendBase,session,fetchImpl)).then(result=>{
        check(session,guard);
        if(result.user.id!==session.user.id||result.user.appId!=='bullioniq'||result.user.role!=='BullionIQ')throw new Error('Account changed. Sign in again.');
        // Keep the session identity reference used by transaction/logout guards.
        session.accessToken=result.session.accessToken;
        session.refreshToken=result.session.refreshToken;
      });
      refreshing.set(session,pending);
      pending.finally(()=>{if(refreshing.get(session)===pending)refreshing.delete(session);}).catch(()=>{});
    }
    await pending;
    check(session,guard);
  }
  async function request(session,guard,method,body) {
    check(session,guard);
    if(method==='PUT'&&new TextEncoder().encode(JSON.stringify(body.document)).length>700000)throw new Error('Shared account exceeds the GitHub storage limit. Export your original data before reducing its size.');
    async function send() {
      check(session,guard);
      return fetchImpl(endpoint,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
        headers:{Authorization:'Bearer '+session.accessToken,...(body===undefined?{}:{'Content-Type':'application/json'})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
    }
    const token=session.accessToken;
    let response;
    const uncertain=()=>new Error('Shared write confirmation unavailable. Refresh to check whether it committed before retrying.');
    try {response=await send();}
    catch(error){check(session,guard);if(method==='PUT')throw uncertain();throw error;}
    if(response.status===401){
      await renew(session,guard,token);
      try {response=await send();}
      catch(error){check(session,guard);if(method==='PUT')throw uncertain();throw error;}
    }
    check(session,guard);
    if(response.status===409)throw new Error('Account changed on another device. Refresh and reopen the workspace before retrying.');
    if(method==='PUT'&&response.status>=500)throw uncertain();
    if(!response.ok)throw new Error('Private account sync unavailable. No local-only edit was saved; refresh to check the shared account.');
    let data;
    try{data=await response.json();}catch{if(method==='PUT')throw uncertain();throw new Error('Invalid private account response.');}
    check(session,guard);
    if(data?.revision===null&&data.document===null&&method==='GET')return null;
    try {
      if(typeof data?.revision!=='string'||!uuid.test(data.revision))throw new Error('Invalid private account revision.');
      const document=decodeAccount(JSON.stringify(data.document),session.user.id);
      if(method==='PUT'&&(data.revision===body.expectedRevision||
        JSON.stringify(document)!==JSON.stringify(decodeAccount(JSON.stringify(body.document),session.user.id))))throw uncertain();
      return {revision:data.revision,document};
    } catch(error){if(method==='PUT')throw uncertain();throw error;}
  }
  return {
    read:(session,guard)=>ordered(session,()=>request(session,guard,'GET')),
    write:(session,guard,expectedRevision,document)=>ordered(session,()=>request(session,guard,'PUT',{expectedRevision,document})),
    initialize:(session,guard,localSeed)=>ordered(session,async()=>{
      const remote=await request(session,guard,'GET');
      if(remote)return remote.document;
      const document=await localSeed();
      check(session,guard);
      // First writer wins. Existing device records are never silently merged or overwritten.
      return (await request(session,guard,'PUT',{expectedRevision:null,document})).document;
    }),
    transact:(session,guard,mutate)=>ordered(session,async()=>{
      const current=await request(session,guard,'GET');
      if(!current)throw new Error('Shared account has not been initialized. Sign out and sign in again.');
      if(!mutate)return current.document;
      const next=mutate(current.document);
      if(next===current.document)return next;
      check(session,guard);
      return (await request(session,guard,'PUT',{expectedRevision:current.revision,document:next})).document;
    })
  };
}
