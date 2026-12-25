import { createHash } from 'node:crypto';
import { lstat, readdir, mkdir, open } from 'node:fs/promises';
import { dirname, join, relative, isAbsolute, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readPrivateRecoveryFile, requirePrivateRecoveryDestination, publishPrivateRecoveryFile,
  sealUnifiedBackup, openUnifiedBackup, REVIEW_MARKER } from './private-backup.mjs';
import { filename, validateAccount, verifyRoot, syncDirectory, MARKER, FORMAT, MAX_BYTES } from '../apps/worker/src/unified-account-store.js';

const MAX_TOTAL = 32 * 1024 * 1024, MAX_ENTRIES = 1002;
const check = (condition,code) => { if (!condition) throw new Error(code); };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const statKey = s => [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs,s.mode,s.uid,s.nlink].map(String).join(':');
const under = (root,path) => { const r=relative(root,path); return !r || (!isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+sep)); };
const separate = (a,b) => check(!under(a,b)&&!under(b,a),'ARCHIVE_AND_ROOT_MUST_BE_SEPARATE');
const allowed = name => name===MARKER || name===REVIEW_MARKER || /^[A-F0-9]{64}\.json$/.test(name);
const bytesFrom = content => {
  check(typeof content==='string' && content.length<=Math.ceil(MAX_BYTES/3)*4,'INVALID_FILE_ENCODING');
  const bytes=Buffer.from(content,'base64');
  check(bytes.toString('base64')===content&&bytes.length<=MAX_BYTES,'INVALID_FILE_ENCODING');
  return bytes;
};
function validateFile(name,bytes) {
  check(allowed(name)&&Buffer.isBuffer(bytes)&&bytes.length<=MAX_BYTES,'INVALID_FILE_ENTRY');
  if (name===MARKER) check(bytes.equals(Buffer.from(FORMAT)),'INVALID_FORMAT_MARKER');
  else if (name!==REVIEW_MARKER) {
    const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    check(filename(doc.accountId)===name,'ACCOUNT_FILENAME_MISMATCH');
    validateAccount(doc,doc.accountId);
    for (const claim of doc.claims) {
      if (Object.hasOwn(claim,'legacyClaimBase64')||Object.hasOwn(claim,'legacyClaimSha256'))
        check(digest(bytesFrom(claim.legacyClaimBase64))===claim.legacyClaimSha256,'LEGACY_CLAIM_DIGEST_MISMATCH');
    }
  }
}
function manifest(files) {
  return digest(JSON.stringify(files.map(f=>[f.name,f.size,f.sha256])));
}
function verifyPayload(payload) {
  check(payload?.version===1&&payload.kind==='unified-account-snapshot'&&
    typeof payload.createdAt==='string'&&Number.isFinite(Date.parse(payload.createdAt))&&
    Array.isArray(payload.files)&&payload.files.length<=MAX_ENTRIES,'INVALID_MANIFEST');
  const seen=new Set(), entries=[];let total=0;
  for (const f of payload.files) {
    check(typeof f?.name==='string'&&allowed(f.name)&&!seen.has(f.name)&&Number.isSafeInteger(f.size)&&f.size>=0,'INVALID_MANIFEST_ENTRY');
    const bytes=bytesFrom(f.content);
    total+=bytes.length;check(total<=MAX_TOTAL&&bytes.length===f.size&&digest(bytes)===f.sha256,'FILE_INTEGRITY_MISMATCH');
    validateFile(f.name,bytes);seen.add(f.name);entries.push({name:f.name,bytes});
  }
  check(seen.has(MARKER)&&manifest(payload.files)===payload.manifestSha256,'MANIFEST_INTEGRITY_MISMATCH');
  return {entries,summary:{accounts:entries.filter(f=>f.name.endsWith('.json')).length,bytes:total,manifestSha256:payload.manifestSha256}};
}
async function inventory(root) {
  await verifyRoot(root);
  const before=statKey(await lstat(root,{bigint:true})), entries=[];
  const names=(await readdir(root)).sort();
  check(names.length<=MAX_ENTRIES,'ENTRY_LIMIT');
  let total=0;
  for (const name of names) {
    check(allowed(name),'UNEXPECTED_ENTRY_STOP_WRITERS');
    const s=await lstat(join(root,name),{bigint:true});
    check(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1n&&s.uid===BigInt(process.getuid())&&(s.mode&0o077n)===0n&&s.size<=BigInt(MAX_BYTES),'UNSAFE_STORAGE_ENTRY');
    total+=Number(s.size);check(total<=MAX_TOTAL,'SIZE_LIMIT');
    entries.push({name,stat:statKey(s)});
  }
  return {before,entries};
}
export async function createUnifiedBackup(root,archive,key,{offline=false}={}) {
  check(offline,'STOP_API_AND_WORKER_FIRST');
  separate(root,archive);
  await requirePrivateRecoveryDestination(archive);
  const state=await inventory(root), files=[];
  for (const entry of state.entries) {
    const bytes=await readPrivateRecoveryFile(join(root,entry.name));
    check(statKey(await lstat(join(root,entry.name),{bigint:true}))===entry.stat,'SOURCE_CHANGED_STOP_WRITERS');
    validateFile(entry.name,bytes);
    files.push({name:entry.name,size:bytes.length,sha256:digest(bytes),content:bytes.toString('base64')});
  }
  check(JSON.stringify(await inventory(root))===JSON.stringify(state),'SOURCE_CHANGED_STOP_WRITERS');
  const payload={version:1,kind:'unified-account-snapshot',createdAt:new Date().toISOString(),files,manifestSha256:manifest(files)};
  const {summary}=verifyPayload(payload);
  await publishPrivateRecoveryFile(archive,sealUnifiedBackup(payload,key));
  const readback=await verifyUnifiedBackup(archive,key);
  check(readback.manifestSha256===summary.manifestSha256,'ARCHIVE_READBACK_MISMATCH');
  return summary;
}
async function load(archive,key) {
  return verifyPayload(openUnifiedBackup(await readPrivateRecoveryFile(archive),key));
}
export async function verifyUnifiedBackup(archive,key) {
  return (await load(archive,key)).summary;
}
async function exclusive(path,bytes) {
  const fd=await open(path,'wx',0o600);
  try { await fd.writeFile(bytes); await fd.sync(); } finally { await fd.close(); }
}
export async function restoreUnifiedBackup(archive,target,key,{apply=false,offline=false}={}) {
  separate(archive,target);
  await requirePrivateRecoveryDestination(target);
  const {entries,summary}=await load(archive,key);
  if (!apply) return {...summary,applied:false};
  check(offline,'STOP_API_AND_WORKER_FIRST');
  await mkdir(target,{mode:0o700});
  // A failed restore deliberately leaves an unpublished new root for investigation.
  // Never remove/replace an existing root or publish the format marker before readback.
  const review=entries.find(e=>e.name===REVIEW_MARKER)?.bytes??Buffer.from('Restored private snapshot: reconcile consent and delivery claims before live email.\n');
  await exclusive(join(target,REVIEW_MARKER),review);
  for (const entry of entries.filter(e=>e.name!==MARKER&&e.name!==REVIEW_MARKER)) {
    await exclusive(join(target,entry.name),entry.bytes);
  }
  for (const entry of entries.filter(e=>e.name!==MARKER&&e.name!==REVIEW_MARKER))
    check((await readPrivateRecoveryFile(join(target,entry.name))).equals(entry.bytes),'RESTORE_READBACK_MISMATCH');
  check((await readPrivateRecoveryFile(join(target,REVIEW_MARKER))).equals(review),'REVIEW_MARKER_MISMATCH');
  await syncDirectory(target);
  await exclusive(join(target,MARKER),Buffer.from(FORMAT));
  await syncDirectory(target);await syncDirectory(dirname(target));
  await verifyRoot(target);
  return {...summary,applied:true,liveDeliveryReviewRequired:true};
}
async function main() {
  check(process.env.GITHUB_ACTIONS!=='true','OPERATOR_ONLY');
  const [command,a,b,...flags]=process.argv.slice(2), key=process.env.BULLION_BACKUP_KEY_BASE64;
  check(a&&new Set(flags).size===flags.length&&flags.every(f=>['--apply','--offline'].includes(f)),'INVALID_ARGUMENTS');
  if (command==='verify'&&!b) return verifyUnifiedBackup(a,key);
  check(b,'INVALID_ARGUMENTS');
  if (command==='create'&&!flags.includes('--apply')) return createUnifiedBackup(a,b,key,{offline:flags.includes('--offline')});
  if (command==='restore') return restoreUnifiedBackup(a,b,key,{apply:flags.includes('--apply'),offline:flags.includes('--offline')});
  throw new Error('INVALID_ARGUMENTS');
}
if (process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(await main())); }
  catch { console.error('Unified backup operation refused or failed; check private paths, stopped writers, archive integrity and key.');process.exitCode=1; }
}
