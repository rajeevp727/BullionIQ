import test from 'node:test';
import assert from 'node:assert/strict';
import {randomKey,encryptJson,decryptJson,sealBackup,openBackup,parseEncrypted,base64,importKey} from './account-crypto.js';
import {initialAccount,decodeAccount} from './account-json.js';
test('device AES-256-GCM keys are non-extractable and each encryption uses a unique IV',async()=>{
  const key=await randomKey(),context=['device','a'], raw=JSON.stringify(initialAccount('a'));
  assert.equal(key.extractable,false);assert.equal(key.algorithm.length,256);
  await assert.rejects(()=>crypto.subtle.exportKey('raw',key));
  const a=await encryptJson(raw,key,context,'device'),b=await encryptJson(raw,key,context,'device');
  assert.notEqual(parseEncrypted(a).iv,parseEncrypted(b).iv);
  assert.ok(!a.includes('ledger'));assert.equal(await decryptJson(a,key,context),raw);
});
test('tamper, wrong account, key version, and wrong key all fail closed',async()=>{
  const key=await randomKey(),raw=await encryptJson('private record',key,['device','a'],'device');
  const doc=parseEncrypted(raw);doc.ciphertext=(doc.ciphertext[0]==='A'?'B':'A')+doc.ciphertext.slice(1);
  await assert.rejects(()=>decryptJson(JSON.stringify(doc),key,['device','a']));
  await assert.rejects(()=>decryptJson(raw,key,['device','b']));
  await assert.rejects(()=>decryptJson(raw,key,['cloud','a']));
  await assert.rejects(async()=>decryptJson(raw,await randomKey(),['device','a']));
  await assert.rejects(()=>decryptJson(JSON.stringify({...parseEncrypted(raw),keyId:'different'}),key,['device','a']));
});
test('portable backup uses its own recovery key, retains full account and rejects other accounts',async()=>{
  const doc=initialAccount('a'), raw=JSON.stringify(doc);
  const backup=await sealBackup(raw,'a');
  assert.equal(backup.recoveryKey.length,44);assert.ok(!backup.raw.includes(backup.recoveryKey));assert.ok(!backup.raw.includes('ledger'));
  assert.deepEqual(decodeAccount(await openBackup(backup.raw,'a',backup.recoveryKey),'a'),doc);
  await assert.rejects(()=>openBackup(backup.raw,'b',backup.recoveryKey));
  await assert.rejects(()=>openBackup(backup.raw,'a',base64(new Uint8Array(32))));
  assert.equal(await openBackup(raw,'a',''),raw);
});
test('invalid keys and encrypted envelope formats cannot be accepted',async()=>{
  await assert.rejects(()=>importKey('invalid'));
  assert.throws(()=>parseEncrypted('{"format":"bullioniq-aes-gcm-v1","keyId":"backup"}'));
  await assert.rejects(()=>openBackup('{"format":"bullioniq-aes-gcm-v1","keyId":"backup"}','a',''));
});
test('encrypted envelope containing unrecognized plaintext metadata is rejected',async()=>{
  const sealed=await sealBackup('private','a');
  const augmented={...JSON.parse(sealed.raw),unexpected:'plaintext'};
  assert.throws(()=>parseEncrypted(JSON.stringify(augmented)),/Invalid encrypted document/);
});
