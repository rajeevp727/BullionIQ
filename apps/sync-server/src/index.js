import { decodeAccount } from '../../web/src/account-json.js';
import { encryptedStore } from './encrypted-store.js';
import { d1AccountStore, MAX_DOCUMENT_CHARS } from './store.js';

const TRISEND_ME='https://auth.trisend.rajeevstech.in/auth/me';
const MAX_BODY_BYTES=MAX_DOCUMENT_CHARS*4+2048;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowedOrigin='https://zealous-glacier-0da209200.4.azurestaticapps.net';

async function boundedBody(request) {
  const length=request.headers.get('content-length');
  if(length!==null && (!/^\d+$/.test(length) || Number(length)>MAX_BODY_BYTES))throw new Error('Invalid request length.');
  if(!request.body)throw new Error('Missing request body.');
  const reader=request.body.getReader();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,text='';
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>MAX_BODY_BYTES)throw new Error('Request too large.');
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } catch(error) { await reader.cancel().catch(()=>{}); throw error; }
  finally {reader.releaseLock();}
}
async function keyFor(id) {
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('bullioniq:'+id));
  return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export function createHandler({store,identityFetch=fetch,origin=allowedOrigin}) {
  return async function handle(request) {
    const browserOrigin=request.headers.get('origin');
    const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
    if(browserOrigin===origin)headers['Access-Control-Allow-Origin']=origin;
    const respond=(status,value)=>new Response(JSON.stringify(value),{status,headers});
    if(browserOrigin!==origin)return respond(403,{message:'Origin not allowed.'});
    if(new URL(request.url).pathname!=='/v1/account' || new URL(request.url).search) return respond(404,{message:'Not found.'});
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers:{...headers,'Access-Control-Allow-Methods':'GET, PUT, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600'}});
    if(!['GET','PUT'].includes(request.method))return respond(405,{message:'Method not allowed.'});
    const authorization=request.headers.get('authorization')||'';
    if(!/^Bearer [^\s]{1,8192}$/.test(authorization))return respond(401,{message:'Sign in with TriSend.'});
    let user;
    try {
      const response=await identityFetch(TRISEND_ME,{headers:{Authorization:authorization},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
      if(response.status===401 || response.status===403)return respond(401,{message:'TriSend session expired.'});
      if(!response.ok)return respond(503,{message:'TriSend identity service unavailable.'});
      user=await response.json();
    } catch {return respond(503,{message:'TriSend identity service unavailable.'});}
    if(typeof user?.id!=='string'||!user.id.trim()||user.id.length>512||user.appId!=='bullioniq'||user.role!=='BullionIQ')
      return respond(403,{message:'Invalid BullionIQ identity.'});
    try {
      const key=await keyFor(user.id);
      if(request.method==='GET'){
        const existing=await store.read(key,user.id);
        return respond(200,existing?{revision:existing.revision,document:decodeAccount(existing.raw,user.id)}:{revision:null,document:null});
      }
      if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||''))return respond(415,{message:'JSON required.'});
      let expectedRevision,raw,document;
      try {
        const body=await boundedBody(request);
        expectedRevision=body.expectedRevision;
        if(expectedRevision!==null && (typeof expectedRevision!=='string'||!uuid.test(expectedRevision)))throw new Error('Invalid revision.');
        raw=JSON.stringify(body.document);
        document=decodeAccount(raw,user.id);
        raw=JSON.stringify(document);
        if(raw.length>MAX_DOCUMENT_CHARS)throw new Error('Document too large.');
      } catch {return respond(400,{message:'Invalid account JSON, ownership or revision. No changes were saved.'});}
      const result=await store.compareAndSet(key,expectedRevision,raw,user.id);
      if(!result)return respond(409,{message:'Account changed on another device. Reload before retrying.'});
      return respond(200,{revision:result.revision,document});
    } catch {return respond(503,{message:'Private account storage unavailable. Retry after checking your account.'});}
  };
}
export default {
  fetch(request,env) {
    try {
      return createHandler({store:encryptedStore(d1AccountStore(env.ACCOUNTS),env.BULLIONIQ_ENCRYPTION_KEYRING)})(request);
    } catch {return new Response(JSON.stringify({message:'Private storage encryption unavailable.'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
  }
};
