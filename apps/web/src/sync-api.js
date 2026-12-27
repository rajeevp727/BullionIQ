import { decodeAccount } from './account-json.js';
import { validateAuthSession } from './auth-client.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateSyncOrigin(value) {
  const url=new URL(value);
  if(url.protocol!=='https:'||!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.workers\.dev$/.test(url.hostname)||url.port||
     url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('Invalid private sync origin.');
  return url.origin;
}
const refreshing=new WeakMap();
export function createSyncClient({origin,trisendBase,fetchImpl=fetch,refresh=validateAuthSession}) {
  const endpoint=validateSyncOrigin(origin)+'/v1/account';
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
    async function send() {
      return fetchImpl(endpoint,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
        headers:{Authorization:'Bearer '+session.accessToken,...(body===undefined?{}:{'Content-Type':'application/json'})},
        ...(body===undefined?{}:{body:JSON.stringify(body)})});
    }
    const token=session.accessToken;
    let response=await send();
    if(response.status===401){await renew(session,guard,token);response=await send();}
    check(session,guard);
    if(response.status===409)throw new Error('Account changed on another device. Refresh and reopen the workspace before retrying.');
    if(!response.ok)throw new Error('Private account sync unavailable. No local-only edit was saved; refresh to check the shared account.');
    let data;
    try{data=await response.json();}catch{throw new Error('Invalid private account response.');}
    check(session,guard);
    if(data?.revision===null&&data.document===null&&method==='GET')return null;
    if(typeof data?.revision!=='string'||!uuid.test(data.revision))throw new Error('Invalid private account revision.');
    return {revision:data.revision,document:decodeAccount(JSON.stringify(data.document),session.user.id)};
  }
  return {
    read:(session,guard)=>request(session,guard,'GET'),
    write:(session,guard,expectedRevision,document)=>request(session,guard,'PUT',{expectedRevision,document}),
    async initialize(session,guard,localSeed) {
      const remote=await request(session,guard,'GET');
      if(remote)return remote.document;
      const document=await localSeed();
      check(session,guard);
      // First writer wins. Existing device records are never silently merged or overwritten.
      return (await request(session,guard,'PUT',{expectedRevision:null,document})).document;
    },
    async transact(session,guard,mutate) {
      const current=await request(session,guard,'GET');
      if(!current)throw new Error('Shared account has not been initialized. Sign out and sign in again.');
      if(!mutate)return current.document;
      const next=mutate(current.document);
      if(next===current.document)return next;
      check(session,guard);
      return (await request(session,guard,'PUT',{expectedRevision:current.revision,document:next})).document;
    }
  };
}
