import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { d1AccountStore } from '../apps/sync-server/src/store.js';
import { encryptedStore } from '../apps/sync-server/src/encrypted-store.js';
import { base64,parseEncrypted,sealBackup,openBackup } from '../apps/web/src/account-crypto.js';
import { createHandler } from '../apps/sync-server/src/index.js';
import { createSyncClient } from './fixtures/retired-sync-api.mjs';
import { initialAccount,changeLedger,combineImportedAccount } from '../apps/web/src/account-json.js';
import { validatePurchase } from '../apps/web/src/purchase-ledger.js';
const keyring=(active='v1', keys={v1:base64(crypto.getRandomValues(new Uint8Array(32)))})=>JSON.stringify({active,keys});
const origin='https://zealous-glacier-0da209200.4.azurestaticapps.net';
const endpoint='https://auth.trisend.rajeevstech.in/v1/account';
const schema=readFileSync(new URL('../apps/sync-server/migrations/0001_account_json.sql',import.meta.url),'utf8');
function fixture(){
  const db=new DatabaseSync(':memory:');
  db.exec(schema);
  const adapter={
    prepare(sql){return {bind(...args){return {all:async()=>({results:db.prepare(sql).all(...args)}),run:()=>({success:true,meta:{changes:db.prepare(sql).run(...args).changes}})};}};},
    async batch(statements){db.exec('BEGIN IMMEDIATE');try{const results=statements.map(s=>s.run());db.exec('COMMIT');return results;}catch(error){db.exec('ROLLBACK');throw error;}}
  };
  const store=d1AccountStore(adapter);
  const secret=keyring();
  const protectedStore=encryptedStore(store,secret);
  const handle=createHandler({store:protectedStore,identityFetch:async (url,options)=>{
    assert.equal(url,'https://auth.trisend.rajeevstech.in/auth/me');
    const token=options.headers.Authorization;
    if(token==='Bearer expired')return new Response(null,{status:401});
    if(token==='Bearer other-app')return Response.json({id:'a',appId:'assetforge',role:'BullionIQ'});
    return Response.json({id:token==='Bearer b'?'b':'a',appId:'bullioniq',role:'BullionIQ'});
  }});
  const request=(method,token='a',body,requestOrigin=origin)=>handle(new Request(endpoint,{method,headers:{origin:requestOrigin,authorization:'Bearer '+token,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}));
  const client=createSyncClient({origin:new URL(endpoint).origin,trisendBase:'https://auth.trisend.rajeevstech.in',fetchImpl:(url,options)=>{assert.equal(url,'https://auth.trisend.rajeevstech.in/auth/account-data');return handle(new Request(endpoint,{...options,headers:{...options.headers,Origin:origin}}));}});
  return {db,store,protectedStore,secret,request,client};
}
const purchase=validatePurchase({id:'p1',date:'2026-12-05',metal:'gold',purity:'24K',weightGrams:1.234,ratePerGram:10000});
const session=id=>({accessToken:id,refreshToken:'refresh',user:{id,appId:'bullioniq',role:'BullionIQ'}});
test('two independent signed-in clients observe the same purchase create, edit and delete',async()=>{
  const {client,db}=fixture();
  const a=session('a'),b=session('a'),guard=()=>true;
  const first=await client.initialize(a,guard,()=>initialAccount('a'));
  assert.deepEqual(await client.initialize(b,guard,()=>{throw Error('must not overwrite remote')}),first);
  const added=await client.transact(a,guard,doc=>changeLedger(doc,{purchaseOperation:{upsert:purchase}},doc.ledger));
  assert.deepEqual((await client.read(b,guard)).document.ledger.purchases,[purchase]);
  const changed=await client.transact(b,guard,doc=>changeLedger(doc,{purchaseOperation:{upsert:{...purchase,notes:'edited'}}},doc.ledger));
  assert.equal((await client.read(a,guard)).document.ledger.purchases[0].notes,'edited');
  await client.transact(a,guard,doc=>changeLedger(doc,{purchaseOperation:{deleteId:purchase.id}},changed.ledger));
  assert.equal((await client.read(b,guard)).document.ledger.purchases.length,0);
  assert.equal(added.ledger.purchases.length,1);
  db.close();
});
test('unknown origin and incorrect app are rejected, account isolation is server-owned',async()=>{
  const {request,db}=fixture();
  assert.equal((await request('OPTIONS','a',undefined,'https://evil.test')).status,403);
  assert.equal((await request('GET','other-app')).status,403);
  assert.equal((await request('GET','expired')).status,401);
  assert.equal((await request('PUT','b',{expectedRevision:null,document:initialAccount('a')})).status,400);
  assert.equal((await request('PUT','a',{expectedRevision:null,document:initialAccount('a')})).status,200);
  assert.deepEqual(await (await request('GET','b')).json(),{revision:null,document:null});
  const options=await request('OPTIONS');
  assert.equal(options.status,204);
  assert.equal(options.headers.get('access-control-allow-origin'),origin);
  assert.equal(options.headers.get('cache-control'),'no-store');
  db.close();
});
test('stale CAS rejects without changing any chunks; first creation is create-only',async()=>{
  const {request,db}=fixture();
  const initial=initialAccount('a');
  const created=await (await request('PUT','a',{expectedRevision:null,document:initial})).json();
  const next=changeLedger(initial,{purchaseOperation:{upsert:purchase}},initial.ledger);
  const one=await request('PUT','a',{expectedRevision:created.revision,document:next});
  assert.equal(one.status,200);
  const stale=await request('PUT','a',{expectedRevision:created.revision,document:initial});
  assert.equal(stale.status,409);
  assert.equal((await request('PUT','a',{expectedRevision:null,document:initial})).status,409);
  assert.deepEqual((await (await request('GET')).json()).document,next);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM account_heads').get().n,1);
  assert.equal(db.prepare('SELECT COUNT(DISTINCT revision) n FROM account_parts').get().n,1);
  db.close();
});
test('large logical documents span rows without surrogate loss; rejected CAS preserves data',async()=>{
  const {store,db}=fixture();
  const text='a'.repeat(199999)+'😀'+'b'.repeat(400000);
  const first=await store.compareAndSet('key',null,text);
  assert.deepEqual(await store.read('key'),first);
  assert.ok(db.prepare('SELECT COUNT(*) n FROM account_parts').get().n>1);
  assert.equal(await store.compareAndSet('key','wrong','changed'),null);
  assert.deepEqual(await store.read('key'),first);
  const next=await store.compareAndSet('key',first.revision,'small');
  assert.deepEqual(await store.read('key'),next);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM account_parts').get().n,1);
  db.close();
});
test('an injected transaction failure rolls back the head and previous chunks',async()=>{
  const {store,db}=fixture();
  const previous=await store.compareAndSet('key',null,'previous');
  db.exec("CREATE TRIGGER reject_new BEFORE INSERT ON account_parts WHEN NEW.body='fail' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;");
  await assert.rejects(store.compareAndSet('key',previous.revision,'fail'));
  assert.deepEqual(await store.read('key'),previous);
  db.close();
});
test('client guard prevents sending changes for a replaced session',async()=>{
  const {client,db}=fixture();
  const a=session('a');
  await client.initialize(a,()=>true,()=>initialAccount('a'));
  await assert.rejects(client.transact(a,()=>false,doc=>doc),/Account changed/);
  db.close();
});
test('expired API session refreshes through the shared identity client once and retains the guard identity',async()=>{
  const {request,db}=fixture();
  let renewals=0, attempts=0;
  const current=session('expired');
  current.user.id='a';
  const client=createSyncClient({
    origin:new URL(endpoint).origin,trisendBase:'https://auth.trisend.rajeevstech.in',
    fetchImpl:async(url,options)=>{
      attempts++;
      const token=options.headers.Authorization.slice(7);
      return request(options.method,token,options.body===undefined?undefined:JSON.parse(options.body));
    },
    refresh:async()=>{renewals++;return {session:{...current,accessToken:'a',refreshToken:'new'},user:current.user};}
  });
  assert.equal(await client.read(current,()=>true),null);
  assert.equal(current.refreshToken,'new');
  assert.equal(current.accessToken,'a');
  assert.equal(renewals,1);
  assert.equal(attempts,2);
  db.close();
});
test('unavailable storage does not acknowledge the edit',async()=>{
  const handle=createHandler({store:{read:async()=>{throw Error('synthetic unavailable storage');}},identityFetch:async()=>Response.json({id:'a',appId:'bullioniq',role:'BullionIQ'})});
  const response=await handle(new Request(endpoint,{headers:{origin,authorization:'Bearer a'}}));
  assert.equal(response.status,503);
  assert.equal((await response.json()).message.includes('synthetic'),false);
});

test('real SQLite stores ciphertext; legacy migration and key rotation preserve exact data',async()=>{
  const {db,store,secret,protectedStore}=fixture();
  const raw=JSON.stringify(initialAccount('a'));
  const original=await store.compareAndSet('legacy-key',null,raw);
  const migrated=await protectedStore.read('legacy-key','a');
  assert.equal(migrated.raw,raw);assert.notEqual(migrated.revision,original.revision);
  const encrypted=await store.read('legacy-key');
  assert.ok(!encrypted.raw.includes('ledger'));
  assert.equal(parseEncrypted(encrypted.raw).keyId,'v1');
  const oldKeys=JSON.parse(secret).keys;
  const rotated=encryptedStore(store,keyring('v2',{...oldKeys,v2:base64(crypto.getRandomValues(new Uint8Array(32)))}));
  assert.equal((await rotated.read('legacy-key','a')).raw,raw);
  assert.equal(parseEncrypted((await store.read('legacy-key')).raw).keyId,'v2');
  await assert.rejects(()=>protectedStore.read('legacy-key','a'));
  db.close();
});
test('missing key and corrupted ciphertext never cause destructive updates; account swap fails',async()=>{
  const {store,protectedStore,db}=fixture();
  const raw=JSON.stringify(initialAccount('a'));
  const created=await protectedStore.compareAndSet('a-key',null,raw,'a');
  const stored=await store.read('a-key');
  const unknown=encryptedStore(store,keyring());
  await assert.rejects(()=>unknown.compareAndSet('a-key',created.revision,raw,'a'));
  assert.deepEqual(await store.read('a-key'),stored);
  await store.compareAndSet('b-key',null,stored.raw);
  await assert.rejects(()=>protectedStore.read('b-key','a'));
  const damaged=parseEncrypted(stored.raw);damaged.ciphertext=(damaged.ciphertext[0]==='A'?'B':'A')+damaged.ciphertext.slice(1);
  const bad=await store.compareAndSet('a-key',stored.revision,JSON.stringify(damaged));
  await assert.rejects(()=>protectedStore.compareAndSet('a-key',bad.revision,raw,'a'));
  assert.deepEqual(await store.read('a-key'),bad);
  assert.throws(()=>encryptedStore(store,undefined));
  db.close();
});

test('orphaned parts fail closed even during create-only CAS; another account remains available',async()=>{
  const {store,db,request}=fixture();
  const created=await (await request('PUT','a',{expectedRevision:null,document:initialAccount('a')})).json();
  const key=db.prepare('SELECT account_key FROM account_heads').get().account_key;
  const bytes=db.prepare('SELECT * FROM account_parts').all();
  db.prepare('DELETE FROM account_heads WHERE account_key=?').run(key);
  await assert.rejects(store.read(key),/head missing/);
  assert.equal(await store.compareAndSet(key,null,'replacement'),null);
  assert.equal((await request('GET')).status,503);
  assert.equal((await request('PUT','a',{expectedRevision:null,document:initialAccount('a')})).status,503);
  assert.deepEqual(db.prepare('SELECT * FROM account_parts').all(),bytes);
  assert.equal((await request('PUT','b',{expectedRevision:null,document:initialAccount('b')})).status,200);
  assert.ok(created.revision);
  db.close();
});
test('missing or malformed chunks and revision cannot be overwritten through the API',async()=>{
  const {db,request}=fixture();
  const {revision}=await (await request('PUT','a',{expectedRevision:null,document:initialAccount('a')})).json();
  db.prepare('UPDATE account_heads SET part_count=2').run();
  assert.equal((await request('GET')).status,503);
  assert.equal((await request('PUT','a',{expectedRevision:revision,document:initialAccount('a')})).status,503);
  const rows=db.prepare('SELECT * FROM account_parts').all();
  db.prepare("UPDATE account_heads SET revision='malformed',part_count=1").run();
  db.prepare("UPDATE account_parts SET revision='malformed'").run();
  assert.equal((await request('GET')).status,503);
  assert.equal(db.prepare('SELECT body FROM account_parts').get().body,rows[0].body);
  db.close();
});
test('same session serializes separate client instances, delayed polls and mutations',async()=>{
  const {request,db}=fixture();
  const s=session('a'),guard=()=>true;
  const first=await (await request('PUT','a',{expectedRevision:null,document:initialAccount('a')})).json();
  let release,started;
  const gate=new Promise(resolve=>release=resolve), entered=new Promise(resolve=>started=resolve);
  let reads=0,writes=0;
  const fetchImpl=async(url,options)=>{
    if(options.method==='GET'){reads++;if(reads===1){const snapshot=await request('GET');started();await gate;return snapshot;}}
    else writes++;
    return request(options.method,'a',options.body===undefined?undefined:JSON.parse(options.body));
  };
  const make=()=>createSyncClient({origin:new URL(endpoint).origin,trisendBase:'https://auth.trisend.rajeevstech.in',fetchImpl});
  const poll=make().read(s,guard);await entered;
  const edit=make().transact(s,guard,doc=>changeLedger(doc,{purchaseOperation:{upsert:purchase}},doc.ledger));
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(reads,1);assert.equal(writes,0);
  release();
  assert.deepEqual((await poll).document,first.document);
  assert.equal((await edit).ledger.purchases.length,1);
  assert.equal((await make().read(s,guard)).document.ledger.purchases.length,1);
  db.close();
});
test('queued mutation after sign-out never contacts storage; rejected operation does not poison queue',async()=>{
  const {request,db}=fixture();const s=session('a');let active=true,release,started,calls=0;
  const gate=new Promise(r=>release=r),entered=new Promise(r=>started=r);
  const client=createSyncClient({origin:new URL(endpoint).origin,trisendBase:'https://auth.trisend.rajeevstech.in',fetchImpl:async()=>{calls++;started();await gate;return request('GET');}});
  const poll=client.read(s,()=>active);await entered;
  const pending=client.transact(s,()=>active,()=>{throw Error('must not mutate');});
  active=false;release();
  await assert.rejects(poll,/Account changed/);
  await assert.rejects(pending,/Account changed/);
  assert.equal(calls,1);
  active=true;assert.equal(await client.read(s,()=>active),null);assert.equal(calls,2);
  db.close();
});
test('a lost response after committed write does not retry or claim the edit failed; refresh confirms it',async()=>{
  const {request,db}=fixture();const s=session('a'),guard=()=>true;
  const initial=await (await request('PUT','a',{expectedRevision:null,document:initialAccount('a')})).json();
  let writes=0;
  const client=createSyncClient({origin:new URL(endpoint).origin,trisendBase:'https://auth.trisend.rajeevstech.in',fetchImpl:async(url,options)=>{
    const response=await request(options.method,'a',options.body===undefined?undefined:JSON.parse(options.body));
    if(options.method==='PUT'){writes++;assert.equal(response.status,200);throw Error('transport interrupted');}
    return response;
  }});
  const next=changeLedger(initial.document,{purchaseOperation:{upsert:purchase}},initial.document.ledger);
  await assert.rejects(client.write(s,guard,initial.revision,next),/check whether it committed/);
  assert.equal(writes,1);
  assert.deepEqual((await client.read(s,guard)).document,next);
  db.close();
});
test('mismatched acknowledgement, reused revision, invalid JSON and 503 are uncertain, never automatically retried',async()=>{
  const doc=initialAccount('a'),revision=crypto.randomUUID();
  const cases=[
    ()=>Response.json({revision:crypto.randomUUID(),document:initialAccount('a')}),
    ()=>Response.json({revision,document:doc}),
    ()=>new Response('not-json'),
    ()=>new Response(null,{status:503}),
    ()=>Response.json({revision:crypto.randomUUID(),document:initialAccount('b')})
  ];
  for(const respond of cases){
    let writes=0;
    const client=createSyncClient({origin:new URL(endpoint).origin,trisendBase:'https://auth.trisend.rajeevstech.in',fetchImpl:async()=>{writes++;return respond();}});
    await assert.rejects(client.write(session('a'),()=>true,revision,doc),/check whether it committed/);
    assert.equal(writes,1);
  }
});
test('simultaneous first-device seeds preserve both original local sources and only one cloud winner',async()=>{
  const {request,db}=fixture();
  const a=initialAccount('a'),b=changeLedger(initialAccount('a'),{purchaseOperation:{upsert:purchase}},initialAccount('a').ledger);
  const results=await Promise.all([request('PUT','a',{expectedRevision:null,document:a}),request('PUT','a',{expectedRevision:null,document:b})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const winner=await results.find(r=>r.status===200).json();
  assert.deepEqual(await (await request('GET')).json(),winner);
  assert.equal(b.ledger.purchases.length,1);assert.equal(a.ledger.purchases.length,0);
  db.close();
});
test('two-platform stale invoice edits are refused while unrelated purchase changes survive',async()=>{
  const {client,db}=fixture(),a=session('a'),b=session('a'),guard=()=>true;
  await client.initialize(a,guard,()=>initialAccount('a'));
  const baseline=await client.transact(a,guard,doc=>changeLedger(doc,{purchaseOperation:{upsert:purchase}},doc.ledger));
  const edited=await client.transact(b,guard,doc=>changeLedger(doc,{purchaseOperation:{upsert:{...purchase,notes:'new'}}},baseline.ledger));
  await assert.rejects(client.transact(a,guard,doc=>changeLedger(doc,{purchaseOperation:{deleteId:purchase.id}},baseline.ledger)),/changed/);
  const second={...purchase,id:'p2'};
  const added=await client.transact(a,guard,doc=>changeLedger(doc,{purchaseOperation:{upsert:second}},baseline.ledger));
  assert.deepEqual(added.ledger.purchases.find(p=>p.id===purchase.id),edited.ledger.purchases[0]);
  assert.equal((await client.read(b,guard)).document.ledger.purchases.length,2);
  db.close();
});
test('encrypted portable backup transfers between independent same-account clients, enforces ownership and retains rollback',async()=>{
  const {client,db}=fixture(),a=session('a'),b=session('a'),other=session('b'),guard=()=>true;
  const first=await client.initialize(a,guard,()=>initialAccount('a'));
  const added=await client.transact(a,guard,doc=>changeLedger(doc,{purchaseOperation:{upsert:purchase}},first.ledger));
  const {raw,recoveryKey}=await sealBackup(JSON.stringify(added),'a');
  assert.ok(!raw.includes('ledger'));
  await assert.rejects(openBackup(raw,'b',recoveryKey));
  await assert.rejects(openBackup(raw,'a',base64(crypto.getRandomValues(new Uint8Array(32)))));
  const deleted=await client.transact(a,guard,doc=>changeLedger(doc,{purchaseOperation:{deleteId:purchase.id}},added.ledger));
  const plain=await openBackup(raw,'a',recoveryKey);
  const restored=await client.transact(b,guard,doc=>combineImportedAccount(doc,plain));
  assert.deepEqual(restored.ledger.purchases,[purchase]);
  assert.deepEqual(restored.backup,deleted.ledger);
  assert.deepEqual((await client.read(a,guard)).document,restored);
  await client.initialize(other,guard,()=>initialAccount('b'));
  await assert.rejects(client.transact(other,guard,doc=>combineImportedAccount(doc,plain)),/ownership/);
  assert.equal((await client.read(other,guard)).document.ledger.purchases.length,0);
  assert.ok(db.prepare('SELECT body FROM account_parts').all().every(row=>!row.body.includes('ledger')));
  db.close();
});

test('production sync can contact only the registered TriSend API, never GitHub or Workers directly',async()=>{
 const {validateSyncOrigin}=await import('./fixtures/retired-sync-api.mjs');
 const exact='https://auth.trisend.rajeevstech.in';
 assert.equal(validateSyncOrigin(exact),exact);
 for(const address of ['https://api.github.com','https://sync.example.workers.dev',exact+'/','http://auth.trisend.rajeevstech.in',exact+'.evil.test'])assert.throws(()=>validateSyncOrigin(address));
 assert.throws(()=>createSyncClient({origin:exact,trisendBase:'https://other.example.test'}));
 const client=createSyncClient({origin:exact,trisendBase:exact,fetchImpl:async(url,options)=>{
  assert.equal(url,exact+'/auth/account-data');assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.equal(options.headers.Authorization,'Bearer a');
  return Response.json({revision:null,document:null});
 }});
 assert.equal(await client.read(session('a'),()=>true),null);
});
test('oversized shared write is blocked locally before transmitting any data',async()=>{
 let calls=0;
 const client=createSyncClient({origin:'https://auth.trisend.rajeevstech.in',trisendBase:'https://auth.trisend.rajeevstech.in',fetchImpl:async()=>{calls++;throw Error('must not send');}});
 const doc=initialAccount('a');doc.ledger.profile.name='😀'.repeat(180000);
 await assert.rejects(client.write(session('a'),()=>true,null,doc),/storage limit/);
 assert.equal(calls,0);
});
