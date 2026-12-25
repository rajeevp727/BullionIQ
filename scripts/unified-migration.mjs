import { createHash } from 'node:crypto';
import { mkdir, open, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readVerifiedJsonSnapshot, readPrivateRecoveryFile, requirePrivateRecoveryDestination,
  openCosmosRecovery } from './private-backup.mjs';
import { verifyCapsule } from './cosmos-recovery.mjs';
import { emptyAccount, filename, accountBackup, validateAccount, syncDirectory,
  MAX_BYTES, MARKER, FORMAT, verifyRoot } from '../apps/worker/src/unified-account-store.js';

// Offline only. The original authenticated archive is never modified; the marker is
// published after a complete independent readback, so an incomplete root cannot start.
const sha = value => createHash('sha256').update(value).digest('hex');
const check = (ok, code) => { if (!ok) throw new Error(code); };
const MAX_TOTAL = 32 * 1024 * 1024, MAX_ACCOUNTS = 1000;
const OWNER_FILE = /^(?:alert-preferences\/)?[A-F0-9]{64}\.json(?:\.backup)?$/;
const HISTORY = /^alert-history\/[a-f0-9]{64}\.alerts\.json$/;
const CLAIM = /^alert-claims\/[a-f0-9]{64}\.claim$/;
const utf8 = bytes => new TextDecoder('utf-8',{fatal:true}).decode(bytes);
const exactRaw = raw => {
  check(typeof JSON.rawJSON === 'function','RAW_JSON_REQUIRED');
  return JSON.parse(raw,(_key,value,ctx)=>typeof value==='number'?JSON.rawJSON(ctx.source):value);
};
const validId = id => typeof id==='string'&&id.trim()&&id.isWellFormed();
function group(map,id) {
  check(validId(id),'INVALID_ACCOUNT_ID');
  if (!map.has(id)) {
    check(map.size<MAX_ACCOUNTS,'ACCOUNT_LIMIT');
    map.set(id,{normal:emptyAccount(id),raw:emptyAccount(id),sections:new Set()});
  }
  const account=map.get(id);account.normal.recoveryHold=true;account.raw.recoveryHold=true;
  return account;
}
function put(account,section,normal,raw=normal) {
  check(!account.sections.has(section),'DUPLICATE_ACCOUNT_SECTION');
  account.sections.add(section);account.normal[section]=normal;account.raw[section]=raw;
}
function finalize(groups) {
  const entries=[];let total=0;
  for (const [id,{normal,raw}] of groups) {
    validateAccount(normal,id);
    const bytes=Buffer.from(JSON.stringify(raw));
    check(bytes.length<=MAX_BYTES,'ACCOUNT_SIZE_LIMIT');
    total+=bytes.length;check(total<=MAX_TOTAL,'TOTAL_SIZE_LIMIT');
    validateAccount(JSON.parse(utf8(bytes)),id);
    entries.push({name:filename(id),bytes,sha256:sha(bytes)});
  }
  entries.sort((a,b)=>a.name.localeCompare(b.name,'en'));
  const manifestSha256=sha(JSON.stringify(entries.map(e=>[e.name,e.sha256,e.bytes.length])));
  return {entries,manifestSha256,total};
}

// F75 snapshots already authenticate the exact file bytes and original SHA-256.
// Keep ledger/previous/preference revisions and all original numeric tokens;
// preserve partial claim bytes, including an empty file, as permanent no-retry evidence.
export function migrateLegacySnapshot(snapshot) {
  check(Array.isArray(snapshot?.files)&&snapshot.files.length<=10000,'INVALID_SNAPSHOT');
  const groups=new Map(), claimFiles=new Map(), candidates=new Map(), paths=new Set();
  let sourceBytes=0;
  for(const {path,bytes} of snapshot.files) {
    check(typeof path==='string'&&Buffer.isBuffer(bytes)&&!paths.has(path),'INVALID_SOURCE_ENTRY');
    paths.add(path);sourceBytes+=bytes.length;check(sourceBytes<=MAX_TOTAL,'SOURCE_SIZE_LIMIT');
    if(path==='.restore-review-required') continue;
    if(CLAIM.test(path)) {claimFiles.set(path.slice(13,-6),bytes);continue;}
    if(OWNER_FILE.test(path)) {
      const raw=utf8(bytes), parsed=JSON.parse(raw), backup=path.endsWith('.backup');
      let doc=parsed;
      if(backup) {
        check(typeof parsed?.content==='string'&&parsed.sha256===sha(parsed.content).toUpperCase(),'BACKUP_DIGEST_MISMATCH');
        doc=JSON.parse(parsed.content);
      }
      const id=doc?.userId, expected=filename(id)+(backup?'.backup':'');
      check(doc.id===id&&path.split('/').at(-1)===expected&&validId(doc.revision)&&doc.revision!=='new','ACCOUNT_IDENTITY_MISMATCH');
      const section=(path.startsWith('alert-preferences/')?'preferences':'ledger')+(backup?'Backup':'');
      const account=group(groups,id);
      put(account,section,parsed,exactRaw(raw));
    } else if(HISTORY.test(path)) {
      const raw=utf8(bytes), parsed=JSON.parse(raw), id=parsed?.accountId;
      check(validId(id)&&path==='alert-history/'+sha(id)+'.alerts.json'&&Array.isArray(parsed.events),'HISTORY_IDENTITY_MISMATCH');
      const account=group(groups,id);
      put(account,'events',parsed.events,exactRaw(raw).events);
      for(const event of parsed.events) {
        check(validId(event?.id),'INVALID_EVENT');
        const key=sha(JSON.stringify([id,event.id]));
        check(!candidates.has(key),'DUPLICATE_EVENT');
        candidates.set(key,{id,eventId:event.id});
      }
    } else throw new Error('UNRECOGNIZED_SOURCE_FILE');
  }
  for(const [hash,bytes] of claimFiles) {
    const candidate=candidates.get(hash);
    check(candidate,'UNMATCHED_LEGACY_CLAIM');
    let claimedAt=null;
    try {
      const claim=JSON.parse(utf8(bytes));
      if(claim?.version===1&&typeof claim.claimedAt==='string'&&Number.isFinite(Date.parse(claim.claimedAt)))
        claimedAt=claim.claimedAt;
    } catch { /* Even partial claims are permanent evidence. */ }
    const account=groups.get(candidate.id);
    const claim={eventId:candidate.eventId,claimedAt,legacyClaimSha256:sha(bytes),legacyClaimBase64:bytes.toString('base64')};
    account.normal.claims.push(claim);account.raw.claims.push(claim);
  }
  return finalize(groups);
}

// F85 encrypted Cosmos capture supplies normalized documents, not ETags. Generate
// deterministic fresh local revisions; clients using old Cosmos ETags must reload.
export function migrateCosmosCapsule(capsule) {
  const docs=verifyCapsule(capsule);
  check(capsule.source==='cosmos-export-v1'&&capsule.capture?.strongReads===true&&capsule.capture?.fullScans===2,
    'VERIFIED_F85_CAPTURE_REQUIRED');
  const groups=new Map();
  const rev=doc=>'migration-'+sha(JSON.stringify(doc));
  for(const doc of docs) {
    const id=doc.userId, account=group(groups,id);
    const ledger=content=>{
      const copy=structuredClone(content);delete copy.ttl;
      copy.revision=rev(doc);return copy;
    };
    const preferences=()=>({id,userId:id,revision:rev(doc),preferences:doc.preferences,verifiedDeliveryEmail:doc.verifiedDeliveryEmail});
    switch(doc.kind) {
      case undefined: put(account,'ledger',ledger(doc));break;
      case 'ledger-backup':put(account,'ledgerBackup',accountBackup(ledger(doc.content)));break;
      case 'alert-preferences':put(account,'preferences',preferences());break;
      case 'alert-preferences-backup':put(account,'preferencesBackup',accountBackup(preferences()));break;
      case 'alert-history':put(account,'events',doc.events);break;
      case 'delivery-claim':{
        const claim={eventId:doc.eventId,claimedAt:doc.claimedAt};
        if(doc.legacyClaimSha256!==undefined)claim.legacyClaimSha256=doc.legacyClaimSha256;
        account.normal.claims.push(claim);account.raw.claims.push(claim);break;
      }
      case 'recovery-hold':break; // every target account starts permanently held
      default:throw new Error('UNSUPPORTED_CAPTURE_DOCUMENT');
    }
  }
  return finalize(groups);
}

async function writeExclusive(path,bytes) {
  const file=await open(path,'wx',0o600);
  try {await file.writeFile(bytes);await file.sync();}finally{await file.close();}
}
async function sourcePlan(source,key,kind) {
  if(kind==='legacy') return migrateLegacySnapshot(await readVerifiedJsonSnapshot(source,key));
  if(kind==='cosmos') return migrateCosmosCapsule(openCosmosRecovery(await readPrivateRecoveryFile(source),key));
  throw new Error('INVALID_SOURCE_KIND');
}
async function compareFiles(plan,target,initialized) {
  const wanted=[...plan.entries.map(e=>e.name),...(initialized?[MARKER]:[])].sort();
  check(JSON.stringify((await readdir(target)).sort())===JSON.stringify(wanted),'TARGET_INVENTORY_MISMATCH');
  for(const entry of plan.entries) {
    const bytes=await readPrivateRecoveryFile(join(target,entry.name));
    check(bytes.equals(entry.bytes)&&sha(bytes)===entry.sha256,'TARGET_CONTENT_MISMATCH');
  }
  if(initialized)await verifyRoot(target);
}
const summary=(plan,applied,readBackVerified)=>({
  status:applied?'isolated_target_verified':'dry_run_validated',
  accounts:plan.entries.length,totalBytes:plan.total,manifestSha256:plan.manifestSha256,
  applied,readBackVerified,deliveryReviewRequired:true,liveMigrationVerified:false,deployed:false
});
export async function migratePrivateArchive(source,target,key,{kind,apply=false,offline=false}={}) {
  await requirePrivateRecoveryDestination(target);
  const plan=await sourcePlan(source,key,kind);
  if(!apply)return summary(plan,false,false);
  check(offline,'OFFLINE_CONFIRMATION_REQUIRED');
  // Exclusive reservation; never overwrite even a partially migrated destination.
  await mkdir(target,{mode:0o700});
  for(const entry of plan.entries)await writeExclusive(join(target,entry.name),entry.bytes);
  await syncDirectory(target);
  await compareFiles(plan,target,false);
  await writeExclusive(join(target,MARKER),FORMAT);
  await syncDirectory(target);await syncDirectory(dirname(target));
  await compareFiles(plan,target,true);
  return summary(plan,true,true);
}
export async function verifyMigratedArchive(source,target,key,{kind,offline=false}={}) {
  check(offline,'OFFLINE_CONFIRMATION_REQUIRED');
  const plan=await sourcePlan(source,key,kind);
  await verifyRoot(target);await compareFiles(plan,target,true);
  return summary(plan,true,true);
}

async function main() {
  check(process.env.GITHUB_ACTIONS!=='true','PRIVATE_MIGRATION_FORBIDDEN_IN_CI');
  const [command,kind,source,target,...flags]=process.argv.slice(2);
  check(['migrate','verify'].includes(command)&&['legacy','cosmos'].includes(kind)&&source&&target&&
    flags.every(f=>['--apply','--offline'].includes(f))&&new Set(flags).size===flags.length&&
    (command!=='verify'||!flags.includes('--apply')),'INVALID_COMMAND');
  const key=process.env.BULLION_UNIFIED_SOURCE_KEY_BASE64;
  const options={kind,apply:flags.includes('--apply'),offline:flags.includes('--offline')};
  const result=command==='verify'?await verifyMigratedArchive(source,target,key,options):await migratePrivateArchive(source,target,key,options);
  console.log(JSON.stringify(result));
}
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  main().catch(()=>{console.error('Private unified migration failed; original source untouched. Inspect the isolated target offline.');process.exitCode=1;});
}
