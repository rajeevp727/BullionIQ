import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import {mkdtemp,rm,readFile,writeFile,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {auxiliaryId} from '../apps/worker/src/cosmos-alert-store.js';
import {convertCosmosExport,convertJsonSnapshot,verifyCapsule,canonical} from './cosmos-recovery.mjs';
import {sealCosmosRecovery,openCosmosImportPlan} from './private-backup.mjs';
import {CosmosTransferGateway,exportCosmosRecovery,planCosmosImport,applyCosmosImport,exportArchive,planArchiveImport,applyArchiveImport} from './cosmos-transfer.mjs';

const sourceConfig={role:'source',endpoint:'https://fixture.documents.azure.com',database:'BullionIQ',container:'UserData',
  key:Buffer.alloc(64,19).toString('base64'),maxRu:10000,maxRequests:1000};
const targetConfig={...sourceConfig,role:'target',container:'BullionIQRecovery-fixture'};
const recoveryKey=Buffer.alloc(32,20).toString('base64');
const wrongKey=Buffer.alloc(32,21).toString('base64');
const allowed={network:true,writersStopped:true,costReviewed:true,isolatedTarget:true,apply:true};
const hash='a'.repeat(64), user='alice',other='बॉब';
const date='2026-12-05';
const ledger=(u)=>({id:u,userId:u,email:'fixture@example.test',profile:{name:'Synthetic',dob:null},targets:{gold:1.5,silver:250},
  purchases:[{id:'purchase',metal:'gold',date,weightGrams:1.125,totalPaid:15150.25}],schemaVersion:1,updatedAt:'2026-12-05T00:00:00Z',ttl:-1});
const preference=u=>({id:auxiliaryId(u,'alert-preferences'),userId:u,kind:'alert-preferences',ttl:-1,
  preferences:{gold:{enabled:true,dipPct:5},silver:{enabled:false,dipPct:5},monthlyReminder:false,emailDelivery:false},verifiedDeliveryEmail:null});
const sourceItems=()=>[ledger(user),ledger(other),preference(user)];
const clone=x=>structuredClone(x), keyOf=d=>JSON.stringify([d.userId,d.id]);
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'x-ms-request-charge':'1',...headers}});
const exportBytes=docs=>Buffer.from(JSON.stringify({version:1,partitionKey:'/userId',documents:docs}));

function fixture(config=sourceConfig,initial=[]) {
  const collection='/dbs/'+config.database+'/colls/'+config.container,items=new Map(),calls=[];
  let seq=0, scans=0, probeCount=0, pageFn, beforeCreate, beforePointRead, metadataFn, responseFn;
  const put=d=>{const stored={...clone(d),_etag:'"fixture-'+(++seq)+'"',_rid:'fixture-item-'+seq,_ts:123};items.set(keyOf(d),stored);return stored;};
  for(const d of initial)put(d);
  const responseMetadata=()=>({id:config.container,_rid:'fixture-container',partitionKey:{kind:'Hash',paths:['/userId'],version:2},uniqueKeyPolicy:{uniqueKeys:[]}});
  const fetch=async (raw,opts)=>{
    const url=new URL(raw);assert.equal(url.origin,config.endpoint);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');assert.ok(opts.signal);
    const h=opts.headers,method=opts.method,c=collection.slice(1);
    let type,link;
    if(url.pathname===collection){type='colls';link=c;}else if(url.pathname===collection+'/docs'){type='docs';link=c;}
    else{type='docs';link=url.pathname.slice(1);}
    const signed=method.toLowerCase()+'\n'+type+'\n'+link+'\n'+h['x-ms-date'].toLowerCase()+'\n\n';
    assert.equal(decodeURIComponent(h.authorization),'type=master&ver=1.0&sig='+createHmac('sha256',Buffer.from(config.key,'base64')).update(signed).digest('base64'));
    assert.equal(h['x-ms-version'],'2018-12-31');
    if(type==='docs')assert.equal(h['x-ms-consistency-level'],'Strong');
    calls.push({path:url.pathname,method,h,body:opts.body,kind:type==='colls'?'probe':h['x-ms-documentdb-isquery']==='true'?'query':method==='POST'?'create':'read'});
    if(responseFn){const r=responseFn(calls.at(-1));if(r)return r;}
    if(type==='colls'){
      probeCount++;
      return json(metadataFn?metadataFn(responseMetadata(),probeCount):responseMetadata());
    }
    if(h['x-ms-documentdb-isquery']==='true'){
      assert.equal(method,'POST');assert.equal(h['content-type'],'application/query+json');
      assert.equal(h['x-ms-documentdb-query-enablecrosspartition'],'true');assert.equal(h['x-ms-max-item-count'],'20');
      assert.deepEqual(JSON.parse(opts.body),{query:'SELECT * FROM c'});assert.equal(h['x-ms-documentdb-partitionkey'],undefined);
      const token=h['x-ms-continuation'];if(!token)scans++;
      if(pageFn){const r=pageFn(token,scans);if(r)return r;}
      const offset=token?Number(token.slice(2)):0;
      const rows=[...items.values()].slice(offset,offset+2);const next=offset+rows.length;
      return page(rows,next<items.size?'p:'+next:null);
    }
    const partition=JSON.parse(h['x-ms-documentdb-partitionkey']);assert.equal(partition.length,1);
    assert.match(h['x-ms-documentdb-partitionkey'],/^[\x00-\x7f]+$/);
    if(method==='POST'){
      assert.equal(url.pathname,collection+'/docs');assert.equal(h['x-ms-documentdb-is-upsert'],'false');
      const doc=JSON.parse(opts.body);assert.equal(doc.userId,partition[0]);assert.equal(doc.ttl,-1);
      if(beforeCreate){const r=beforeCreate(doc);if(r)return r;}
      if(items.has(keyOf(doc)))return json({},409);
      const d=put(doc);return json(d,201,{etag:d._etag});
    }
    assert.equal(method,'GET');
    const id=url.pathname.slice((collection+'/docs/').length), d=items.get(JSON.stringify([partition[0],id]));
    if(beforePointRead){const r=beforePointRead(partition[0],id,d);if(r)return r;}
    return d?json(d,200,{etag:d._etag}):json({},404);
  };
  const gateway=(allowCreate=false)=>new CosmosTransferGateway(config,{fetchImpl:fetch,allowCreate});
  return {items,calls,put,gateway,fetch,setPage:fn=>pageFn=fn,setCreate:fn=>beforeCreate=fn,setRead:fn=>beforePointRead=fn,
    setMeta:fn=>metadataFn=fn,setResponse:fn=>responseFn=fn};
}
function page(rows,token=null,headers={},count=rows.length){
  return json({Documents:rows,_count:count},200,{'x-ms-item-count':String(rows.length),...(token===null?{}:{'x-ms-continuation':token}),...headers});
}
async function captured(){const f=fixture(sourceConfig,sourceItems());return exportCosmosRecovery(f.gateway(),3,allowed);}
const creates=f=>f.calls.filter(c=>c.kind==='create').map(c=>JSON.parse(c.body));

test('complete source scans traverse every page twice, signed strong REST requests and authenticated provenance',async()=>{
  const f=fixture(sourceConfig,sourceItems());const c=await exportCosmosRecovery(f.gateway(),3,allowed),docs=verifyCapsule(c);
  assert.equal(c.capture.sourceDocuments,3);assert.equal(c.capture.fullScans,2);assert.equal(c.capture.strongReads,true);
  assert.equal(c.capture.requests,6);assert.equal(c.capture.observedRu,6);
  assert.equal(docs.length,5);assert.equal(docs.filter(d=>d.kind==='recovery-hold').length,2);
  assert.ok(f.calls.every(c=>c.kind==='query'||c.kind==='probe'));
  assert.ok(docs.every(d=>!('_etag' in d)));
  assert.equal(docs.find(d=>d.userId===other&&!d.kind).purchases[0].totalPaid,15150.25);
});
test('empty continuation page is followed rather than mistaken for complete export',async()=>{
  const f=fixture(sourceConfig,[ledger(user)]);
  f.setPage((token)=>token?page([...f.items.values()]):page([],'empty-next'));
  assert.equal((await exportCosmosRecovery(f.gateway(),1,allowed)).capture.sourceDocuments,1);
  assert.equal(f.calls.filter(c=>c.kind==='query').length,4);
});
test('invalid expected count or missing operator approval fails before any request',async()=>{
  for(const [count,options] of [[-1,allowed],[undefined,allowed],[1,{...allowed,network:false}],[1,{...allowed,writersStopped:false}],[1,{...allowed,costReviewed:false}]]){
    const f=fixture();await assert.rejects(exportCosmosRecovery(f.gateway(),count,options));assert.equal(f.calls.length,0);
  }
});
test('independent source count mismatch rejects a truncated apparently final page',async()=>{
  const f=fixture(sourceConfig,sourceItems());f.setPage(()=>page([...f.items.values()].slice(0,1)));
  await assert.rejects(exportCosmosRecovery(f.gateway(),3,allowed),/INDEPENDENT_DOCUMENT_COUNT_MISMATCH/);
});
test('repeated continuation or duplicate partition/id on different pages fails closed',async()=>{
  const f=fixture(sourceConfig,[ledger(user)]);f.setPage(()=>page([],'repeat'));
  await assert.rejects(exportCosmosRecovery(f.gateway(),1,allowed),/INVALID_OR_REPEATED_PROVIDER_CONTINUATION/);
  const g=fixture(sourceConfig,[ledger(user)]);g.setPage(token=>page([...g.items.values()],token?null:'next'));
  await assert.rejects(exportCosmosRecovery(g.gateway(),1,allowed),/DUPLICATE_OR_LIMITED_PROVIDER_DOCUMENTS/);
});
test('invalid page counts, malformed documents and missing ETags rejected before archive',async()=>{
  for(const use of [
    f=>page([...f.items.values()],null,{'x-ms-item-count':'2'}),
    f=>page([...f.items.values()],null,{},0),
    ()=>page([{id:'foreign',userId:null,_etag:'"x"'}]),
    ()=>page([{...ledger(user)}])
  ]){
    const f=fixture(sourceConfig,[ledger(user)]);f.setPage(()=>use(f));
    await assert.rejects(exportCosmosRecovery(f.gateway(),1,allowed),/PAGE_COUNT_MISMATCH|DOCUMENT_IDENTITY|ETAG_MISSING/);
  }
});
test('detects mutation between complete scans even when application values unchanged',async()=>{
  const f=fixture(sourceConfig,[ledger(user)]);
  f.setPage((_,scan)=>{if(scan===2)f.put(ledger(user));return page([...f.items.values()]);});
  await assert.rejects(exportCosmosRecovery(f.gateway(),1,allowed),/SOURCE_OR_TARGET_SCAN_CHANGED/);
});
test('refuses wrong partition, default expiry, unique key policy, missing metadata and replaced collection',async()=>{
  for(const changes of [{partitionKey:{kind:'MultiHash',paths:['/userId']}},{partitionKey:{kind:'Hash',paths:['/id']}},{defaultTtl:30},
    {uniqueKeyPolicy:{uniqueKeys:[{paths:['/email']}]}},{uniqueKeyPolicy:undefined},{_rid:undefined}]){
    const f=fixture();f.setMeta(m=>({...m,...changes}));await assert.rejects(exportCosmosRecovery(f.gateway(),0,allowed),/CONTAINER_POLICY/);assert.equal(f.calls.length,1);
  }
  const f=fixture();f.setMeta((m,n)=>({...m,_rid:n===1?'first':'second'}));
  await assert.rejects(exportCosmosRecovery(f.gateway(),0,allowed),/CONTAINER_CHANGED/);
});
test('unsafe endpoint, noncanonical URL, private credentials, names and normal UserData target forbidden',()=>{
  for(const config of [
    {...sourceConfig,endpoint:'https://attacker.invalid'},{...sourceConfig,endpoint:sourceConfig.endpoint+'/'},
    {...sourceConfig,endpoint:sourceConfig.endpoint+'/path'},{...sourceConfig,endpoint:'https://user:secret@fixture.documents.azure.com'},
    {...sourceConfig,key:'bad'},{...sourceConfig,database:'../private'},{...targetConfig,container:'UserData'},
    {...sourceConfig,maxRu:0},{...sourceConfig,maxRequests:999999}
  ])assert.throws(()=>new CosmosTransferGateway(config),/INVALID_PRIVATE_COSMOS_CONFIG|INVALID_PRIVATE_COSMOS_KEY|TARGET_MUST_BE_DEDICATED/);
});
test('throttled, strong-read refused, redirect, charge missing and network failures never retry',async()=>{
  for(const get of [
    ()=>json({},429),()=>json({},400),()=>json({},302),
    ()=>new Response('{}',{status:200}),
    ()=>{throw new Error('private endpoint fixture secret');}
  ]){
    const f=fixture();f.setResponse(c=>c.kind==='query'?get():null);
    await assert.rejects(exportCosmosRecovery(f.gateway(),0,allowed),e=>{
      assert.ok(!e.message.includes('fixture secret'));return /PROVIDER_/.test(e.message);
    });
    assert.equal(f.calls.filter(c=>c.kind==='query').length,1);
  }
});
test('request and RU ceilings stop before extra calls, last observed charge may exceed ceiling',async()=>{
  const f=fixture({...sourceConfig,maxRequests:1});
  await assert.rejects(exportCosmosRecovery(f.gateway(),0,allowed),/OPERATION_BUDGET_EXHAUSTED/);assert.equal(f.calls.length,1);
  const g=fixture({...sourceConfig,maxRu:2});g.setResponse(c=>c.kind==='query'?page([],null,{'x-ms-request-charge':'2.5'}):null);
  await assert.rejects(exportCosmosRecovery(g.gateway(),0,allowed),/OPERATION_RU_CEILING_EXCEEDED/);assert.equal(g.calls.length,2);
});
test('bounded streaming response and numeric precision loss fail safely',async()=>{
  const f=fixture();f.setResponse(c=>c.kind==='query'?new Response(new Uint8Array(5*1024*1024+1),{headers:{'x-ms-request-charge':'1'}}):null);
  await assert.rejects(exportCosmosRecovery(f.gateway(),0,allowed),/PROVIDER_RESPONSE_SIZE_LIMIT/);
  const g=fixture(sourceConfig,[ledger(user)]);g.setResponse(c=>c.kind==='query'?
    new Response(JSON.stringify({Documents:[...g.items.values()],_count:1}).replace('15150.25','15150.250000000000001'),
    {headers:{'x-ms-request-charge':'1','x-ms-item-count':'1'}}):null);
  await assert.rejects(exportCosmosRecovery(g.gateway(),1,allowed),/INVALID_OR_PRECISION_CHANGING_PROVIDER_JSON/);
});
test('source and read-only target gateway do not expose create operations',async()=>{
  for(const config of [sourceConfig,targetConfig]){
    const f=fixture(config);await assert.rejects(f.gateway().create(ledger(user)),/PROVIDER_CREATE_NOT_AUTHORIZED/);
    if(config.role==='source')await assert.rejects(f.gateway(true).create(ledger(user)),/PROVIDER_CREATE_NOT_AUTHORIZED/);
    assert.equal(f.calls.length,0);
  }
});
test('target plan read-only, exact archive/target binding, independent scan and expiry',async()=>{
  const c=await captured(),f=fixture(targetConfig),now=()=>Date.parse('2026-12-25T00:00:00Z');
  const plan=await planCosmosImport(c,hash,f.gateway(),allowed,{now});
  assert.equal(plan.documents,5);assert.equal(plan.archiveSha256,hash);assert.equal(Date.parse(plan.expiresAt)-Date.parse(plan.createdAt),900000);
  assert.equal(creates(f).length,0);assert.equal(f.calls.filter(c=>c.kind==='query').length,2);
  await assert.rejects(applyCosmosImport(c,'b'.repeat(64),plan,f.gateway(true),allowed,{now}),/IMPORT_PLAN_BINDING_MISMATCH/);
  await assert.rejects(applyCosmosImport(c,hash,plan,f.gateway(true),allowed,{now:()=>now()+900000}),/IMPORT_PLAN_EXPIRED_OR_INVALID/);
  assert.equal(creates(f).length,0);
});
test('nonempty target, including item only on later continuation or newly populated after planning, rejected',async()=>{
  const c=await captured(),f=fixture(targetConfig,[ledger(other)]);
  f.setPage(token=>token?page([...f.items.values()]):page([],'empty-next'));
  await assert.rejects(planCosmosImport(c,hash,f.gateway(),allowed),/INDEPENDENT_DOCUMENT_COUNT_MISMATCH/);
  assert.equal(creates(f).length,0);
  const g=fixture(targetConfig);const p=await planCosmosImport(c,hash,g.gateway(),allowed);
  g.put(ledger(other));
  await assert.rejects(applyCosmosImport(c,hash,p,g.gateway(true),allowed),/INDEPENDENT_DOCUMENT_COUNT_MISMATCH/);
  assert.equal(creates(g).length,0);
});
test('unbound offline Cosmos archive and same originating resource rejected before target network',async()=>{
  const f=fixture(targetConfig),legacy=convertCosmosExport(exportBytes(sourceItems()));
  await assert.rejects(planCosmosImport(legacy,hash,f.gateway(),allowed),/COSMOS_SOURCE_PROVENANCE_REQUIRED/);assert.equal(f.calls.length,0);
  const source=fixture({...targetConfig,role:'source'},sourceItems());
  const same=await exportCosmosRecovery(source.gateway(),3,allowed);
  await assert.rejects(planCosmosImport(same,hash,f.gateway(),allowed),/SOURCE_TARGET_MUST_DIFFER/);assert.equal(f.calls.length,0);
});
test('plan refuses invalid isolated approval, empty capsule and insufficient request ceiling',async()=>{
  const c=await captured(),f=fixture(targetConfig);
  await assert.rejects(planCosmosImport(c,hash,f.gateway(),{...allowed,isolatedTarget:false}),/OPERATOR_APPROVAL/);
  assert.equal(f.calls.length,0);
  const emptySource=fixture(sourceConfig);const empty=await exportCosmosRecovery(emptySource.gateway(),0,allowed);
  await assert.rejects(planCosmosImport(empty,hash,f.gateway(),allowed),/EMPTY_IMPORT_ARCHIVE/);
  const low=fixture({...targetConfig,maxRequests:10});
  await assert.rejects(planCosmosImport(c,hash,low.gateway(),allowed),/INSUFFICIENT_IMPORT_REQUEST_BUDGET/);
});
test('altered target resource, configured budget, recreated container and missing apply approval refuse all writes',async()=>{
  const c=await captured(),f=fixture(targetConfig),p=await planCosmosImport(c,hash,f.gateway(),allowed);
  await assert.rejects(applyCosmosImport(c,hash,p,f.gateway(true),{...allowed,apply:false}),/OPERATOR_APPROVAL/);
  const g=fixture({...targetConfig,container:'BullionIQRecovery-other'});await assert.rejects(applyCosmosImport(c,hash,p,g.gateway(true),allowed),/PLAN_BINDING_MISMATCH/);
  const h=fixture({...targetConfig,maxRu:20000});await assert.rejects(applyCosmosImport(c,hash,p,h.gateway(true),allowed),/PLAN_BINDING_MISMATCH/);
  f.setMeta(m=>({...m,_rid:'recreated'}));
  await assert.rejects(applyCosmosImport(c,hash,p,f.gateway(true),allowed),/IMPORT_PLAN_CONTAINER_CHANGED/);
  assert.equal(creates(f).length+creates(g).length+creates(h).length,0);
});
test('approved create-only import writes and strongly verifies every hold first, then exact final two-scan readback',async()=>{
  const c=await captured(),f=fixture(targetConfig),p=await planCosmosImport(c,hash,f.gateway(),allowed);
  const result=await applyCosmosImport(c,hash,p,f.gateway(true),allowed);
  assert.equal(result.status,'isolated_import_readback_verified');assert.equal(result.documents,5);assert.equal(result.accounts,2);
  assert.equal(result.liveDeliveryReviewRequired,true);assert.equal(result.actualCostVerified,false);assert.equal(result.deployed,false);
  assert.ok(creates(f).slice(0,2).every(d=>d.kind==='recovery-hold'));
  const firstData=f.calls.findIndex(c=>c.kind==='create'&&JSON.parse(c.body).kind!=='recovery-hold');
  assert.equal(f.calls.slice(0,firstData).filter(c=>c.kind==='read').length,2);
  assert.equal(f.items.size,5);
  await assert.rejects(applyCosmosImport(c,hash,p,f.gateway(true),allowed),/INDEPENDENT_DOCUMENT_COUNT_MISMATCH/);
  assert.equal(creates(f).length,5);
});
test('ambiguous create conflict, provider returns 200 instead of create 201, or mismatched body stops all later writes',async()=>{
  const c=await captured();
  for(const response of [()=>json({},409),()=>json({},200),d=>json({...d,_etag:'"wrong"',ttl:10},201,{etag:'"wrong"'})]){
    const f=fixture(targetConfig),p=await planCosmosImport(c,hash,f.gateway(),allowed);
    f.setCreate(response);
    await assert.rejects(applyCosmosImport(c,hash,p,f.gateway(true),allowed),/IMPORT_STOPPED_REVIEW_ISOLATED_TARGET/);
    assert.equal(creates(f).length,1);
  }
});
test('hold point-read mismatch, competing items after holds, and ambiguous write all preserve existing holds',async()=>{
  const c=await captured();
  for(const setup of [
    f=>f.setRead(()=>json({},404)),
    f=>f.setRead(()=>{f.put(ledger('unexpected'));return null;}),
    f=>f.setCreate(d=>{if(d.kind!=='recovery-hold')throw new Error('interrupted secret');return null;})
  ]){
    const f=fixture(targetConfig),p=await planCosmosImport(c,hash,f.gateway(),allowed);setup(f);
    await assert.rejects(applyCosmosImport(c,hash,p,f.gateway(true),allowed),/IMPORT_STOPPED_REVIEW_ISOLATED_TARGET/);
    assert.equal([...f.items.values()].filter(d=>d.kind==='recovery-hold').length,2);
    assert.ok(creates(f).filter(d=>d.kind!=='recovery-hold').length<=1);
    await assert.rejects(applyCosmosImport(c,hash,p,f.gateway(true),allowed),/INDEPENDENT_DOCUMENT_COUNT_MISMATCH/);
  }
});
test('final readback rejects same count but changed portfolio and no implicit rollback',async()=>{
  const c=await captured(),f=fixture(targetConfig),p=await planCosmosImport(c,hash,f.gateway(),allowed);
  // Mutate after the last write, once, on first final scan.
  let changed=false;f.setPage((token)=>{if(!token&&!changed&&f.items.size===5){
    changed=true;const item=[...f.items.values()].find(d=>!d.kind);f.put({...item,purchases:[{...item.purchases[0],totalPaid:1}]});}return null;});
  await assert.rejects(applyCosmosImport(c,hash,p,f.gateway(true),allowed),/IMPORT_STOPPED_REVIEW_ISOLATED_TARGET/);
  assert.equal(f.items.size,5);assert.equal(creates(f).length,5);
});
async function fsFixture(t){
  const root=await mkdtemp(join(tmpdir(),'bullioniq-transfer-'));t.after(()=>rm(root,{recursive:true,force:true}));
  return {root,archive:join(root,'archive.biq'),plan:join(root,'plan.biq')};
}
test('encrypted source capture and plan files are owner-only, authenticated, no raw customer data or overwrite',async t=>{
  const files=await fsFixture(t),source=fixture(sourceConfig,sourceItems()),target=fixture(targetConfig);
  const e=await exportArchive(files.archive,recoveryKey,source.gateway(),3,allowed);assert.equal(e.documents,5);
  const raw=await readFile(files.archive);assert.ok(!raw.includes('fixture@example.test'));assert.equal((await lstat(files.archive)).mode&0o077,0);
  await assert.rejects(exportArchive(files.archive,recoveryKey,source.gateway(),3,allowed),/already exists/);
  const plan=await planArchiveImport(files.archive,files.plan,recoveryKey,target.gateway(),allowed);
  assert.equal(plan.writePerformed,false);const bytes=await readFile(files.plan);assert.equal((await lstat(files.plan)).mode&0o077,0);
  assert.ok(!bytes.includes(targetConfig.endpoint));assert.equal(openCosmosImportPlan(bytes,recoveryKey).documents,5);
  const r=await applyArchiveImport(files.archive,files.plan,recoveryKey,target.gateway(true),allowed);
  assert.equal(r.documents,5);
});
test('wrong recovery key, changed encrypted plan or archive never accesses target; invalid export key no source requests',async t=>{
  const files=await fsFixture(t),source=fixture(sourceConfig,sourceItems()),target=fixture(targetConfig);
  await assert.rejects(exportArchive(files.archive,'invalid',source.gateway(),3,allowed));assert.equal(source.calls.length,0);
  await exportArchive(files.archive,recoveryKey,source.gateway(),3,allowed);
  await assert.rejects(planArchiveImport(files.archive,files.plan,wrongKey,target.gateway(),allowed),/authentication failed/);assert.equal(target.calls.length,0);
  await planArchiveImport(files.archive,files.plan,recoveryKey,target.gateway(),allowed);
  const before=target.calls.length, original=await readFile(files.plan), p=JSON.parse(original);
  const data=Buffer.from(p.ciphertext,'base64');data[0]^=1;p.ciphertext=data.toString('base64');await writeFile(files.plan,JSON.stringify(p),{mode:0o600});
  await assert.rejects(applyArchiveImport(files.archive,files.plan,recoveryKey,target.gateway(true),allowed),/authentication failed/);
  assert.equal(target.calls.length,before);
  await writeFile(files.plan,original,{mode:0o600});
  const changed=await captured();await writeFile(files.archive,sealCosmosRecovery(changed,recoveryKey),{mode:0o600});
  await assert.rejects(applyArchiveImport(files.archive,files.plan,recoveryKey,target.gateway(true),allowed),/PLAN_BINDING_MISMATCH/);
  assert.equal(target.calls.length,before);
});
test('F84 JSON-origin capsule remains importable; invalid capture provenance rejected',async()=>{
  // Use the actual F84 JSON snapshot converter, not a fabricated source label.
  const files=[user,other].map(u=>{
    const d=ledger(u);delete d.ttl;
    return {path:createHash('sha256').update(u).digest('hex').toUpperCase()+'.json',bytes:Buffer.from(JSON.stringify({...d,revision:'fixture-revision'}))};
  });
  const pref=preference(user),pr={id:user,userId:user,revision:'fixture-prefs',preferences:pref.preferences,verifiedDeliveryEmail:null};
  files.push({path:'alert-preferences/'+createHash('sha256').update(user).digest('hex').toUpperCase()+'.json',bytes:Buffer.from(JSON.stringify(pr))});
  const c=convertJsonSnapshot({files});
  assert.equal(c.source,'json-v1');assert.equal(verifyCapsule(c).length,5);
  const f=fixture(targetConfig),p=await planCosmosImport(c,hash,f.gateway(),allowed);
  assert.equal((await applyCosmosImport(c,hash,p,f.gateway(true),allowed)).documents,5);
  const capturedCapsule=await captured();capturedCapsule.capture.fullScans=1;
  assert.throws(()=>verifyCapsule(capturedCapsule),/INVALID_CAPTURE_PROVENANCE/);
});
test('CLI safety gates public CI and incomplete flags, redacts private failures',()=>{
  const path=fileURLToPath(new URL('./cosmos-transfer.mjs',import.meta.url));
  for(const ci of ['true','false']){
    const r=spawnSync(process.execPath,[path,'export','/private/PATH_SENTINEL'],{encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:ci,CI:'false',
      BULLION_COSMOS_RECOVERY_SOURCE_KEY:'SECRET_SENTINEL'}});
    assert.equal(r.status,1);assert.ok(!r.stderr.includes('PATH_SENTINEL'));assert.ok(!r.stderr.includes('SECRET_SENTINEL'));
    assert.match(r.stderr,ci==='true'?/PRIVATE_NETWORK_COMMAND_DISABLED_IN_CI/:/EXPLICIT_OPERATOR_APPROVAL_REQUIRED/);
  }
});
test('unique continuation tokens cannot keep a scan unbounded',async()=>{
  const f=fixture({...sourceConfig,maxRequests:3000});
  let n=0;f.setPage(()=>page([],'next-'+(++n)));
  await assert.rejects(exportCosmosRecovery(f.gateway(),0,allowed),/PROVIDER_SCAN_INCOMPLETE/);
  assert.equal(f.calls.filter(c=>c.kind==='query').length,2000);
});
test('export cannot publish malformed domain documents or silently drop unrecognized items',async t=>{
  const files=await fsFixture(t),f=fixture(sourceConfig,[{...ledger(user),unexpected:'invalid'}]);
  await assert.rejects(exportArchive(files.archive,recoveryKey,f.gateway(),1,allowed),/LEDGER_IDENTITY_OR_FIELDS/);
  await assert.rejects(lstat(files.archive),{code:'ENOENT'});
});
