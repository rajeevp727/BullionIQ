import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { auxiliaryId, claimId } from '../apps/worker/src/cosmos-alert-store.js';
import { isDeliveryMailbox } from '../apps/worker/src/trisend-email.js';
import { readVerifiedJsonSnapshot, readPrivateRecoveryFile, publishPrivateRecoveryFile,
  sealCosmosRecovery, openCosmosRecovery } from './private-backup.mjs';

// Offline F84 migration and disaster-recovery format; no SDK, network, live
// resource management, secrets in arguments, or production import command.
const FORMAT = 'bullioniq-cosmos-recovery';
const KINDS = ['ledger-backup','alert-preferences','alert-preferences-backup','alert-history','delivery-claim','recovery-hold'];
const STATUSES = ['pending','simulated','cancelled','expired','delivery-uncertain','provider-accepted'];
const META = ['_rid','_self','_etag','_attachments','_ts'];
const LEDGER = ['id','userId','email','profile','targets','purchases','updatedAt','schemaVersion'];
const MAX_BYTES = 32 * 1024 * 1024, MAX_DOCUMENTS = 20000, MAX_ACCOUNTS = 1000;
const MAX_ITEM_BYTES = 1_500_000, MAX_PAIR_BYTES = 1_800_000;
class RecoveryError extends Error {}
const fail = code => { throw new RecoveryError(code); };
const check = (ok,code) => { if(!ok) fail(code); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const plain = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const string = x => typeof x === 'string' && x.trim().length > 0 && x.isWellFormed();
const bytes = x => Buffer.byteLength(JSON.stringify(x));
const exact = (x, keys) => plain(x) && Object.keys(x).every(k=>keys.includes(k));
const keyOf = d => JSON.stringify([d.userId,d.id]);
const isHash = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const date = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,10)===x;
const dateTime = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(x) && Number.isFinite(Date.parse(x));
const byKey = (a,b) => a < b ? -1 : a > b ? 1 : 0;

export function canonical(x) {
  if (x === null || typeof x === 'boolean') return JSON.stringify(x);
  if (typeof x === 'string') { check(x.isWellFormed(),'INVALID_UNICODE'); return JSON.stringify(x); }
  if (typeof x === 'number') { check(Number.isFinite(x),'INVALID_NUMBER'); return JSON.stringify(x); }
  if (Array.isArray(x)) return '['+x.map(canonical).join(',')+']';
  check(plain(x),'INVALID_JSON_VALUE');
  return '{'+Object.keys(x).sort().map(k=>canonical(k)+':'+canonical(x[k])).join(',')+'}';
}

// Reject values that would change mathematically when parsed by JavaScript.
// Decimal-equivalent spelling changes (1.0 / 1e0) are safe.
function normalizedDecimal(raw) {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(raw);
  check(m && (!m[4] || m[4].length <= 6),'UNSAFE_NUMERIC_PRECISION');
  let n=(m[2]+(m[3]??'')).replace(/^0+/,'');
  if (!n) return '0';
  const tz=n.length - n.replace(/0+$/,'').length;
  const exp=Number(m[4]??0)-(m[3]?.length??0)+tz;
  return m[1]+n.replace(/0+$/,'')+'e'+exp;
}
export function parsePrivate(raw) {
  try {
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw),(_key,value,context)=>{
      if(typeof value==='number') check(Number.isFinite(value) && typeof context?.source==='string' &&
        normalizedDecimal(context.source)===normalizedDecimal(JSON.stringify(value)), 'UNSAFE_NUMERIC_PRECISION');
      return value;
    });
  } catch (err) { if(err instanceof RecoveryError) throw err; fail('INVALID_PRIVATE_JSON'); }
}
function requireUser(user) {
  check(string(user) && user.length<=256 && !/[\/\\?#\u0000-\u001f\u007f]/.test(user) &&
    Buffer.byteLength(user)<=1023,'UNSUPPORTED_ACCOUNT_ID');
}
const envelope = (user,kind,extra={}) => ({id:auxiliaryId(user,kind),userId:user,kind,ttl:-1,...extra});
function revision(doc) { check(string(doc.revision) && doc.revision!=='new','INVALID_SOURCE_REVISION'); }
function plainLedger(doc, user) {
  check(exact(doc,LEDGER) && doc.id===user && doc.userId===user,'LEDGER_IDENTITY_OR_FIELDS');
  check(exact(doc.profile,['name','dob']) && typeof doc.profile.name==='string' &&
    doc.profile.name.length<=100 && (doc.profile.dob===undefined||doc.profile.dob===null||date(doc.profile.dob)), 'INVALID_PROFILE');
  check(exact(doc.targets,['gold','silver']) && ['gold','silver'].every(m=>typeof doc.targets[m]==='number' &&
    Number.isFinite(doc.targets[m]) && doc.targets[m]>=0 && doc.targets[m]<=100000),'INVALID_TARGETS');
  check(doc.email===undefined || string(doc.email),'INVALID_LEDGER_EMAIL');
  check(doc.updatedAt===undefined || dateTime(doc.updatedAt),'INVALID_LEDGER_TIMESTAMP');
  check(doc.schemaVersion===undefined || doc.schemaVersion===1,'UNSUPPORTED_LEDGER_VERSION');
  check(Array.isArray(doc.purchases)&&doc.purchases.length<=5000,'INVALID_PURCHASES');
  const ids=new Set();
  for(const p of doc.purchases) {
    check(plain(p)&&string(p.id)&&p.id.trim().length<=100&&!ids.has(p.id.trim())&&
      ['gold','silver'].includes(p.metal)&&date(p.date),'INVALID_PURCHASE');
    ids.add(p.id.trim());
    const decimal=(v,min,max,scale=null)=>{
      // Numeric strings accepted by the original API are preserved, not coerced.
      if(typeof v==='string' && !/^\d+(?:\.\d+)?$/.test(v)) return false;
      if(typeof v!=='number'&&typeof v!=='string')return false;
      const n=Number(v);
      if(!Number.isFinite(n)||n<min||n>max)return false;
      const precise=normalizedDecimal(typeof v==='string'?v:JSON.stringify(v));
      if(precise!==normalizedDecimal(JSON.stringify(n)))return false;
      return scale===null||precise==='0'||Number(precise.split('e')[1])>=-scale;
    };
    check(decimal(p.weightGrams,.001,100000,3)&&decimal(p.totalPaid,0,1_000_000_000),'INVALID_PURCHASE_VALUE');
  }
  return structuredClone(doc);
}
function preferences(p, email, allowLegacy=false) {
  check(exact(p,['gold','silver','monthlyReminder','emailDelivery']) && typeof p.monthlyReminder==='boolean' &&
    (typeof p.emailDelivery==='boolean'||(allowLegacy&&p.emailDelivery===undefined)) &&
    ['gold','silver'].every(m=>exact(p[m],['enabled','dipPct'])&&typeof p[m].enabled==='boolean'&&
      Number.isFinite(p[m].dipPct)&&p[m].dipPct>0&&p[m].dipPct<=100),'INVALID_PREFERENCES');
  const normalized={...structuredClone(p),emailDelivery:p.emailDelivery??false};
  check(normalized.emailDelivery ? isDeliveryMailbox(email) : email===null||email===undefined,'INVALID_DELIVERY_BINDING');
  return {preferences:normalized,verifiedDeliveryEmail:email??null};
}
function validateEvents(events) {
  check(Array.isArray(events),'INVALID_HISTORY');
  const ids=new Set();
  for(const e of events) {
    check(plain(e)&&string(e.id)&&e.id.length<=256&&!ids.has(e.id)&&STATUSES.includes(e.deliveryStatus)&&
      date(e.createdDate),'INVALID_HISTORY_EVENT');
    ids.add(e.id);
    if(e.type==='monthly-reminder')
      check(exact(e,['id','type','createdDate','deliveryStatus'])&&e.id==='monthly:'+e.createdDate.slice(0,7),'INVALID_MONTHLY_EVENT');
    else check(exact(e,['id','type','metal','observationDate','priceInrPerGram','dipPct','createdDate','deliveryStatus'])&&
      e.type==='price-dip'&&['gold','silver'].includes(e.metal)&&date(e.observationDate)&&e.observationDate<=e.createdDate&&
      e.id==='dip:'+e.metal+':'+e.observationDate&&Number.isFinite(e.priceInrPerGram)&&e.priceInrPerGram>0&&
      Number.isFinite(e.dipPct)&&e.dipPct>0&&e.dipPct<=100,'INVALID_DIP_EVENT');
  }
  return structuredClone(events);
}

function normalizeDocument(input,{allowMetadata=false}={}) {
  check(plain(input),'INVALID_DOCUMENT'); const doc=structuredClone(input);
  if(allowMetadata) for(const prop of META) delete doc[prop];
  const user=doc.userId;requireUser(user);
  if(doc.kind===undefined) {
    check(doc.ttl===undefined||doc.ttl===-1,'INVALID_TTL');
    delete doc.ttl;
    return {...plainLedger(doc,user),ttl:-1};
  }
  check(KINDS.includes(doc.kind)&&doc.ttl===-1,'INVALID_KIND_OR_TTL');
  const expected=doc.kind==='delivery-claim'?claimId(user,doc.eventId):auxiliaryId(user,doc.kind);
  check(doc.id===expected,'DOCUMENT_IDENTITY_MISMATCH');
  const base=['id','userId','kind','ttl'];
  switch(doc.kind) {
    case 'ledger-backup':
      check(exact(doc,[...base,'content']),'INVALID_BACKUP_FIELDS');
      plainLedger(doc.content,user);break;
    case 'alert-preferences':
    case 'alert-preferences-backup':
      check(exact(doc,[...base,'preferences','verifiedDeliveryEmail']),'INVALID_PREFERENCES_FIELDS');
      Object.assign(doc,preferences(doc.preferences,doc.verifiedDeliveryEmail));break;
    case 'alert-history':
      check(exact(doc,[...base,'events']),'INVALID_HISTORY_FIELDS');
      validateEvents(doc.events);break;
    case 'delivery-claim':
      check(exact(doc,[...base,'eventId','claimedAt','legacyClaimSha256'])&&string(doc.eventId)&&doc.eventId.length<=256&&
        (doc.legacyClaimSha256===undefined||isHash(doc.legacyClaimSha256))&&
        (dateTime(doc.claimedAt)||(doc.claimedAt===null&&isHash(doc.legacyClaimSha256))),'INVALID_DELIVERY_CLAIM');break;
    case 'recovery-hold':
      check(exact(doc,[...base,'reason'])&&doc.reason==='recovery-reconciliation-required','INVALID_RECOVERY_HOLD');break;
  }
  return doc;
}
function validateSet(raw,{addHolds=false,allowMetadata=false}={}) {
  check(Array.isArray(raw)&&raw.length<=MAX_DOCUMENTS,'DOCUMENT_COUNT_LIMIT');
  const map=new Map(), owners=new Map();
  function insert(d) {
    const k=keyOf(d);check(!map.has(k),'DUPLICATE_DOCUMENT');
    check(bytes(d)<=MAX_ITEM_BYTES,'ITEM_SIZE_LIMIT');
    map.set(k,d);
    if(!owners.has(d.userId)) owners.set(d.userId,new Map());
    const by=owners.get(d.userId);
    if(d.kind!=='delivery-claim') {
      const kind=d.kind??'ledger';check(!by.has(kind),'DUPLICATE_ACCOUNT_KIND');
      by.set(kind,d);
    }
    check(owners.size<=MAX_ACCOUNTS,'ACCOUNT_COUNT_LIMIT');
  }
  for(const item of raw) insert(normalizeDocument(item,{allowMetadata}));
  for(const [user,docs] of owners) {
    const ledger=docs.get('ledger'), backup=docs.get('ledger-backup');
    if(backup) {
      check(ledger,'ORPHAN_LEDGER_BACKUP');
      check(bytes(ledger)+bytes(backup)<=MAX_PAIR_BYTES,'ATOMIC_LEDGER_SIZE_LIMIT');
    }
    if(docs.has('alert-preferences-backup'))check(docs.has('alert-preferences'),'ORPHAN_PREFERENCES_BACKUP');
    for(const e of docs.get('alert-history')?.events??[]) {
      if(['delivery-uncertain','provider-accepted'].includes(e.deliveryStatus))
        check(map.has(JSON.stringify([user,claimId(user,e.id)])),'TERMINAL_EVENT_WITHOUT_CLAIM');
    }
    if(!docs.has('recovery-hold')) {
      check(addHolds,'RECOVERY_HOLD_MISSING');
      insert(envelope(user,'recovery-hold',{reason:'recovery-reconciliation-required'}));
    }
  }
  check(map.size<=MAX_DOCUMENTS,'DOCUMENT_COUNT_LIMIT');
  const result=[...map.values()].sort((a,b)=>byKey(keyOf(a),keyOf(b)));
  // Bound authenticated plaintext before allocating encryption buffers.
  check(result.reduce((n,d)=>n+bytes(d),0)<=MAX_BYTES,'TOTAL_DOCUMENT_SIZE_LIMIT');
  return result;
}

function sourceAccount(doc,path,previous=false) {
  requireUser(doc?.userId); revision(doc);
  const expected=sha(doc.userId).toUpperCase()+'.json'+(previous?'.backup':'');
  check(doc.id===doc.userId&&path.split('/').at(-1)===expected,'SOURCE_ACCOUNT_IDENTITY_MISMATCH');
}
function sourceBackup(bytes) {
  const env=parsePrivate(bytes);
  check(plain(env)&&typeof env.content==='string'&&env.sha256===sha(env.content).toUpperCase(),'SOURCE_BACKUP_CHECKSUM');
  return parsePrivate(Buffer.from(env.content));
}

export function convertJsonSnapshot(snapshot) {
  check(Array.isArray(snapshot?.files),'INVALID_JSON_SNAPSHOT');
  const raw=[], legacyClaims=new Map(), claimCandidates=new Map(), seen=new Set(), index=[];
  let sourceBytes=0;
  for(const file of snapshot.files) {
    const {path,bytes:content}=file;
    check(typeof path==='string'&&Buffer.isBuffer(content)&&!seen.has(path),'INVALID_SOURCE_FILE');
    seen.add(path); index.push([path,sha(content)]);sourceBytes+=content.length;
    check(sourceBytes<=MAX_BYTES&&seen.size<=10000,'SOURCE_SIZE_LIMIT');
    if(path==='.restore-review-required') continue; // hold recreated for every owner
    if(/^alert-claims\/[a-f0-9]{64}\.claim$/.test(path)) {
      legacyClaims.set(path.slice(13,-6),content);continue;
    }
    const previous=path.endsWith('.backup');
    if(/^(?:alert-preferences\/)?[A-F0-9]{64}\.json(?:\.backup)?$/.test(path)) {
      const doc=previous?sourceBackup(content):parsePrivate(content);
      sourceAccount(doc,path,previous);const user=doc.userId;
      if(path.startsWith('alert-preferences/')) {
        check(exact(doc,['id','userId','revision','preferences','verifiedDeliveryEmail']),'UNSUPPORTED_SOURCE_PREF_FIELDS');
        raw.push(envelope(user,previous?'alert-preferences-backup':'alert-preferences',
          preferences(doc.preferences,doc.verifiedDeliveryEmail,true)));
      } else {
        const ledger={...doc};delete ledger.revision;plainLedger(ledger,user);
        raw.push(previous?envelope(user,'ledger-backup',{content:ledger}):{...ledger,ttl:-1});
      }
    } else if(/^alert-history\/[a-f0-9]{64}\.alerts\.json$/.test(path)) {
      const doc=parsePrivate(content);const user=doc?.accountId;requireUser(user);
      check(exact(doc,['accountId','events'])&&path==='alert-history/'+sha(user)+'.alerts.json','SOURCE_HISTORY_IDENTITY_MISMATCH');
      raw.push(envelope(user,'alert-history',{events:validateEvents(doc.events)}));
      for(const e of doc.events) {
        const digest=sha(JSON.stringify([user,e.id]));
        check(!claimCandidates.has(digest),'AMBIGUOUS_LEGACY_CLAIM');
        claimCandidates.set(digest,{user,eventId:e.id});
      }
    } else fail('UNRECOGNIZED_SOURCE_FILE');
  }
  for(const [hash,body] of legacyClaims) {
    const candidate=claimCandidates.get(hash);check(candidate,'UNMATCHED_LEGACY_CLAIM');
    // Even an empty, truncated or unparseable file is evidence of an existing claim.
    let claimedAt=null;
    try {const claim=parsePrivate(body);if(claim?.version===1&&dateTime(claim.claimedAt))claimedAt=claim.claimedAt;} catch {}
    const {user,eventId}=candidate;
    raw.push({id:claimId(user,eventId),userId:user,kind:'delivery-claim',ttl:-1,eventId,claimedAt,legacyClaimSha256:sha(body)});
  }
  return makeCapsule(raw,'json-v1',sha(canonical(index.sort((a,b)=>byKey(a[0],b[0])))));
}
function parseCosmosExport(raw) {
  check(Buffer.isBuffer(raw)&&raw.length<=MAX_BYTES,'SOURCE_SIZE_LIMIT');
  const exp=parsePrivate(raw);
  check(exact(exp,['version','partitionKey','documents'])&&exp.version===1&&exp.partitionKey==='/userId'&&
    Array.isArray(exp.documents),'INVALID_EXPORT_CONTRACT');
  return exp.documents;
}
export function convertCosmosExport(raw,{capture}={}) {
  const capsule=makeCapsule(parseCosmosExport(raw),'cosmos-export-v1',sha(raw),true);
  if(capture!==undefined) {
    capsule.capture=structuredClone(capture);
    verifyCapsule(capsule);
  }
  return capsule;
}
export function verifyTargetExport(capsule,raw) {
  const expected=verifyCapsule(capsule);
  const exported=parseCosmosExport(raw);
  // A post-import target must have ALL holds and explicit no-expiration items;
  // never auto-add or normalize away missing destination state for comparison.
  check(exported.every(d=>plain(d)&&d.ttl===-1),'TARGET_TTL_MISSING_OR_INVALID');
  const actual=validateSet(exported,{allowMetadata:true});
  check(canonical(actual)===canonical(expected),'TARGET_EXPORT_MISMATCH');
  return {...report(capsule,expected),status:'offline_target_export_verified',readBackVerified:true};
}
function makeCapsule(raw,source,sourceSha256,allowMetadata=false) {
  const docs=validateSet(raw,{addHolds:true,allowMetadata});
  const records=docs.map(document=>({document,sha256:sha(canonical(document))}));
  return {format:FORMAT,version:1,source,sourceSha256,partitionKey:'/userId',createdAt:new Date().toISOString(),
    records,manifestSha256:sha(canonical(records.map(r=>[keyOf(r.document),r.sha256])))};
}
export function verifyCapsule(capsule) {
  check(exact(capsule,['format','version','source','sourceSha256','partitionKey','createdAt','records','manifestSha256','capture'])&&
    capsule.format===FORMAT&&capsule.version===1&&['cosmos-export-v1','json-v1'].includes(capsule.source)&&
    capsule.partitionKey==='/userId'&&dateTime(capsule.createdAt)&&isHash(capsule.sourceSha256)&&isHash(capsule.manifestSha256)&&
    Array.isArray(capsule.records)&&capsule.records.length<=MAX_DOCUMENTS,'INVALID_RECOVERY_MANIFEST');
  const docs=validateSet(capsule.records.map(r=>{
    check(exact(r,['document','sha256'])&&isHash(r.sha256)&&sha(canonical(r.document))===r.sha256,'DOCUMENT_CHECKSUM_MISMATCH');
    return r.document;
  }));
  check(capsule.records.every((r,i)=>canonical(r.document)===canonical(docs[i])),'MANIFEST_ORDER_OR_NORMALIZATION');
  check(sha(canonical(capsule.records.map(r=>[keyOf(r.document),r.sha256])))===capsule.manifestSha256,'MANIFEST_CHECKSUM_MISMATCH');
  if(capsule.capture!==undefined) {
    const c=capsule.capture;
    check(capsule.source==='cosmos-export-v1'&&exact(c,['resourceFingerprint','containerFingerprint','sourceDocuments','observedRu','requests','capturedAt','strongReads','fullScans'])&&
      isHash(c.resourceFingerprint)&&isHash(c.containerFingerprint)&&Number.isSafeInteger(c.sourceDocuments)&&c.sourceDocuments>=docs.length-docs.filter(d=>d.kind==='recovery-hold').length&&c.sourceDocuments<=docs.length&&
      Number.isFinite(c.observedRu)&&c.observedRu>=0&&Number.isSafeInteger(c.requests)&&c.requests>=4&&dateTime(c.capturedAt)&&
      c.strongReads===true&&c.fullScans===2,'INVALID_CAPTURE_PROVENANCE');
  }
  return docs;
}
function report(capsule,docs) {
  const counts={ledger:0, ...Object.fromEntries(KINDS.map(k=>[k,0]))};
  for(const doc of docs) counts[doc.kind??'ledger']++;
  return {status:'verified_offline',source:capsule.source,accounts:counts['recovery-hold'],documents:docs.length,counts,
    integrityVerified:true,liveDeliveryReviewRequired:true,liveCosmosVerified:false,deployed:false};
}

// Create-only import contract for a future reviewed adapter. This release has
// only an in-memory implementation: no cloud writer, deletes, retries or upserts.
export async function rehearseRecovery(capsule,gateway=new MemoryRecoveryGateway()) {
  const docs=verifyCapsule(capsule);
  const metadata=await gateway.probe();
  check(metadata?.partitionKey==='/userId'&&(metadata.defaultTtl===null||metadata.defaultTtl===-1),'INCOMPATIBLE_RECOVERY_TARGET');
  const existing=await gateway.list();
  check(Array.isArray(existing)&&existing.length===0,'RECOVERY_TARGET_NOT_EMPTY');
  // All durable delivery holds precede account data, including on partial failure.
  const order=[...docs.filter(d=>d.kind==='recovery-hold'),...docs.filter(d=>d.kind!=='recovery-hold')];
  for(const doc of order) await gateway.create(structuredClone(doc));
  const stored=validateSet(await gateway.list(),{allowMetadata:true});
  check(canonical(stored)===canonical(docs),'RECOVERY_READBACK_MISMATCH');
  return {...report(capsule,docs),status:'rehearsal_passed',target:'isolated_offline',readBackVerified:true};
}
export class MemoryRecoveryGateway {
  #items=new Map();
  async probe(){return {partitionKey:'/userId',defaultTtl:null};}
  async list(){return [...this.#items.values()].map(d=>structuredClone(d));}
  async create(doc){
    const identity=keyOf(doc);check(!this.#items.has(identity),'RECOVERY_CREATE_CONFLICT');
    this.#items.set(identity,structuredClone(doc));
  }
}
async function readCapsule(path,key) {
  const capsule=openCosmosRecovery(await readPrivateRecoveryFile(path),key);
  verifyCapsule(capsule);
  return capsule;
}
export async function createMigrationArchive(source,target,sourceKey,recoveryKey,{offline=false}={}) {
  check(offline,'OFFLINE_CONFIRMATION_REQUIRED');
  check(sourceKey!==recoveryKey,'INDEPENDENT_RECOVERY_KEY_REQUIRED');
  const capsule=convertJsonSnapshot(await readVerifiedJsonSnapshot(source,sourceKey));
  const docs=verifyCapsule(capsule);
  await publishPrivateRecoveryFile(target,sealCosmosRecovery(capsule,recoveryKey));
  return report(capsule,docs);
}
export async function createCosmosArchive(source,target,key,{offline=false}={}) {
  check(offline,'OFFLINE_CONFIRMATION_REQUIRED');
  const capsule=convertCosmosExport(await readPrivateRecoveryFile(source));
  const docs=verifyCapsule(capsule);
  await publishPrivateRecoveryFile(target,sealCosmosRecovery(capsule,key));
  return report(capsule,docs);
}
export async function verifyRecoveryArchive(path,key) {
  const capsule=await readCapsule(path,key);
  return report(capsule,verifyCapsule(capsule));
}
export async function rehearseRecoveryArchive(path,key) {
  return rehearseRecovery(await readCapsule(path,key));
}
// Explicit optional handoff for a later manual, approved import. The file is
// plaintext private data, so never create it by default or in CI. Holds are first.
export async function prepareImportFile(source,target,key,{offline=false,privatePlaintext=false}={}) {
  check(offline&&privatePlaintext,'EXPLICIT_PRIVATE_PLAINTEXT_REQUIRED');
  const capsule=await readCapsule(source,key);
  const result=await rehearseRecovery(capsule);
  const docs=verifyCapsule(capsule);
  const documents=[...docs.filter(d=>d.kind==='recovery-hold'),...docs.filter(d=>d.kind!=='recovery-hold')];
  await publishPrivateRecoveryFile(target,Buffer.from(JSON.stringify({version:1,partitionKey:'/userId',documents})));
  return {...result,status:'private_import_file_prepared',privatePlaintext:true,liveCosmosVerified:false};
}
async function main() {
  check(process.env.GITHUB_ACTIONS!=='true','PRIVATE_COMMAND_DISABLED_IN_CI');
  const [command,source,target,flag,...other]=process.argv.slice(2);
  const key=process.env.BULLION_COSMOS_RECOVERY_KEY_BASE64;
  if((command==='verify'||command==='rehearse')&&source&&!target)
    return command==='verify'?verifyRecoveryArchive(source,key):rehearseRecoveryArchive(source,key);
  if(command==='verify-target'&&source&&target&&flag==='--offline'&&!other.length)
    return verifyTargetExport(await readCapsule(source,key),await readPrivateRecoveryFile(target));
  if(command==='prepare-import'&&source&&target&&flag==='--offline'&&other.length===1&&other[0]==='--private-plaintext')
    return prepareImportFile(source,target,key,{offline:true,privatePlaintext:true});
  check(source&&target&&flag==='--offline'&&!other.length,'INVALID_RECOVERY_COMMAND');
  if(command==='migrate-json')return createMigrationArchive(source,target,process.env.BULLION_BACKUP_KEY_BASE64,key,{offline:true});
  if(command==='backup-cosmos-export')return createCosmosArchive(source,target,key,{offline:true});
  fail('INVALID_RECOVERY_COMMAND');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(await main(),null,2)); }
  catch(error) {
    // Do not print identities, paths, document content, crypto/SDK exceptions or keys.
    console.error(error instanceof RecoveryError?error.message:'Private recovery operation failed; review the archive, key and private paths');
    process.exitCode=1;
  }
}
