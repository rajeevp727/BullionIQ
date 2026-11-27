import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_USER_DATA, fetchUserData, loadLocalUserData, mergeUserData, normalizeUserData, saveLocalUserData, saveUserData } from './cloud-data.js';

const purchase = (id, date = '2026-11-01') => ({ id, date, metal: 'gold', weightGrams: 1, totalPaid: 100 });

test('normalizes targets and profile fields with safe defaults', () => {
  assert.deepEqual(normalizeUserData({ targets: { gold: -1, silver: 250 }, profile: { name: ' A '.repeat(70), dob: 'bad' } }).targets, { gold: 2, silver: 250 });
  assert.equal(normalizeUserData({ profile: { name: '  Raja  ', dob: '2026-01-02' } }).profile.name, 'Raja');
});

test('merges local purchases into cloud data without duplicate ids', () => {
  const remote = { ...DEFAULT_USER_DATA, targets: { gold: 3, silver: 300 }, purchases: [purchase('same'), purchase('remote')] };
  const local = { ...DEFAULT_USER_DATA, purchases: [{ ...purchase('same'), totalPaid: 120 }, purchase('local')] };
  const merged = mergeUserData(remote, local);
  assert.equal(merged.purchases.length, 3);
  assert.equal(merged.purchases.find(p => p.id === 'same').totalPaid, 120);
  assert.deepEqual(merged.targets, { gold: 3, silver: 300 });
});

test('loads legacy purchase ledger and persists unified local backup', () => {
  const values = new Map([['bullioniq:purchases:v1', JSON.stringify([purchase('legacy')])]]);
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const data = loadLocalUserData(storage);
  assert.equal(data.purchases[0].id, 'legacy');
  saveLocalUserData(data, storage);
  assert.equal(JSON.parse(values.get('bullioniq:user-data:v1')).purchases.length, 1);
});

test('cloud requests require bearer token and send user data', async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ ...DEFAULT_USER_DATA }) };
  };
  await fetchUserData('https://api.example/', 'token', fetchImpl);
  assert.equal(request.url, 'https://api.example/api/me/data');
  assert.equal(request.options.headers.Authorization, 'Bearer token');
  await saveUserData('https://api.example', 'token', { ...DEFAULT_USER_DATA, purchases: [purchase('p1')] }, fetchImpl);
  assert.equal(request.options.method, 'PUT');
  assert.equal(JSON.parse(request.options.body).purchases.length, 1);
});
