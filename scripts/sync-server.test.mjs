import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { d1AccountStore } from '../apps/sync-server/src/store.js';
import { encryptedStore } from '../apps/sync-server/src/encrypted-store.js';
import { base64,parseEncrypted } from '../apps/web/src/account-crypto.js';
import { createHandler } from '../apps/sync-server/src/index.js';
import { createSyncClient } from '../apps/web/src/sync-api.js';
import { initialAccount,changeLedger } from '../apps/web/src/account-json.js';
import { validatePurchase } from '../apps/web/src/purchase-ledger.js';
const keyring=(active='v1', keys={v1:base64(crypto.getRandomValues(new Uint8Array(32)))})=>JSON.stringify({active,keys});
const origin='https://zealous-glacier-0da209200.4.azurestaticapps.net';
const endpoint='https://bullioniq-sync.example.workers.dev/v1/account';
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
  const client=createSyncClient({origin:new URL(endpoint).origin,trisendBase:'https://auth.trisend.rajeevstech.in',fetchImpl:(url,options)=>handle(new Request(url,{...options,headers:{...options.headers,Origin:origin}}))});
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
