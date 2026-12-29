import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRepositoryRecoveryKey, openRepositoryAccount } from './repository-crypto.js';
import { connectRepositoryStore } from './repository-store.js';
import { repositoryModeRequired, requireRepositoryMode } from './repository-mode.js';
import { initialAccount, changeLedger } from './account-json.js';

const marker={format:'bullioniq-repository-account-v1',repository:'rajeevp727/BullionIQ',branch:'account-data',encryptedOnly:true};
const token=['github','pat','x'.repeat(65)].join('_');
const sha=raw=>createHash('sha1').update('blob '+Buffer.byteLength(raw)+'\0').update(raw).digest('hex');
const file=(path,raw)=>({type:'file',path,sha:sha(raw),size:Buffer.byteLength(raw),encoding:'base64',content:Buffer.from(raw).toString('base64')});
const purchase={id:'p1',metal:'gold',date:'2026-12-27',weightGrams:1,totalPaid:100};
function fixture() {
  const files=new Map([['account-store.json',JSON.stringify(marker)]]),requests=[];
  let owner={id:41622249,login:'rajeevp727'}, repo={id:1474693665,full_name:'rajeevp727/BullionIQ',private:false,archived:false,fork:false};
  let loseAck=false, beforeWrite=null;
  const fetchImpl=async(url,options)=>{
    assert.equal(new URL(url).origin,'https://api.github.com');
    assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.equal(options.cache,'no-store');
    assert.equal(options.headers.Authorization,'Bearer '+token);
    requests.push({url,method:options.method,body:options.body});
    const path=new URL(url).pathname;
    if(path==='/user')return Response.json(owner);
    if(path==='/repos/rajeevp727/BullionIQ')return Response.json(repo);
    const name=path.replace('/repos/rajeevp727/BullionIQ/contents/','');
    assert.ok(name==='account-store.json'||/^accounts\/[0-9a-f]{64}\.json$/.test(name));
    if(options.method==='GET'){
      assert.equal(new URL(url).searchParams.get('ref'),'account-data');
      return files.has(name)?Response.json(file(name,files.get(name))):new Response(null,{status:404});
    }
    const b=JSON.parse(options.body);
    assert.equal(b.branch,'account-data');assert.equal(b.message,'data: update encrypted account');
    assert.doesNotMatch(options.body,/private-user|github_pat_|weightGrams|recoveryKey/);
    assert.match(name,/^accounts\//);
    if(beforeWrite){const fn=beforeWrite;beforeWrite=null;await fn();}
    const old=files.get(name);
    if((old===undefined?undefined:sha(old))!==b.sha)return new Response(null,{status:409});
    const raw=Buffer.from(b.content,'base64').toString();
    assert.deepEqual(Object.keys(JSON.parse(raw)).sort(),['ciphertext','format','iv','keyId']);
    files.set(name,raw);
    if(loseAck){loseAck=false;throw Error('transport interrupted');}
    return Response.json({content:file(name,raw)},{status:old===undefined?201:200});
  };
  return {files,requests,fetchImpl,setOwner(x){owner=x;},setRepo(x){repo=x;},loseAck(){loseAck=true;},beforeWrite(fn){beforeWrite=fn;}};
}
const connect=(f,key,guard=()=>true,accountId='private-user')=>connectRepositoryStore({accountId,token,recoveryKey:key,guard,fetchImpl:f.fetchImpl});

test('two devices synchronize CRUD with ciphertext only, explicit initialization, no reads causing commits',async()=>{
 const f=fixture(),key=createRepositoryRecoveryKey(),one=await connect(f,key),two=await connect(f,key);
 await assert.rejects(one.connect(),/No encrypted account/);
 assert.equal(f.requests.filter(r=>r.method==='PUT').length,0);
 const start=await one.create(()=>initialAccount('private-user'));
 assert.deepEqual(await two.connect(),start);
 await assert.rejects(two.create(()=>initialAccount('private-user')),/already exists/);
 const added=await one.transact(d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},d.ledger));
 const updated=await two.transact(d=>changeLedger(d,{purchaseOperation:{upsert:{...purchase,notes:'private note'}}},added.ledger));
 assert.equal((await one.transact()).ledger.purchases[0].notes,'private note');
 await assert.rejects(one.transact(d=>changeLedger(d,{purchaseOperation:{deleteId:'p1'}},added.ledger)),/changed/);
 const removed=await one.transact(d=>changeLedger(d,{purchaseOperation:{deleteId:'p1'}},updated.ledger));
 assert.deepEqual(await two.transact(),removed);
 assert.equal(removed.ledger.purchases.length,0);
 assert.equal(removed.backup.purchases.length,1);
 assert.equal(f.requests.filter(r=>r.method==='PUT').length,4);
 const raw=[...f.files.values()].at(-1);
 for(const value of ['private-user','private note','purchases',key,token])assert.ok(!raw.includes(value));
});

test('wrong key, wrong account, missing or corrupted remote file do not create or overwrite data',async()=>{
 const f=fixture(),key=createRepositoryRecoveryKey(),one=await connect(f,key);
 await one.create(()=>initialAccount('private-user'));
 const path=(await openRepositoryAccount('private-user',key)).path;
 const another=await connect(f,createRepositoryRecoveryKey());
 await assert.rejects(another.connect(),/No encrypted account/);
 await assert.rejects((await connect(f,key,()=>true,'other')).connect(),/No encrypted account/);
 f.files.set(path,'{"format":"plaintext"}');
 await assert.rejects(one.transact(()=>initialAccount('private-user')));
 f.files.delete(path);
 await assert.rejects(one.transact(()=>initialAccount('private-user')),/unavailable/);
 assert.equal(f.requests.filter(r=>r.method==='PUT').length,1);
});

test('concurrent writes conflict; lost acknowledgement never retries and verified read recovers',async()=>{
 const f=fixture(),key=createRepositoryRecoveryKey(),one=await connect(f,key),two=await connect(f,key);
 await one.create(()=>initialAccount('private-user'));
 f.beforeWrite(()=>two.transact(d=>changeLedger(d,{targets:{gold:3,silver:100}},d.ledger)));
 await assert.rejects(one.transact(d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},d.ledger)),/changed/);
 assert.equal((await one.transact()).ledger.targets.gold,3);
 f.loseAck();
 await assert.rejects(one.transact(d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},d.ledger)),/Refresh to verify/);
 assert.deepEqual((await two.transact()).ledger.purchases,[purchase]);
 assert.equal(f.requests.filter(r=>r.method==='PUT').length,4);
});

test('owner, repository identity, marker and token validated before any account write; close revokes session',async()=>{
 const f=fixture(),key=createRepositoryRecoveryKey();
 f.setOwner({id:999,login:'other'});
 await assert.rejects(connect(f,key),/owner/);
 f.setOwner({id:41622249,login:'rajeevp727'});
 f.setRepo({id:999,full_name:'rajeevp727/BullionIQ',private:false});
 await assert.rejects(connect(f,key),/identity/);
 f.setRepo({id:1474693665,full_name:'rajeevp727/BullionIQ',private:false});
 f.files.delete('account-store.json');
 await assert.rejects(connect(f,key),/unavailable/);
 f.files.set('account-store.json',JSON.stringify(marker));
 await assert.rejects(connectRepositoryStore({accountId:'private-user',token:'classic',recoveryKey:key,guard:()=>true,fetchImpl:f.fetchImpl}),/fine-grained/);
 let active=true;
 const one=await connect(f,key,()=>active);
 active=false;const count=f.requests.length;
 await assert.rejects(one.create(()=>initialAccount('private-user')),/ended/);
 assert.equal(f.requests.length,count);
 active=true;one.close();
 await assert.rejects(one.connect(),/ended/);
 assert.equal(f.requests.length,count);
 assert.equal(f.requests.filter(r=>r.method==='PUT').length,0);
});

test('only nonsecret reconnect flag persists and is isolated by account',async()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 assert.equal(await repositoryModeRequired('private-user',storage),false);
 await requireRepositoryMode('private-user',true,storage);
 assert.equal(await repositoryModeRequired('private-user',storage),true);
 assert.equal(await repositoryModeRequired('other',storage),false);
 assert.equal([...values.values()][0],'1');
 assert.ok(!JSON.stringify([...values.keys()]).includes('private-user'));
 await requireRepositoryMode('private-user',false,storage);
 assert.equal(values.size,0);
});

function setupClient(f,recoveryKey,activate,guard=()=>true) {
  return connectRepositoryStore({accountId:'private-user',token,recoveryKey,guard,activate,fetchImpl:f.fetchImpl});
}

test('failed identity, missing file and invalid initial document leave device mode unchanged',async()=>{
  const f=fixture(),key=createRepositoryRecoveryKey();
  let activations=0;
  const activate=()=>{activations++;};
  const client=await setupClient(f,key,activate);
  await assert.rejects(client.connect(),/No encrypted account/);
  await assert.rejects(client.create(()=>initialAccount('wrong')),/ownership/);
  f.setOwner({login:'other',id:1});
  await assert.rejects(setupClient(f,key,activate),/owner/);
  assert.equal(activations,0);
  assert.ok(f.requests.every(r=>r.method==='GET'));
});

test('first upload waits for durable mode selection and rechecks sign-out before sending',async()=>{
  const f=fixture(),key=createRepositoryRecoveryKey();
  const seed=()=>initialAccount('private-user');
  const blocked=await setupClient(f,key,async()=>{throw Error('storage full');});
  await assert.rejects(blocked.create(seed),/storage full/);
  let active=true;
  const signedOut=await setupClient(f,key,async()=>{active=false;},()=>active);
  await assert.rejects(signedOut.create(seed),/ended/);
  assert.ok(f.requests.every(r=>r.method==='GET'));
});

test('uncertain first upload requires reconnect and a verified read activates the second device',async()=>{
  const f=fixture(),key=createRepositoryRecoveryKey(),doc=initialAccount('private-user');
  let required=false,second=0;
  const client=await setupClient(f,key,()=>{required=true;});
  f.beforeWrite(()=>assert.equal(required,true));
  f.loseAck();
  await assert.rejects(client.create(()=>doc),/Refresh to verify/);
  assert.equal(required,true);
  const other=await setupClient(f,key,()=>{second++;});
  assert.equal(second,0);
  assert.deepEqual(await other.connect(),doc);
  assert.equal(second,1);
  assert.equal(f.requests.filter(r=>r.method==='PUT').length,1);
  const path=(await openRepositoryAccount('private-user',key)).path;
  f.files.set(path,'{}');
  await assert.rejects(other.connect());
  assert.equal(second,1);
});

test('same draft retry after lost acknowledgement reads committed purchase without duplicate PUT',async()=>{
  const f=fixture(),client=await connect(f,createRepositoryRecoveryKey());
  const original=await client.create(()=>initialAccount('private-user'));
  const submit=d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},original.ledger);
  f.loseAck();
  await assert.rejects(client.transact(submit),/Refresh/);
  const recovered=await client.transact(submit);
  assert.deepEqual(recovered.ledger.purchases,[purchase]);
  await assert.rejects(client.transact(d=>changeLedger(d,{purchaseOperation:{upsert:{...purchase,totalPaid:999}}},original.ledger)),/changed/);
  assert.equal(f.requests.filter(r=>r.method==='PUT').length,2);
});

test('reauthenticated second device restores encrypted export and rejects cross-account backup',async()=>{
  const {openBackup,sealBackup}=await import('./account-crypto.js');
  const {combineImportedAccount}=await import('./account-json.js');
  const f=fixture(),key=createRepositoryRecoveryKey(),a=await connect(f,key);
  await a.create(()=>initialAccount('private-user'));
  const added=await a.transact(d=>changeLedger(d,{purchaseOperation:{upsert:purchase}},d.ledger));
  const backup=await sealBackup(JSON.stringify(added),'private-user');
  await a.transact(d=>changeLedger(d,{purchaseOperation:{deleteId:purchase.id}},d.ledger));
  a.close();
  const b=await connect(f,key);
  assert.deepEqual((await b.connect()).ledger.purchases,[]);
  await assert.rejects(openBackup(backup.raw,'other',backup.recoveryKey));
  const plain=await openBackup(backup.raw,'private-user',backup.recoveryKey);
  const restored=await b.transact(d=>combineImportedAccount(d,plain));
  assert.deepEqual(restored.ledger.purchases,[purchase]);
  assert.deepEqual(restored.backup.purchases,[]);
});


test('profile and monthly targets are saved in encrypted repository JSON and fetched on reconnect',async()=>{
 const f=fixture(),key=createRepositoryRecoveryKey(),one=await connect(f,key);
 const start=await one.create(()=>initialAccount('private-user'));
 const patch={profile:{name:'Synthetic settings owner',dob:'2000-02-29'},targets:{gold:0,silver:225.5}};
 await one.transact(d=>changeLedger(d,patch,start.ledger));
 const two=await connect(f,key),loaded=await two.connect();
 assert.deepEqual(loaded.ledger.profile,patch.profile);assert.deepEqual(loaded.ledger.targets,patch.targets);
 const raw=[...f.files.values()].at(-1);
 assert.ok(!raw.includes(patch.profile.name)&&!raw.includes(patch.profile.dob));
});
