import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPendingProfile, migrateLegacyUserDataOnce, saveLocalUserData } from './cloud-data.js';

const profile = (name, dob = '') => ({ profile: { name, dob }, targets: { gold: 2, silver: 200 }, purchases: [] });
function storage() {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,String(v)), removeItem: k => map.delete(k) };
}
test('legacy migration marks nonempty profile only for owning account', () => {
  const s = storage();
  saveLocalUserData(profile('Legacy'),s);
  migrateLegacyUserDataOnce('alice',s);
  migrateLegacyUserDataOnce('bob',s);
  assert.equal(hasPendingProfile('alice',s),true);
  assert.equal(hasPendingProfile('bob',s),false);
});
