// Historical split JSON test fixture; not imported by runtime.
import { open, mkdir, lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createHash } from 'node:crypto';

// A claim is deliberately never retried automatically, even after a crash.
// An ambiguous provider outcome requires operator reconciliation.
export class DeliveryClaims {
  constructor(directory) {
    if (typeof directory !== 'string' || !isAbsolute(directory)) throw new Error('Private absolute claims directory required');
    this.directory = directory;
  }
  async claim(accountId, eventId) {
    if (![accountId, eventId].every(v => typeof v === 'string' && v.trim() && v.length <= 256))
      throw new Error('Invalid delivery claim identity');
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const stat = await lstat(this.directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (process.platform !== 'win32' && (stat.mode & 0o077)))
      throw new Error('Private claims directory required');
    const key = createHash('sha256').update(JSON.stringify([accountId, eventId])).digest('hex');
    let file;
    try { file = await open(join(this.directory, key + '.claim'), 'wx', 0o600); }
    catch (error) { if (error.code === 'EEXIST') return false; throw error; }
    try {
      await file.writeFile(JSON.stringify({ version: 1, claimedAt: new Date().toISOString() }));
      await file.sync();
    } finally { await file.close(); }
    // Persist the directory entry before allowing any external side effect.
    if (process.platform !== 'win32') {
      const dir = await open(this.directory, 'r');
      try { await dir.sync(); } finally { await dir.close(); }
    }
    return true;
  }
}
