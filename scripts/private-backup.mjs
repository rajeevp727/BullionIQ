import { constants } from 'node:fs';
import { lstat, readdir, open, mkdir, rm, link } from 'node:fs/promises';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { dirname, basename, isAbsolute, resolve, relative, sep, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Operator-run Linux/Unix offline snapshot. No network, cloud SDK, or secrets in the archive.
const REPO = fileURLToPath(new URL('../', import.meta.url));
const AAD = Buffer.from('BullionIQ private JSON backup v1');
const DIRS = ['alert-preferences', 'alert-history', 'alert-claims'];
export const REVIEW_MARKER = '.restore-review-required';
const MAX_FILE = 4 * 1024 * 1024;
const MAX_TOTAL = 32 * 1024 * 1024;
const MAX_ARCHIVE = 64 * 1024 * 1024;
const MAX_ENTRIES = 10000;
const ACCOUNT = /^[A-F0-9]{64}\.json(?:\.backup)?$/;
const HISTORY = /^[a-f0-9]{64}\.alerts\.json$/;
const CLAIM = /^[a-f0-9]{64}\.claim$/;

class BackupError extends Error {}
const fail = message => { throw new BackupError(message); };
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validString = value => typeof value === 'string' && value.trim().length > 0;
const under = (path, root) => { const rel = relative(root, path); return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel)); };
const overlap = (a, b) => under(a, b) || under(b, a);
const statKey = s => [s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs, s.mode, s.uid, s.nlink].join(':');

function requireUnix() {
  if (process.platform === 'win32' || typeof process.getuid !== 'function' || constants.O_NOFOLLOW === undefined)
    fail('Private backup requires a Unix host with verifiable owner-only permissions');
}
function safePath(path) {
  requireUnix();
  if (typeof path !== 'string' || !isAbsolute(path) || path !== resolve(path))
    fail('Use a canonical absolute private path');
  if (overlap(path, resolve(REPO))) fail('Backup paths must be outside the application repository');
  return path;
}
async function noLinkedAncestors(path) {
  for (let current = path; ; current = dirname(current)) {
    const stat = await lstat(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) fail('A private path contains a linked or non-directory ancestor');
    if (dirname(current) === current) break;
  }
}
async function privateDirectory(path) {
  await noLinkedAncestors(path);
  const stat = await lstat(path);
  if (stat.uid !== process.getuid() || (stat.mode & 0o077)) fail('Private directory must be service-owned and owner-only');
  return stat;
}
function privateFile(stat) {
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 ||
      stat.uid !== process.getuid() || (stat.mode & 0o077))
    fail('Private file must be regular, unlinked, service-owned and owner-only');
}
async function readPrivateFile(path, limit, expected = null) {
  const before = await lstat(path);
  privateFile(before);
  if (before.size > limit) fail('Private backup size limit exceeded');
  if (expected && statKey(before) !== expected) fail('Source changed during snapshot; stop writers');
  const fd = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const opened = await fd.stat();
    privateFile(opened);
    if (statKey(opened) !== statKey(before)) fail('Source changed during snapshot; stop writers');
    // Bound actual bytes even when a writer grows the file after the initial stat.
    const data = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await fd.read(data, offset, data.length - offset, offset);
      if (!bytesRead) fail('Source changed during snapshot; stop writers');
      offset += bytesRead;
    }
    const extra = Buffer.alloc(1);
    if ((await fd.read(extra, 0, 1, offset)).bytesRead || statKey(await fd.stat()) !== statKey(before))
      fail('Source changed during snapshot; stop writers');
    return data;
  } finally { await fd.close(); }
}
function kind(path) {
  if (typeof path !== 'string') return null;
  const parts = path.split('/');
  if (parts.length === 1) {
    if (path === REVIEW_MARKER) return 'marker';
    if (ACCOUNT.test(path)) return path.endsWith('.backup') ? 'account-backup' : 'account';
  } else if (parts.length === 2) {
    if (parts[0] === 'alert-preferences' && ACCOUNT.test(parts[1]))
      return parts[1].endsWith('.backup') ? 'preferences-backup' : 'preferences';
    if (parts[0] === 'alert-history' && HISTORY.test(parts[1])) return 'history';
    if (parts[0] === 'alert-claims' && CLAIM.test(parts[1])) return 'claim';
  }
  return null;
}
function json(bytes) {
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail('Private backup contains invalid JSON'); }
}
function validateDocument(doc, name) {
  if (!isPlainObject(doc) || !validString(doc.userId) || doc.id !== doc.userId || !validString(doc.revision) ||
      digest(Buffer.from(doc.userId)).toUpperCase() + '.json' !== name)
    fail('Account identity, filename or revision mismatch');
}
function validateContent(path, bytes) {
  const type = kind(path), name = basename(path);
  // A partial claim is a conservative no-retry marker after a crash. Preserve its bytes,
  // including a zero-length claim; deleting or rejecting it would threaten deduplication.
  if (type === 'claim' || type === 'marker') return;
  let doc = json(bytes);
  if (type.endsWith('-backup')) {
    if (!isPlainObject(doc) || typeof doc.content !== 'string' ||
        doc.sha256 !== digest(Buffer.from(doc.content)).toUpperCase()) fail('Account backup integrity check failed');
    doc = json(Buffer.from(doc.content));
    validateDocument(doc, name.slice(0, -'.backup'.length));
  } else if (type === 'history') {
    if (!isPlainObject(doc) || !validString(doc.accountId) || digest(Buffer.from(doc.accountId)) + '.alerts.json' !== name ||
        !Array.isArray(doc.events)) fail('Alert history identity mismatch');
    const ids = new Set();
    for (const event of doc.events) {
      if (!isPlainObject(event) || !validString(event.id) || ids.has(event.id) ||
          !['pending','simulated','cancelled','expired','delivery-uncertain','provider-accepted'].includes(event.deliveryStatus))
        fail('Alert history event is invalid');
      ids.add(event.id);
    }
    return;
  } else validateDocument(doc, name);
  if (type.startsWith('preferences')) {
    const p = doc.preferences;
    if (typeof p?.monthlyReminder !== 'boolean' ||
        (p.emailDelivery !== undefined && typeof p.emailDelivery !== 'boolean') ||
        !['gold','silver'].every(m => typeof p[m]?.enabled === 'boolean' &&
          Number.isFinite(p[m].dipPct) && p[m].dipPct > 0 && p[m].dipPct <= 100))
      fail('Alert preferences document is invalid');
  }
}
async function inventory(root) {
  const entries = [], directories = [];
  const rootStat = statKey(await privateDirectory(root));
  async function scan(dir, prefix = '') {
    for (const name of (await readdir(dir)).sort()) {
      const rel = prefix ? prefix + '/' + name : name;
      const full = join(root, rel), stat = await lstat(full);
      if (!prefix && DIRS.includes(name) && stat.isDirectory() && !stat.isSymbolicLink()) {
        directories.push({ path: rel, stat: statKey(await privateDirectory(full)) });
        await scan(full, rel);
      } else {
        if (!kind(rel)) fail('Unexpected private storage entry; investigate before backing up');
        privateFile(stat);
        if (stat.size > MAX_FILE) fail('Private backup per-file size limit exceeded');
        entries.push({ path: rel, stat: statKey(stat), size: stat.size });
        if (entries.length > MAX_ENTRIES) fail('Private backup entry count limit exceeded');
      }
    }
  }
  await scan(root);
  if (entries.reduce((sum, e) => sum + e.size, 0) > MAX_TOTAL) fail('Private backup total size limit exceeded');
  return { rootStat, directories, entries };
}
function keyBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value)) fail('Supply a 32-byte base64 backup key through the secret environment');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== value) fail('Invalid backup key');
  return key;
}
function encode(payload, key, aad = AAD) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.from(JSON.stringify({ version: 1, algorithm: 'aes-256-gcm', iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'), ciphertext: encrypted.toString('base64') }) + '\n');
}
function base64(value, max) {
  if (typeof value !== 'string' || value.length > Math.ceil(max / 3) * 4 ||
      value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value))
    fail('Invalid backup encoding');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > max || bytes.toString('base64') !== value) fail('Invalid backup encoding');
  return bytes;
}
function decode(bytes, key, aad = AAD) {
  const envelope = json(bytes);
  if (!isPlainObject(envelope) || envelope.version !== 1 || envelope.algorithm !== 'aes-256-gcm')
    fail('Unsupported private backup format');
  const iv = base64(envelope.iv, 12), tag = base64(envelope.tag, 16);
  if (iv.length !== 12 || tag.length !== 16) fail('Invalid backup authentication fields');
  const ciphertext = base64(envelope.ciphertext, MAX_ARCHIVE);
  let plaintext;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(aad); decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch { fail('Backup authentication failed: wrong key or damaged archive'); }
  return json(plaintext);
}
function validatePayload(payload) {
  if (!isPlainObject(payload) || payload.version !== 1 || !validString(payload.createdAt) ||
      !Number.isFinite(Date.parse(payload.createdAt)) || new Date(payload.createdAt).toISOString() !== payload.createdAt ||
      !Array.isArray(payload.directories) || !Array.isArray(payload.files) || payload.files.length > MAX_ENTRIES)
    fail('Invalid backup manifest');
  const dirs = new Set(payload.directories);
  if (dirs.size !== payload.directories.length || [...dirs].some(dir => !DIRS.includes(dir))) fail('Invalid backup directories');
  const names = new Set(), files = [];
  let total = 0;
  for (const entry of payload.files) {
    if (!isPlainObject(entry) || !kind(entry.path) || names.has(entry.path) ||
        (entry.path.includes('/') && !dirs.has(entry.path.split('/')[0])) ||
        !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > MAX_FILE)
      fail('Invalid backup manifest entry');
    total += entry.size;
    if (total > MAX_TOTAL) fail('Private backup total size limit exceeded');
    const bytes = base64(entry.content, MAX_FILE);
    if (bytes.length !== entry.size || digest(bytes) !== entry.sha256) fail('Backup file integrity check failed');
    validateContent(entry.path, bytes);
    names.add(entry.path); files.push({ path: entry.path, bytes });
  }
  return { createdAt: payload.createdAt, directories: [...dirs], files, total };
}
async function syncDirectory(path) {
  const fd = await open(path, 'r');
  try { await fd.sync(); } finally { await fd.close(); }
}
async function writeExclusive(path, bytes) {
  const fd = await open(path, 'wx', 0o600);
  try { await fd.writeFile(bytes); await fd.sync(); } finally { await fd.close(); }
}
function summary(snapshot) {
  return { createdAt: snapshot.createdAt, files: snapshot.files.length, bytes: snapshot.total, directories: snapshot.directories.length };
}
async function absent(path) {
  try { await lstat(path); fail('Destination already exists; refusing to overwrite'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export async function createBackup(source, archive, keyValue, { offline = false } = {}) {
  if (!offline) fail('Stop the private API and worker and explicitly confirm offline backup');
  source = safePath(source); archive = safePath(archive);
  if (overlap(source, archive)) fail('Backup archive must be outside the source storage root');
  await privateDirectory(source); await privateDirectory(dirname(archive)); await absent(archive);
  const key = keyBytes(keyValue);
  const before = await inventory(source);
  const files = [];
  for (const entry of before.entries) {
    const bytes = await readPrivateFile(join(source, entry.path), MAX_FILE, entry.stat);
    validateContent(entry.path, bytes);
    files.push({ path: entry.path, size: bytes.length, sha256: digest(bytes), content: bytes.toString('base64') });
  }
  if (JSON.stringify(await inventory(source)) !== JSON.stringify(before))
    fail('Source changed during snapshot; stop writers');
  const payload = { version: 1, createdAt: new Date().toISOString(), directories: before.directories.map(d => d.path), files };
  const snapshot = validatePayload(payload), encrypted = encode(payload, key);
  if (encrypted.length > MAX_ARCHIVE) fail('Encrypted archive size limit exceeded');
  const temporary = archive + '.tmp-' + randomUUID();
  try {
    await writeExclusive(temporary, encrypted);
    // Exclusive hard-link publication never replaces an existing archive.
    await link(temporary, archive);
    await rm(temporary);
    await syncDirectory(dirname(archive));
  } finally { await rm(temporary, { force: true }); }
  return summary(snapshot);
}

export async function readVerifiedJsonSnapshot(archive, keyValue) {
  archive = safePath(archive); await privateDirectory(dirname(archive));
  return validatePayload(decode(await readPrivateFile(archive, MAX_ARCHIVE), keyBytes(keyValue)));
}
export async function verifyBackup(archive, keyValue) {
  return summary(await readVerifiedJsonSnapshot(archive, keyValue));
}

export async function restoreBackup(archive, target, keyValue, { apply = false, offline = false } = {}) {
  archive = safePath(archive); target = safePath(target);
  if (overlap(archive, target)) fail('Restore target must be separate from the archive');
  await privateDirectory(dirname(target)); await absent(target);
  const snapshot = await readVerifiedJsonSnapshot(archive, keyValue);
  if (!apply) return { ...summary(snapshot), applied: false };
  if (!offline) fail('Stop the private API and worker and explicitly confirm offline restore');
  // Reserve the destination exclusively; never replace or modify an existing data root.
  await mkdir(target, { mode: 0o700 });
  try {
    // Create the live-delivery safety latch before any recovered account data.
    const marker = snapshot.files.find(f => f.path === REVIEW_MARKER);
    await writeExclusive(join(target, REVIEW_MARKER), marker?.bytes ?? Buffer.from('Restored backup: reconcile claims and consent before enabling live email.\n'));
    for (const dir of snapshot.directories) await mkdir(join(target, dir), { mode: 0o700 });
    for (const file of snapshot.files) {
      if (file.path === REVIEW_MARKER) continue;
      await writeExclusive(join(target, file.path), file.bytes);
    }
    for (const dir of snapshot.directories) await syncDirectory(join(target, dir));
    await syncDirectory(target); await syncDirectory(dirname(target));
  } catch (error) {
    // Only this invocation's newly reserved directory is removed; offline operation is required.
    await rm(target, { recursive: true, force: true });
    throw error;
  }
  return { ...summary(snapshot), applied: true, liveDeliveryReviewRequired: true };
}

// F84 reuses the F75 private-path and atomic-publication boundary, with a
// different authenticated domain. Never use these helpers from a public API.
const COSMOS_AAD = Buffer.from('BullionIQ private Cosmos recovery v1');
const IMPORT_PLAN_AAD = Buffer.from('BullionIQ private Cosmos import plan v1');
export async function readPrivateRecoveryFile(path) {
  path = safePath(path); await privateDirectory(dirname(path));
  return readPrivateFile(path, MAX_ARCHIVE);
}
export async function requirePrivateRecoveryDestination(path) {
  path = safePath(path); await privateDirectory(dirname(path)); await absent(path);
}
export async function publishPrivateRecoveryFile(path, bytes) {
  await requirePrivateRecoveryDestination(path);
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_ARCHIVE) fail('Recovery archive size limit exceeded');
  const temporary = path + '.tmp-' + randomUUID();
  try {
    await writeExclusive(temporary, bytes);
    await link(temporary, path);
    await rm(temporary);
    await syncDirectory(dirname(path));
  } finally { await rm(temporary, { force: true }); }
}
export function sealCosmosRecovery(payload, keyValue) {
  return encode(payload, keyBytes(keyValue), COSMOS_AAD);
}
export function sealCosmosImportPlan(payload,keyValue) {
  return encode(payload,keyBytes(keyValue),IMPORT_PLAN_AAD);
}
export function openCosmosImportPlan(bytes,keyValue) {
  if(!Buffer.isBuffer(bytes)||bytes.length>MAX_ARCHIVE)fail('Recovery plan size limit exceeded');
  return decode(bytes,keyBytes(keyValue),IMPORT_PLAN_AAD);
}
export function openCosmosRecovery(bytes, keyValue) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_ARCHIVE) fail('Recovery archive size limit exceeded');
  return decode(bytes, keyBytes(keyValue), COSMOS_AAD);
}

async function main() {
  if (process.env.GITHUB_ACTIONS === 'true') fail('Private backup commands are prohibited in GitHub Actions');
  const [command, archiveOrSource, targetOrArchive, ...flags] = process.argv.slice(2);
  const key = process.env.BULLION_BACKUP_KEY_BASE64;
  if (command === 'verify' && archiveOrSource && !targetOrArchive) return verifyBackup(archiveOrSource, key);
  if (!archiveOrSource || !targetOrArchive || new Set(flags).size !== flags.length ||
      flags.some(f => !['--offline','--apply'].includes(f))) fail('Use create <source> <archive> --offline, verify <archive>, or restore <archive> <new-root> [--apply --offline]');
  if (command === 'create' && !flags.includes('--apply'))
    return createBackup(archiveOrSource, targetOrArchive, key, { offline: flags.includes('--offline') });
  if (command === 'restore')
    return restoreBackup(archiveOrSource, targetOrArchive, key, { apply: flags.includes('--apply'), offline: flags.includes('--offline') });
  fail('Invalid private backup command');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(await main(), null, 2)); }
  catch (error) {
    // Never log decrypted records, filenames, paths, raw exceptions, or key material.
    console.error(error instanceof BackupError ? error.message : 'Private backup operation failed; check permissions, paths and available storage');
    process.exitCode = 1;
  }
}

// Unified account snapshots are cryptographically disjoint from legacy archives.
const UNIFIED_AAD = Buffer.from('BullionIQ unified account backup v1');
export function sealUnifiedBackup(payload,keyValue) {
  return encode(payload,keyBytes(keyValue),UNIFIED_AAD);
}
export function openUnifiedBackup(bytes,keyValue) {
  if (!Buffer.isBuffer(bytes)||bytes.length>MAX_ARCHIVE) fail('Unified archive size limit exceeded');
  return decode(bytes,keyBytes(keyValue),UNIFIED_AAD);
}
