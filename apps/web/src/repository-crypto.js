// Browser-only encrypted account envelope for the public BullionIQ repository.
// A random independent 256-bit recovery secret is required; no identity-derived
// password, token, plaintext account ID, or ledger is written to Git.
import { base64, unbase64, encryptJson, decryptJson, parseEncrypted } from './account-crypto.js';
import { decodeAccount } from './account-json.js';

export const REPOSITORY = 'rajeevp727/BullionIQ';
export const STORAGE_BRANCH = 'account-data';
export const STORAGE_FORMAT = 'bullioniq-repository-account-v1';
export const MAX_DOCUMENT_BYTES = 700000;
const encoder = new TextEncoder();
const context = path => [STORAGE_FORMAT, REPOSITORY, STORAGE_BRANCH, path];
const fixedPath = /^accounts\/[0-9a-f]{64}\.json$/;
const keyId = 'repository-v1';

export function createRepositoryRecoveryKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  try { return base64(bytes); } finally { bytes.fill(0); }
}

// The same secret and verified TriSend account produce the same opaque path on
// every device. Domain-separated HKDF keys prevent path/encryption key reuse.
export async function openRepositoryAccount(accountId, recoveryKey) {
  if (typeof accountId !== 'string' || !accountId.trim() || accountId.length > 512)
    throw new Error('Verified account identity required.');
  if (typeof recoveryKey !== 'string' || recoveryKey.length !== 44)
    throw new Error('A 256-bit repository recovery key is required.');
  const bytes = unbase64(recoveryKey);
  try {
    if (bytes.length !== 32 || base64(bytes) !== recoveryKey)
      throw new Error('Invalid repository recovery key.');
    const root = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
    const salt = encoder.encode(JSON.stringify([STORAGE_FORMAT, REPOSITORY, STORAGE_BRANCH]));
    const derive = (purpose, algorithm, usages) => crypto.subtle.deriveKey(
      {name:'HKDF', hash:'SHA-256', salt, info:encoder.encode(JSON.stringify([purpose, accountId]))},
      root, algorithm, false, usages);
    const [pathKey, encryptionKey] = await Promise.all([
      derive('opaque-path', {name:'HMAC', hash:'SHA-256', length:256}, ['sign']),
      derive('document-encryption', {name:'AES-GCM', length:256}, ['encrypt','decrypt'])
    ]);
    const digest = new Uint8Array(await crypto.subtle.sign('HMAC', pathKey, encoder.encode('account-file')));
    const path = 'accounts/' + Array.from(digest, b => b.toString(16).padStart(2,'0')).join('') + '.json';
    return Object.freeze({
      path,
      async seal(document) {
        const raw = JSON.stringify(decodeAccount(JSON.stringify(document), accountId));
        if (encoder.encode(raw).length > MAX_DOCUMENT_BYTES)
          throw new Error('Repository account exceeds supported size. Export the original before reducing its size.');
        return encryptJson(raw, encryptionKey, context(path), keyId);
      },
      async open(raw) {
        if (typeof raw !== 'string' || raw.length > 1000000)
          throw new Error('Invalid repository account file size.');
        const envelope = parseEncrypted(raw);
        if (!envelope || envelope.keyId !== keyId || !fixedPath.test(path))
          throw new Error('Encrypted repository account required.');
        const plain = await decryptJson(raw, encryptionKey, context(path));
        if (encoder.encode(plain).length > MAX_DOCUMENT_BYTES)
          throw new Error('Invalid repository account size.');
        return decodeAccount(plain, accountId);
      }
    });
  } finally { bytes.fill(0); }
}
