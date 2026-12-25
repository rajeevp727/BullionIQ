import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cosmosAuthorization } from '../apps/worker/src/cosmos-alert-store.js';
import { canonical, parsePrivate, convertCosmosExport, verifyCapsule, verifyTargetExport } from './cosmos-recovery.mjs';
import { readPrivateRecoveryFile, requirePrivateRecoveryDestination, publishPrivateRecoveryFile,
  sealCosmosRecovery, openCosmosRecovery, sealCosmosImportPlan, openCosmosImportPlan } from './private-backup.mjs';

// Private operator tool only. No resource management, automatic retries, deletes,
// updates, upserts, email, deployment, or public workflow access.
const MAX_DOCUMENTS=20000, MAX_PAGES=2000, PAGE_ITEMS=20, MAX_RESPONSE=5*1024*1024;
const MAX_EXPORT=32*1024*1024, MAX_ITEM=1_500_000, MAX_REQUESTS=30000, MAX_RU=1_000_000;
const MAX_DURATION=30*60*1000, PLAN_TTL=15*60*1000;
const META=['_rid','_self','_etag','_attachments','_ts'];
const sha=x=>createHash('sha256').update(x).digest('hex');
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const str=x=>typeof x==='string'&&x.trim().length>0&&x.isWellFormed();
const safeName=x=>typeof x==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/.test(x)&&!x.endsWith('.');
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const identity=d=>JSON.stringify([d.userId,d.id]);
const byKey=(a,b)=>a<b?-1:a>b?1:0;
const withoutMetadata=d=>Object.fromEntries(Object.entries(d).filter(([k])=>!META.includes(k)));
const ordered=docs=>[...docs].sort((a,b)=>byKey(identity(a),identity(b)));
const normalized=docs=>canonical(ordered(docs).map(withoutMetadata));
const exportBytes=docs=>Buffer.from(JSON.stringify({version:1,partitionKey:'/userId',documents:docs}));
class TransferError extends Error {}
const fail=code=>{throw new TransferError(code);};
const check=(ok,code)=>{if(!ok)fail(code);};
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const decimalHeader=x=>typeof x==='string'&&/^\d+(?:\.\d+)?$/.test(x)&&Number.isFinite(Number(x));
const validTag=x=>str(x)&&x.length<=256&&!/[\r\n]/.test(x)&&x!=='*';
function requireIdentity(d) {
  check(plain(d)&&str(d.id)&&str(d.userId)&&d.id.length<=1023&&d.userId.length<=256&&
    !/[\/\\?#\u0000-\u001f\u007f]/.test(d.id)&&!/[\/\\?#\u0000-\u001f\u007f]/.test(d.userId)&&
    Buffer.byteLength(d.id)<=1023&&Buffer.byteLength(d.userId)<=1023,'INVALID_PROVIDER_DOCUMENT_IDENTITY');
}
function privateConfig({endpoint,key,database,container,role,maxRu,maxRequests}) {
  let url;
  try {url=new URL(endpoint);} catch {fail('INVALID_PRIVATE_COSMOS_CONFIG');}
  check(['source','target'].includes(role)&&typeof endpoint==='string'&&url.origin===endpoint&&
    url.protocol==='https:'&&url.username===''&&url.password===''&&url.pathname==='/'&&!url.search&&!url.hash&&
    /^[a-z0-9-]+\.documents\.azure\.com$/.test(url.hostname)&&!url.port&&safeName(database)&&safeName(container)&&
    typeof key==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(key)&&integer(maxRu,1,MAX_RU)&&integer(maxRequests,1,MAX_REQUESTS),
    'INVALID_PRIVATE_COSMOS_CONFIG');
  const secret=Buffer.from(key,'base64');
  check(secret.length>=32&&secret.length<=128&&secret.toString('base64')===key,'INVALID_PRIVATE_COSMOS_KEY');
  // A normal UserData container can NEVER be an import target, even if empty.
  if(role==='target')check(/^BullionIQRecovery-[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(container),'TARGET_MUST_BE_DEDICATED_RECOVERY_CONTAINER');
  return {origin:url.origin,secret,database,container,role,maxRu,maxRequests};
}
async function readBounded(response) {
  const length=response.headers.get('content-length');
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_RESPONSE)) {
    await response.body?.cancel();fail('PROVIDER_RESPONSE_SIZE_LIMIT');
  }
  check(response.body?.getReader,'MISSING_PROVIDER_BODY');
  const reader=response.body.getReader(),chunks=[];
  let size=0;
  try {
    while(true) {
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>MAX_RESPONSE){await reader.cancel();fail('PROVIDER_RESPONSE_SIZE_LIMIT');}
      chunks.push(Buffer.from(value));
    }
    try { return parsePrivate(Buffer.concat(chunks,size)); }
    catch { fail('INVALID_OR_PRECISION_CHANGING_PROVIDER_JSON'); }
  } catch (error) {
    if(error instanceof TransferError)throw error;
    fail('PROVIDER_RESPONSE_INTERRUPTED');
  } finally { reader.releaseLock(); }
}
export class CosmosTransferGateway {
  #config;#collection;#fetch;#allowCreate;#ru=0;#requests=0;#start=Date.now();
  constructor(config,{fetchImpl=globalThis.fetch,allowCreate=false}={}) {
    this.#config=privateConfig(config);
    this.#collection='dbs/'+this.#config.database+'/colls/'+this.#config.container;
    this.#fetch=fetchImpl;
    this.#allowCreate=this.#config.role==='target'&&allowCreate===true;
  }
  get role(){return this.#config.role;}
  get resourceFingerprint(){return sha(canonical([this.#config.origin,this.#config.database,this.#config.container]));}
  get limits(){return {maxRu:this.#config.maxRu,maxRequests:this.#config.maxRequests};}
  get usage(){return {observedRu:Number(this.#ru.toFixed(6)),requests:this.#requests};}
  async #request(method,type,link,path,{partition,body,query=false,continuation,expected=200}={}) {
    check(this.#requests<this.#config.maxRequests&&this.#ru<this.#config.maxRu&&Date.now()-this.#start<MAX_DURATION,'OPERATION_BUDGET_EXHAUSTED');
    const date=new Date().toUTCString();
    const headers={'x-ms-date':date,'x-ms-version':'2018-12-31',
      authorization:cosmosAuthorization(method,type,link,date,this.#config.secret),accept:'application/json'};
    if(type==='docs')headers['x-ms-consistency-level']='Strong';
    if(partition!==undefined)headers['x-ms-documentdb-partitionkey']=JSON.stringify([partition]).replace(/[^\x00-\x7f]/g,
      c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
    if(query) {
      headers['content-type']='application/query+json';
      headers['x-ms-documentdb-isquery']='true';
      headers['x-ms-documentdb-query-enablecrosspartition']='true';
      headers['x-ms-max-item-count']=String(PAGE_ITEMS);
      if(continuation!==undefined)headers['x-ms-continuation']=continuation;
    } else if(body!==undefined) {
      headers['content-type']='application/json';
      headers['x-ms-documentdb-is-upsert']='false';
    }
    const payload=body===undefined?undefined:JSON.stringify(body);
    check(payload===undefined||Buffer.byteLength(payload)<=MAX_ITEM,'PROVIDER_ITEM_SIZE_LIMIT');
    this.#requests++;
    let response;
    try {
      response=await this.#fetch(this.#config.origin+'/'+path,{method,headers, ...(payload!==undefined?{body:payload}:{}),
        redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
    } catch { fail('PROVIDER_REQUEST_UNCERTAIN'); }
    const charge=response.headers.get('x-ms-request-charge');
    // A charge can only be measured AFTER a call; the last request may exceed
    // the reviewed ceiling. Never translate RU estimates into cost assurance.
    if(!decimalHeader(charge)||Number(charge)<0) {await response.body?.cancel();fail('MISSING_PROVIDER_REQUEST_CHARGE');}
    this.#ru+=Number(charge);
    if(!Number.isFinite(this.#ru)||this.#ru>this.#config.maxRu){await response.body?.cancel();fail('OPERATION_RU_CEILING_EXCEEDED');}
    if(response.status!==expected) {
      await response.body?.cancel();
      if(response.status===409||response.status===412)fail('PROVIDER_CREATE_CONFLICT');
      if(response.status===429)fail('PROVIDER_THROTTLED');
      fail('PROVIDER_REQUEST_REJECTED');
    }
    return {doc:await readBounded(response),headers:response.headers};
  }
  async probe() {
    const r=await this.#request('GET','colls',this.#collection,this.#collection);
    const d=r.doc;
    check(plain(d)&&d.id===this.#config.container&&str(d._rid)&&d._rid.length<=256&&
      d.partitionKey?.kind==='Hash'&&Array.isArray(d.partitionKey.paths)&&d.partitionKey.paths.length===1&&d.partitionKey.paths[0]==='/userId'&&
      [undefined,null,-1].includes(d.defaultTtl)&&Array.isArray(d.uniqueKeyPolicy?.uniqueKeys)&&d.uniqueKeyPolicy.uniqueKeys.length===0,
      'INCOMPATIBLE_OR_UNVERIFIED_CONTAINER_POLICY');
    return {partitionKey:'/userId',defaultTtl:d.defaultTtl??null,
      containerFingerprint:sha(canonical([this.resourceFingerprint,d._rid,d.partitionKey,d.defaultTtl??null,d.uniqueKeyPolicy]))};
  }
  async scan() {
    const docs=[], seenIds=new Set(), seenTokens=new Set();
    let continuation, size=0;
    for(let page=0;page<MAX_PAGES;page++) {
      const r=await this.#request('POST','docs',this.#collection,this.#collection+'/docs',
        {query:true,continuation,body:{query:'SELECT * FROM c'}});
      const raw=r.doc, count=r.headers.get('x-ms-item-count');
      check(plain(raw)&&Array.isArray(raw.Documents)&&raw.Documents.length<=PAGE_ITEMS&&
        typeof count==='string'&&/^\d+$/.test(count)&&Number(count)===raw.Documents.length&&raw._count===raw.Documents.length,
        'PROVIDER_PAGE_COUNT_MISMATCH');
      for(const d of raw.Documents) {
        requireIdentity(d);check(validTag(d._etag),'PROVIDER_DOCUMENT_ETAG_MISSING');
        const k=identity(d);check(!seenIds.has(k)&&docs.length<MAX_DOCUMENTS,'DUPLICATE_OR_LIMITED_PROVIDER_DOCUMENTS');
        const n=Buffer.byteLength(JSON.stringify(d));
        check(n<=MAX_ITEM+8192,'PROVIDER_ITEM_SIZE_LIMIT');
        size+=n+1;check(size<=MAX_EXPORT,'PROVIDER_EXPORT_SIZE_LIMIT');
        seenIds.add(k);docs.push(d);
      }
      continuation=r.headers.get('x-ms-continuation');
      if(continuation===null||continuation==='') {
        const result=ordered(docs);check(exportBytes(result).length<=MAX_EXPORT,'PROVIDER_EXPORT_SIZE_LIMIT');return result;
      }
      check(typeof continuation==='string'&&continuation.length<=16384&&/^[\x20-\x7e]+$/.test(continuation)&&
        continuation.trim().length>0&&!seenTokens.has(continuation),'INVALID_OR_REPEATED_PROVIDER_CONTINUATION');
      seenTokens.add(continuation);
    }
    fail('PROVIDER_SCAN_INCOMPLETE');
  }
  async create(doc) {
    check(this.#allowCreate,'PROVIDER_CREATE_NOT_AUTHORIZED');
    requireIdentity(doc);check(doc.ttl===-1&&Object.keys(doc).every(k=>!META.includes(k)),'INVALID_IMPORT_DOCUMENT');
    const r=await this.#request('POST','docs',this.#collection,this.#collection+'/docs',
      {partition:doc.userId,body:doc,expected:201});
    check(plain(r.doc)&&validTag(r.headers.get('etag'))&&validTag(r.doc._etag)&&r.headers.get('etag')===r.doc._etag&&
      canonical(withoutMetadata(r.doc))===canonical(doc),'CREATE_RESPONSE_MISMATCH');
  }
  async verifyHold(doc) {
    check(this.#config.role==='target'&&doc.kind==='recovery-hold'&&/^__bullioniq-v1-recovery-hold(?:-aux)?$/.test(doc.id),'INVALID_HOLD_READ');
    requireIdentity(doc);
    const path=this.#collection+'/docs/'+doc.id;
    const r=await this.#request('GET','docs',path,path,{partition:doc.userId});
    check(plain(r.doc)&&validTag(r.headers.get('etag'))&&r.doc._etag===r.headers.get('etag')&&
      canonical(withoutMetadata(r.doc))===canonical(doc),'RECOVERY_HOLD_READBACK_MISMATCH');
  }
}
function sameContainer(first,last){check(first.containerFingerprint===last.containerFingerprint,'CONTAINER_CHANGED_DURING_OPERATION');}
async function stableScan(gateway,expectedCount) {
  const before=await gateway.probe(),first=await gateway.scan(),second=await gateway.scan(),after=await gateway.probe();
  sameContainer(before,after);
  check(first.length===expectedCount&&second.length===expectedCount,'INDEPENDENT_DOCUMENT_COUNT_MISMATCH');
  // Includes native ETags and all row fields: a concurrent rewrite is detected
  // even if application fields stayed identical. Still requires stopped writers.
  check(canonical(first)===canonical(second),'SOURCE_OR_TARGET_SCAN_CHANGED');
  return {metadata:before,docs:first};
}
function approval(options,target=false,apply=false){
  check(options?.network===true&&options.writersStopped===true&&options.costReviewed===true&&
    (!target||options.isolatedTarget===true)&&(!apply||options.apply===true),'EXPLICIT_OPERATOR_APPROVAL_REQUIRED');
}
function noSameSource(capsule,gateway) {
  check(capsule.source!=='cosmos-export-v1'||capsule.capture!==undefined,'COSMOS_SOURCE_PROVENANCE_REQUIRED');
  if(capsule.capture)check(capsule.capture.resourceFingerprint!==gateway.resourceFingerprint,'SOURCE_TARGET_MUST_DIFFER');
}
function stats(gateway){return {...gateway.usage,ruCeiling:gateway.limits.maxRu,requestCeiling:gateway.limits.maxRequests,
  actualCostVerified:false,deployed:false};}
export async function exportCosmosRecovery(gateway,expectedCount,options) {
  approval(options);check(gateway.role==='source'&&integer(expectedCount,0,MAX_DOCUMENTS),'EXPECTED_SOURCE_COUNT_REQUIRED');
  const result=await stableScan(gateway,expectedCount);
  const capture={resourceFingerprint:gateway.resourceFingerprint,containerFingerprint:result.metadata.containerFingerprint,
    sourceDocuments:result.docs.length,...gateway.usage,capturedAt:new Date().toISOString(),strongReads:true,fullScans:2};
  return convertCosmosExport(exportBytes(result.docs),{capture});
}
const PLAN_FIELDS=['format','version','createdAt','expiresAt','archiveSha256','manifestSha256','targetResource','targetContainer','documents','maxRu','maxRequests'];
function planFor(capsule,archiveSha,target,metadata,now) {
  return {format:'bullioniq-cosmos-import-plan',version:1,createdAt:new Date(now).toISOString(),expiresAt:new Date(now+PLAN_TTL).toISOString(),
    archiveSha256:archiveSha,manifestSha256:capsule.manifestSha256,targetResource:target.resourceFingerprint,
    targetContainer:metadata.containerFingerprint,documents:capsule.records.length,...target.limits};
}
function validatePlan(plan,capsule,archiveSha,target,now) {
  check(exact(plan,PLAN_FIELDS)&&plan.format==='bullioniq-cosmos-import-plan'&&plan.version===1&&
    hash(plan.archiveSha256)&&hash(plan.manifestSha256)&&hash(plan.targetResource)&&hash(plan.targetContainer)&&
    plan.archiveSha256===archiveSha&&plan.manifestSha256===capsule.manifestSha256&&plan.targetResource===target.resourceFingerprint&&
    plan.documents===capsule.records.length&&plan.maxRu===target.limits.maxRu&&plan.maxRequests===target.limits.maxRequests,
    'IMPORT_PLAN_BINDING_MISMATCH');
  const created=Date.parse(plan.createdAt),expires=Date.parse(plan.expiresAt);
  check(Number.isFinite(created)&&Number.isFinite(expires)&&expires-created===PLAN_TTL&&Number.isFinite(now)&&created<=now&&now<expires,
    'IMPORT_PLAN_EXPIRED_OR_INVALID');
}
export async function planCosmosImport(capsule,archiveSha,target,options,{now=Date.now}={}) {
  approval(options,true);check(target.role==='target'&&hash(archiveSha),'INVALID_IMPORT_PLAN_INPUT');
  const docs=verifyCapsule(capsule);check(docs.length>0,'EMPTY_IMPORT_ARCHIVE');noSameSource(capsule,target);
  const result=await stableScan(target,0);
  // A low budget must not knowingly start a write sequence that cannot finish.
  const holds=docs.filter(d=>d.kind==='recovery-hold').length;
  check(target.limits.maxRequests>=docs.length+holds+10,'INSUFFICIENT_IMPORT_REQUEST_BUDGET');
  return planFor(capsule,archiveSha,target,result.metadata,now());
}
export async function applyCosmosImport(capsule,archiveSha,plan,target,options,{now=Date.now}={}) {
  approval(options,true,true);check(target.role==='target','INVALID_IMPORT_TARGET');
  const docs=verifyCapsule(capsule);check(docs.length>0,'EMPTY_IMPORT_ARCHIVE');noSameSource(capsule,target);
  validatePlan(plan,capsule,archiveSha,target,now());
  const empty=await stableScan(target,0);
  check(empty.metadata.containerFingerprint===plan.targetContainer,'IMPORT_PLAN_CONTAINER_CHANGED');
  validatePlan(plan,capsule,archiveSha,target,now());
  const holds=docs.filter(d=>d.kind==='recovery-hold'),rest=docs.filter(d=>d.kind!=='recovery-hold');
  let attempted=false;
  try {
    for(const hold of holds){attempted=true;await target.create(hold);}
    for(const hold of holds)await target.verifyHold(hold);
    sameContainer(empty.metadata,await target.probe());
    check(normalized(await target.scan())===normalized(holds),'TARGET_HOLD_SET_MISMATCH');
    for(const doc of rest){attempted=true;await target.create(doc);}
    const result=await stableScan(target,docs.length);
    sameContainer(empty.metadata,result.metadata);
    verifyTargetExport(capsule,exportBytes(result.docs));
    check(normalized(result.docs)===normalized(docs),'TARGET_EXACT_CONTENT_MISMATCH');
  } catch(error) {
    // Any failure after a create attempt is ambiguous. Leave the isolated target
    // and all possible holds intact; do not resume, erase or retry automatically.
    if(attempted) fail('IMPORT_STOPPED_REVIEW_ISOLATED_TARGET'+(error instanceof TransferError?': '+error.message:''));
    throw error;
  }
  return {status:'isolated_import_readback_verified',documents:docs.length,accounts:holds.length,
    strongReads:true,fullReadbackScans:2,liveDeliveryReviewRequired:true,...stats(target)};
}
async function readArchive(path,key) {
  const bytes=await readPrivateRecoveryFile(path),capsule=openCosmosRecovery(bytes,key);
  verifyCapsule(capsule);return {capsule,archiveSha:sha(bytes)};
}
export async function exportArchive(path,key,gateway,expectedCount,options) {
  approval(options);await requirePrivateRecoveryDestination(path);
  // Verify key format before any potentially metered provider request.
  sealCosmosRecovery({version:1},key);
  const capsule=await exportCosmosRecovery(gateway,expectedCount,options);
  await publishPrivateRecoveryFile(path,sealCosmosRecovery(capsule,key));
  return {status:'encrypted_cosmos_export_verified',documents:capsule.records.length,
    sourceDocuments:capsule.capture.sourceDocuments,fullScans:2,strongReads:true,...stats(gateway)};
}
export async function planArchiveImport(archivePath,planPath,key,target,options,clock) {
  approval(options,true);await requirePrivateRecoveryDestination(planPath);
  const {capsule,archiveSha}=await readArchive(archivePath,key);
  const plan=await planCosmosImport(capsule,archiveSha,target,options,clock);
  await publishPrivateRecoveryFile(planPath,sealCosmosImportPlan(plan,key));
  return {status:'isolated_import_plan_prepared',documents:plan.documents,expiresAt:plan.expiresAt,writePerformed:false,...stats(target)};
}
export async function applyArchiveImport(archivePath,planPath,key,target,options,clock) {
  approval(options,true,true);
  const {capsule,archiveSha}=await readArchive(archivePath,key);
  const plan=openCosmosImportPlan(await readPrivateRecoveryFile(planPath),key);
  return applyCosmosImport(capsule,archiveSha,plan,target,options,clock);
}
function envInt(value) {
  check(typeof value==='string'&&/^\d+$/.test(value)&&Number.isSafeInteger(Number(value)),'INVALID_OPERATOR_LIMIT_OR_COUNT');
  return Number(value);
}
function envGateway(env,role,allowCreate=false) {
  const prefix='BULLION_COSMOS_RECOVERY_'+role.toUpperCase()+'_';
  return new CosmosTransferGateway({role,endpoint:env[prefix+'ENDPOINT'],key:env[prefix+'KEY'],database:env[prefix+'DATABASE'],
    container:env[prefix+'CONTAINER'],maxRu:envInt(env.BULLION_COSMOS_RECOVERY_MAX_RU),
    maxRequests:envInt(env.BULLION_COSMOS_RECOVERY_MAX_REQUESTS)},{allowCreate});
}
function parseFlags(flags,target=false,apply=false) {
  const required=['--allow-network','--writers-stopped','--cost-reviewed',...(target?['--isolated-target']:[]),...(apply?['--apply']:[])];
  check(flags.length===required.length&&new Set(flags).size===flags.length&&required.every(f=>flags.includes(f)),'EXPLICIT_OPERATOR_APPROVAL_REQUIRED');
  return {network:true,writersStopped:true,costReviewed:true,isolatedTarget:target,apply};
}
async function main() {
  const env=process.env;
  check(env.GITHUB_ACTIONS!=='true'&&env.CI!=='true','PRIVATE_NETWORK_COMMAND_DISABLED_IN_CI');
  const [command,first,...rest]=process.argv.slice(2), key=env.BULLION_COSMOS_RECOVERY_KEY_BASE64;
  check(first,'INVALID_TRANSFER_COMMAND');
  if(command==='export') {
    const options=parseFlags(rest);
    return exportArchive(first,key,envGateway(env,'source'),envInt(env.BULLION_COSMOS_RECOVERY_EXPECTED_SOURCE_COUNT),options);
  }
  if(command==='plan-import'||command==='apply-import') {
    const [planPath,...flags]=rest;check(planPath,'INVALID_TRANSFER_COMMAND');const apply=command==='apply-import';
    const options=parseFlags(flags,true,apply), gateway=envGateway(env,'target',apply);
    return apply?applyArchiveImport(first,planPath,key,gateway,options):planArchiveImport(first,planPath,key,gateway,options);
  }
  fail('INVALID_TRANSFER_COMMAND');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try{console.log(JSON.stringify(await main(),null,2));}
  catch(error){
    // Never print paths, keys, account endpoints, response bodies, records or raw exceptions.
    console.error(error instanceof TransferError?error.message:'PRIVATE_TRANSFER_FAILED_REVIEW_CONFIGURATION_ARCHIVE_AND_ISOLATED_TARGET');
    process.exitCode=1;
  }
}
