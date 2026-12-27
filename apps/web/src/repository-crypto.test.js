import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRepositoryRecoveryKey, openRepositoryAccount } from './repository-crypto.js';
import { initialAccount, changeLedger } from './account-json.js';

test('same repository recovery key opens an encrypted account across devices, without private metadata', async () => {
  const secret = createRepositoryRecoveryKey();
  const one = await openRepositoryAccount('private-user', secret);
  const two = await openRepositoryAccount('private-user', secret);
  const first = initialAccount('private-user');
  const doc = changeLedger(first, { profile:{name:'Private Name',dob:'1996-01-01'} }, first.ledger);
  const raw = await one.seal(doc);
  assert.match(one.path, /^accounts\/[a-f0-9]{64}\.json$/);
  assert.equal(one.path, two.path);
  assert.deepEqual(await two.open(raw), doc);
  assert.deepEqual(Object.keys(JSON.parse(raw)).sort(), ['ciphertext','format','iv','keyId']);
  for (const privateValue of ['private-user','Private Name','1996-01-01','ledger',secret,doc.revision])
    assert.ok(!raw.includes(privateValue));
  const second = await one.seal(doc);
  assert.notEqual(JSON.parse(raw).iv, JSON.parse(second).iv);
  assert.deepEqual(await two.open(second),doc);
});

test('wrong account, wrong key, plaintext and modified ciphertext cannot be opened or used for writes', async () => {
  const secret = createRepositoryRecoveryKey();
  const account = await openRepositoryAccount('first',secret);
  const another = await openRepositoryAccount('second',secret);
  const wrongKey = await openRepositoryAccount('first',createRepositoryRecoveryKey());
  const doc = initialAccount('first');
  const raw = await account.seal(doc);
  assert.notEqual(account.path,another.path);
  assert.notEqual(account.path,wrongKey.path);
  await assert.rejects(another.open(raw));
  await assert.rejects(wrongKey.open(raw));
  await assert.rejects(account.open(JSON.stringify(doc)));
  await assert.rejects(account.seal(initialAccount('second')));
  const modified = JSON.parse(raw);
  modified.ciphertext = (modified.ciphertext[0] === 'A' ? 'B' : 'A') + modified.ciphertext.slice(1);
  await assert.rejects(account.open(JSON.stringify(modified)));
  await assert.rejects(account.open('x'.repeat(1000001)));
  await assert.rejects(openRepositoryAccount('first','password'));
  await assert.rejects(openRepositoryAccount('',secret));
});

test('repository encryption preserves previous ledger, purchases and all account revisions', async () => {
  const account = await openRepositoryAccount('owner',createRepositoryRecoveryKey());
  const start = initialAccount('owner');
  const purchase = {id:'one',metal:'gold',date:'2026-12-27',weightGrams:1,totalPaid:100};
  const added = changeLedger(start,{purchaseOperation:{upsert:purchase}},start.ledger);
  const removed = changeLedger(added,{purchaseOperation:{deleteId:'one'}},added.ledger);
  assert.deepEqual(await account.open(await account.seal(added)),added);
  assert.deepEqual(await account.open(await account.seal(removed)),removed);
  assert.deepEqual(removed.backup.purchases,[purchase]);
});
