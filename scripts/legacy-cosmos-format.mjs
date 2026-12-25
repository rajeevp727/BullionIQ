// Legacy capture/migration format helpers; runtime has no Cosmos dependency.
import { createHash, createHmac } from 'node:crypto';
const PREFERENCES = 'alert-preferences';
const HISTORY = 'alert-history';
const HOLD = 'recovery-hold';
const exactIdentity = value => typeof value === 'string' && value.trim().length > 0;
export function auxiliaryId(userId, kind) {
  if (!exactIdentity(userId) || ![PREFERENCES, HISTORY, HOLD, 'ledger-backup', 'alert-preferences-backup'].includes(kind))
    throw new Error('Invalid Cosmos auxiliary identity');
  const id = '__bullioniq-v1-' + kind;
  return userId === id ? id + '-aux' : id;
}
export function claimId(userId, eventId) {
  if (![userId,eventId].every(v => exactIdentity(v) && v.length <= 256)) throw new Error('Invalid claim identity');
  const id = '__bullioniq-v1-claim-' + createHash('sha256').update(eventId, 'utf8').digest('hex');
  return id === userId ? id + '-aux' : id;
}
export function cosmosAuthorization(method, type, link, date, key) {
  // Name-based resource links preserve case; only method, type and date are lowercased.
  return encodeURIComponent('type=master&ver=1.0&sig=' + createHmac('sha256', key)
    .update(method.toLowerCase() + '\n' + type.toLowerCase() + '\n' + link + '\n' + date.toLowerCase() + '\n\n', 'utf8')
    .digest('base64'));
}
