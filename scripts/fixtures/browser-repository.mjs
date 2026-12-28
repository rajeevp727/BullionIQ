// In-memory GitHub Contents API fixture, confined to the isolated browser test.
import {connectRepositoryStore} from '/apps/web/src/repository-store.js';
import {createRepositoryRecoveryKey} from '/apps/web/src/repository-crypto.js';
import {initialAccount,changeLedger} from '/apps/web/src/account-json.js';

export async function verifyRepository(purchase){
  const owner={id:41622249,login:'rajeevp727'};
  const repo='rajeevp727/BullionIQ';
  const files=new Map([['account-store.json',JSON.stringify({format:'bullioniq-repository-account-v1',repository:repo,branch:'account-data',encryptedOnly:true})]]);
  let writes=0;
  async function file(path){
    const raw=files.get(path);
    const bytes=new TextEncoder().encode('blob '+raw.length+'\0'+raw);
    const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
    return {path,type:'file',sha,size:raw.length,encoding:'base64',content:btoa(raw)};
  }
  async function fetchImpl(url,options){
    const {origin,pathname,search}=new URL(url);
    if(origin!=='https://api.github.com'||options.redirect!=='error'||options.credentials!=='omit')throw Error('request boundary');
    if(pathname==='/user')return Response.json(owner);
    if(pathname==='/repos/'+repo)return Response.json({id:1474693665,full_name:repo,private:false});
    const path=pathname.replace('/repos/'+repo+'/contents/','');
    if(options.method==='GET'&&search==='?ref=account-data')return files.has(path)?Response.json(await file(path)):new Response(null,{status:404});
    const body=JSON.parse(options.body);
    if(options.method!=='PUT'||body.branch!=='account-data'||!/^accounts\/[a-f0-9]{64}\.json$/.test(path))throw Error('write boundary');
    if(files.has(path)?body.sha!==(await file(path)).sha:body.sha!==undefined)return new Response(null,{status:409});
    const raw=atob(body.content);
    if(!JSON.parse(raw).ciphertext||raw.includes('synthetic-browser')||raw.includes('ledger'))throw Error('plaintext');
    files.set(path,raw);writes++;
    return Response.json({content:await file(path)});
  }
  const recoveryKey=createRepositoryRecoveryKey();
  const connect=()=>connectRepositoryStore({accountId:'synthetic-browser',token:['github','pat','y'.repeat(65)].join('_'),recoveryKey,guard:()=>true,fetchImpl});
  const a=await connect(),b=await connect();
  await a.create(()=>initialAccount('synthetic-browser'));
  await b.connect();
  const add=d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},{purchases:[]});
  await a.transact(add);await b.transact(add);
  const seen=await b.transact();
  if(seen.ledger.purchases.length!==1)return false;
  await b.transact(d=>changeLedger(d,{purchaseOperation:{upsert:{...purchase,notes:'updated'}}},seen.ledger));
  if((await a.transact()).ledger.purchases[0].notes!=='updated')return false;
  await a.transact(d=>changeLedger(d,{purchaseOperation:{deleteId:purchase.id}},d.ledger));
  const deleted=await b.transact();
  a.close();b.close();
  return !deleted.ledger.purchases.length && deleted.backup.purchases[0].notes==='updated' && writes===4;
}
