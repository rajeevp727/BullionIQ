import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { auxiliaryId, CosmosAlertGateway, CosmosAlertHistory, cosmosAuthorization } from './fixtures/cosmos-reference.js';
import { runConfiguredAlerts } from './fixtures/legacy-run-alerts.js';

const today = '2026-12-05';
const report = { asOfDate: today, gold: {status:'OK',signal:'BUY',asOf:today,priceInrPerGram:12000,drawdownFrom30dHighPct:-7} };
const prefs = { gold:{enabled:true,dipPct:5},silver:{enabled:false,dipPct:5},monthlyReminder:true,emailDelivery:true };
const key = Buffer.alloc(64, 23).toString('base64');
const env = { BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_STORAGE_PROVIDER:'Cosmos',BULLION_ALERT_SIMULATE:'true',
  BULLION_ALERT_EMAIL_ENABLED:'false', BULLION_COSMOS_ENDPOINT:'https://fixture.documents.azure.com', BULLION_COSMOS_KEY:key };
const liveEnv = {...env, BULLION_ALERT_SIMULATE:'false', BULLION_ALERT_EMAIL_ENABLED:'true', BULLION_COSMOS_DELIVERY_REVIEWED:'true',
  BULLION_TRISEND_MESSAGING_ORIGIN:'https://identity.example.test', BULLION_TRISEND_MESSAGING_API_KEY:'fixture-key'};
const collection = '/dbs/BullionIQ/colls/UserData';
const clone = x => structuredClone(x);
const accepted = {status:'sent',channel:'email',id:'12345678-1234-1234-1234-1234567890ab',providerMessageId:'fixture'};
const json = (value,status=200,headers={}) => new Response(JSON.stringify(value),{status,headers});

function fixture() {
  const items = new Map(), calls = [], emails = [];
  let seq = 0, pages, beforeWrite, beforeRead, beforeSend, failStrong = false, ttl = null, partitionPath = '/userId';
  const k = (user,id) => JSON.stringify([user,id]);
  const put = (user,doc) => {
    const stored = {...clone(doc),_etag:'"v'+(++seq)+'"'};
    items.set(k(user,doc.id), stored); return stored;
  };
  const preference = (user, p=prefs, email=user+'@example.test') =>
    put(user,{id:auxiliaryId(user,'alert-preferences'),userId:user,kind:'alert-preferences',ttl:-1,preferences:p,verifiedDeliveryEmail:email});
  const history = user => items.get(k(user,auxiliaryId(user,'alert-history')))?.events ?? [];
  const claims = () => [...items.values()].filter(d=>d.kind==='delivery-claim');
  const fetch = async (raw,opts) => {
    const url = new URL(raw), method=opts.method, h=opts.headers; calls.push({url,method,h,body:opts.body});
    assert.equal(opts.redirect,'error'); assert.ok(opts.signal);
    if (url.origin==='https://identity.example.test') {
      if (beforeSend) await beforeSend();
      const payload=JSON.parse(opts.body);emails.push(payload);
      return json(accepted);
    }
    assert.equal(url.origin,'https://fixture.documents.azure.com');
    let link, type;
    if (url.pathname===collection) {link=collection.slice(1);type='colls';}
    else if (url.pathname===collection+'/docs') {link=collection.slice(1);type='docs';}
    else {link=url.pathname.slice(1);type='docs';}
    const signed = method.toLowerCase()+'\n'+type+'\n'+link+'\n'+h['x-ms-date'].toLowerCase()+'\n\n';
    assert.equal(decodeURIComponent(h.authorization),'type=master&ver=1.0&sig='+createHmac('sha256',Buffer.from(key,'base64')).update(signed).digest('base64'));
    assert.equal(h['x-ms-version'],'2018-12-31');
    if (url.pathname===collection) return json({partitionKey:{paths:[partitionPath]},defaultTtl:ttl});
    if (h['x-ms-documentdb-isquery']==='true') {
      assert.equal(h['x-ms-documentdb-query-enablecrosspartition'],'true');
      assert.equal(h['content-type'],'application/query+json');
      const body=JSON.parse(opts.body); assert.deepEqual(body.parameters,[{name:'@kind',value:'alert-preferences'}]);
      if (pages) return pages(h['x-ms-continuation']);
      return json({Documents:[...items.values()].filter(d=>d.kind==='alert-preferences').map(({id,userId,kind})=>({id,userId,kind}))});
    }
    const pk=JSON.parse(h['x-ms-documentdb-partitionkey']); assert.equal(pk.length,1);
    const user=pk[0], id=url.pathname.slice((collection+'/docs/').length);
    if (method==='GET') {
      if (beforeRead) await beforeRead(user,id,h);
      if (failStrong && h['x-ms-consistency-level']==='Strong') return json({},400);
      const d=items.get(k(user,id)); return d?json(d,200,{etag:d._etag,'x-ms-session-token':'0:1'}):json({},404);
    }
    const doc=JSON.parse(opts.body); assert.equal(doc.userId,user); assert.equal(doc.ttl,-1);
    if (beforeWrite) {const result=await beforeWrite(doc,method);if(result)return result;}
    const d=items.get(k(user,doc.id));
    if (method==='POST' && d) return json({},409);
    if (method==='PUT' && (!d || d._etag!==h['if-match'] || id!==doc.id)) return json({},412);
    return json(put(user,doc),method==='POST'?201:200);
  };
  return {items,calls,emails,fetch,put,preference,history,claims,
    setPages:v=>pages=v,setBeforeWrite:v=>beforeWrite=v,setBeforeRead:v=>beforeRead=v,setBeforeSend:v=>beforeSend=v,
    setFailStrong:v=>failStrong=v,setTtl:v=>ttl=v,setPartition:v=>partitionPath=v};
}

test('fixed HMAC vector preserves resource-link case and lowercase method/date', () => {
  const date='Thu, 15 Dec 2022 12:34:56 GMT', link='dbs/Database/colls/Container';
  const expected=createHmac('sha256',Buffer.from(key,'base64')).update('post\ndocs\n'+link+'\n'+date.toLowerCase()+'\n\n').digest('base64');
  assert.equal(decodeURIComponent(cosmosAuthorization('POST','docs',link,date,Buffer.from(key,'base64'))),'type=master&ver=1.0&sig='+expected);
});
test('auxiliary ids cannot collide with the legacy ledger or each other', () => {
  const user='__bullioniq-v1-alert-preferences';
  assert.equal(auxiliaryId(user,'alert-preferences'),user+'-aux');
  assert.notEqual(auxiliaryId(user,'alert-history'),user);
  assert.throws(()=>auxiliaryId(user,'unknown'));
});
test('isolated simulations persist using real partition headers and deduplicate after restart', async () => {
  const f=fixture();f.preference('alice');f.preference('बॉब');
  assert.deepEqual(await runConfiguredAlerts(report,today,env,f.fetch),{accounts:2,created:4,simulated:4});
  assert.deepEqual(await runConfiguredAlerts(report,today,env,f.fetch),{accounts:2,created:0,simulated:0});
  assert.ok(f.history('alice').every(e=>e.deliveryStatus==='simulated'));
  assert.equal(f.history('बॉब').length,2);assert.equal(f.emails.length,0);assert.equal(f.claims().length,0);
  assert.ok(f.calls.filter(c=>c.h['x-ms-documentdb-partitionkey']).every(c=>/^[\x00-\x7f]+$/.test(c.h['x-ms-documentdb-partitionkey'])));
  assert.equal(JSON.stringify(f.history('alice')).includes('alice@example.test'),false);
});
test('pagination is complete and rejects duplicate or repeated continuation before any mutation', async () => {
  const f=fixture();f.preference('alice');f.preference('bob');
  const record=id=>({id:auxiliaryId(id,'alert-preferences'),userId:id,kind:'alert-preferences'});
  f.setPages(token=>token?json({Documents:[record('bob')]}):json({Documents:[record('alice')]},200,{'x-ms-continuation':'next'}));
  assert.equal((await runConfiguredAlerts(report,today,env,f.fetch)).accounts,2);
  const g=fixture();g.setPages(()=>json({Documents:[record('alice')]},200,{'x-ms-continuation':'next'}));
  await assert.rejects(runConfiguredAlerts(report,today,env,g.fetch),/duplicate|continuation/);
  assert.equal(g.claims().length,0);
});
test('wrong partition path and expiration default fail before querying accounts', async () => {
  for (const configure of [f=>f.setTtl(30),f=>f.setPartition('/id')]) {
    const f=fixture();configure(f);
    await assert.rejects(runConfiguredAlerts(report,today,env,f.fetch),/without default expiration/);
    assert.equal(f.calls.length,1);
  }
});
test('bad provider config, public Actions and ambiguous delivery flags fail without network', async () => {
  const never=()=>assert.fail('unexpected network');
  for (const invalid of [{...env,BULLION_COSMOS_ENDPOINT:'https://attacker.invalid'}, {...env,BULLION_COSMOS_KEY:'not-base64'},
    {...env,GITHUB_ACTIONS:'true'}, {...env,BULLION_ALERT_HISTORY_DIR:'/tmp/history'},
    {...liveEnv,BULLION_COSMOS_DELIVERY_REVIEWED:'false'}, {...env,BULLION_ALERT_SIMULATE:'false'},
    {...liveEnv,BULLION_ALERT_SIMULATE:'true'}]) await assert.rejects(runConfiguredAlerts(report,today,invalid,never));
});
test('wrong owner in query or point read fails closed', async () => {
  const f=fixture();f.setPages(()=>json({Documents:[{id:'wrong',userId:'alice',kind:'alert-preferences'}]}));
  await assert.rejects(runConfiguredAlerts(report,today,env,f.fetch),/identity/);
  const g=fixture();g.preference('alice');g.setBeforeRead((user,id)=>{if(id===auxiliaryId('alice','alert-preferences'))
    g.put(user,{id,userId:'bob',kind:'alert-preferences',preferences:prefs});});
  await assert.rejects(runConfiguredAlerts(report,today,env,g.fetch),/identity/);
});
test('live delivery requires strong preference reads and records uncertainty before sending', async () => {
  const f=fixture();f.preference('alice');
  f.setBeforeSend(()=>{assert.ok(f.history('alice').some(e=>e.deliveryStatus==='delivery-uncertain'));assert.ok(f.claims().length);});
  assert.deepEqual(await runConfiguredAlerts(report,today,liveEnv,f.fetch),{accounts:1,created:2,simulated:0,accepted:2,uncertain:0});
  assert.equal((await runConfiguredAlerts(report,today,liveEnv,f.fetch)).accepted,0);
  assert.equal(f.emails.length,2);
  assert.ok(f.calls.filter(c=>c.method==='GET' && c.url.pathname.includes('/docs/')).every(c=>c.h['x-ms-consistency-level']==='Strong'));
  assert.ok(f.claims().every(c=>c.ttl===-1 && !('recipient' in c)));
});
test('strong read refusal fails before any claim or email', async () => {
  const f=fixture();f.preference('alice');f.setFailStrong(true);
  await assert.rejects(runConfiguredAlerts(report,today,liveEnv,f.fetch),/request failed/);
  assert.equal(f.emails.length,0);assert.equal(f.claims().length,0);
});
test('existing durable claim prevents re-send after history loss', async () => {
  const f=fixture();f.preference('alice',{...prefs,monthlyReminder:false});
  const gateway = new CosmosAlertGateway({endpoint:env.BULLION_COSMOS_ENDPOINT,key,fetchImpl:f.fetch});
  await gateway.claim('alice','dip:gold:'+today);
  assert.equal((await runConfiguredAlerts(report,today,liveEnv,f.fetch)).uncertain,1);
  assert.equal(f.emails.length,0);
  assert.equal(f.history('alice')[0].deliveryStatus,'delivery-uncertain');
});
test('ambiguous provider outcome stays terminal without retry', async () => {
  const f=fixture();f.preference('alice',{...prefs,monthlyReminder:false});let attempted=0;
  f.setBeforeSend(()=>{attempted++;throw Error('simulated provider interruption');});
  assert.equal((await runConfiguredAlerts(report,today,liveEnv,f.fetch)).uncertain,1);
  assert.equal((await runConfiguredAlerts(report,today,liveEnv,f.fetch)).uncertain,0);
  assert.equal(attempted,1);
});
test('withdrawal after claim but before delivery suppresses email', async () => {
  const f=fixture();f.preference('alice',{...prefs,monthlyReminder:false});
  f.setBeforeWrite(doc=>{if(doc.kind==='delivery-claim')f.preference('alice',{...prefs,monthlyReminder:false,emailDelivery:false});});
  assert.equal((await runConfiguredAlerts(report,today,liveEnv,f.fetch)).uncertain,1);
  assert.equal(f.emails.length,0);
});
test('ETag conflict after create-only claim stops before external side effect', async () => {
  const f=fixture();f.preference('alice',{...prefs,monthlyReminder:false});
  f.setBeforeWrite((doc,method)=>doc.kind==='alert-history' && method==='PUT'?json({},412):null);
  await assert.rejects(runConfiguredAlerts(report,today,liveEnv,f.fetch),/document changed/);
  assert.equal(f.claims().length,1);assert.equal(f.emails.length,0);
  f.setBeforeWrite(null);
  assert.equal((await runConfiguredAlerts(report,today,liveEnv,f.fetch)).uncertain,1);
  assert.equal(f.emails.length,0);
});
test('read and write transport rejects unsafe document kinds; no secret in failures', async () => {
  const f=fixture();const gateway=new CosmosAlertGateway({endpoint:env.BULLION_COSMOS_ENDPOINT,key,fetchImpl:f.fetch});
  await assert.rejects(gateway.read('alice','../other','alert-history'),/kind/);
  await assert.rejects(gateway.write({userId:'alice',kind:'alert-preferences',id:auxiliaryId('alice','alert-preferences')}),/write kind/);
  assert.equal(f.calls.length,0);
});
test('persisted recovery hold blocks every live account before mutations even with operator env approval', async () => {
  const f=fixture();f.preference('alice');f.preference('bob');
  f.put('bob',{id:auxiliaryId('bob','recovery-hold'),userId:'bob',kind:'recovery-hold',ttl:-1,reason:'recovery-reconciliation-required'});
  await assert.rejects(runConfiguredAlerts(report,today,liveEnv,f.fetch),/recovery requires claim and consent reconciliation/);
  assert.equal(f.emails.length,0);assert.equal(f.claims().length,0);
  assert.equal(f.history('alice').length,0);assert.equal(f.history('bob').length,0);
});
test('recovery hold still permits simulation without touching delivery claims', async () => {
  const f=fixture();f.preference('alice');
  f.put('alice',{id:auxiliaryId('alice','recovery-hold'),userId:'alice',kind:'recovery-hold',ttl:-1,reason:'recovery-reconciliation-required'});
  assert.deepEqual(await runConfiguredAlerts(report,today,env,f.fetch),{accounts:1,created:2,simulated:2});
  assert.equal(f.emails.length,0);assert.equal(f.claims().length,0);
});
test('hold arriving between claim and send leaves uncertainty without any provider call', async () => {
  const f=fixture();f.preference('alice',{...prefs,monthlyReminder:false});
  f.setBeforeWrite(doc=>{if(doc.kind==='delivery-claim')f.put('alice',{id:auxiliaryId('alice','recovery-hold'),
    userId:'alice',kind:'recovery-hold',ttl:-1,reason:'recovery-reconciliation-required'});});
  await assert.rejects(runConfiguredAlerts(report,today,liveEnv,f.fetch),/recovery requires claim and consent reconciliation/);
  assert.equal(f.emails.length,0);assert.equal(f.claims().length,1);
  assert.equal(f.history('alice')[0].deliveryStatus,'delivery-uncertain');
});
test('malformed recovery hold identity fails closed before real email', async () => {
  const f=fixture();f.preference('alice');
  f.put('alice',{id:auxiliaryId('alice','recovery-hold'),userId:'bob',kind:'recovery-hold',ttl:-1});
  await assert.rejects(runConfiguredAlerts(report,today,liveEnv,f.fetch),/identity/);
  assert.equal(f.emails.length,0);assert.equal(f.claims().length,0);
});
