import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyRecoveryBackup} from './recovery-verification.js';
import {sealBackup,parseEncrypted} from './account-crypto.js';
import {initialAccount} from './account-json.js';
test('verified encrypted account and legacy plaintext account return read-only summaries',async()=>{
  const raw=JSON.stringify(initialAccount('a'));
  const sealed=await sealBackup(raw,'a');
  assert.deepEqual(await verifyRecoveryBackup(sealed.raw,'a',sealed.recoveryKey),{kind:'account',encrypted:true,purchases:0});
  assert.deepEqual(await verifyRecoveryBackup(raw,'a',''),{kind:'account',encrypted:false,purchases:0});
  await assert.rejects(()=>verifyRecoveryBackup(raw,'b',''));
});
test('wrong key, other account and tampered backup are rejected',async()=>{
  const sealed=await sealBackup(JSON.stringify(initialAccount('a')),'a');
  await assert.rejects(()=>verifyRecoveryBackup(sealed.raw,'b',sealed.recoveryKey));
  await assert.rejects(()=>verifyRecoveryBackup(sealed.raw,'a',''));
  const damaged=parseEncrypted(sealed.raw);damaged.ciphertext=(damaged.ciphertext[0]==='A'?'B':'A')+damaged.ciphertext.slice(1);
  await assert.rejects(()=>verifyRecoveryBackup(JSON.stringify(damaged),'a',sealed.recoveryKey));
});
test('historical archives verify count and account without claiming ledger restorability',async()=>{
  const raw=JSON.stringify({format:'bullioniq-historical-recovery-v1',accountId:'a',entries:[{label:'repair-original',raw:'{broken'}]});
  const sealed=await sealBackup(raw,'a');
  assert.deepEqual(await verifyRecoveryBackup(sealed.raw,'a',sealed.recoveryKey),{kind:'historical',encrypted:true,entries:1});
  await assert.rejects(()=>verifyRecoveryBackup(raw,'a',''));
  const foreign=await sealBackup(raw,'b');
  await assert.rejects(()=>verifyRecoveryBackup(foreign.raw,'b',foreign.recoveryKey));
});
test('encrypted malformed forensic bytes authenticated without certifying schema',async()=>{
  const sealed=await sealBackup('{broken','a');
  assert.deepEqual(await verifyRecoveryBackup(sealed.raw,'a',sealed.recoveryKey),{kind:'forensic',encrypted:true,entries:null});
  const malformed=await sealBackup(JSON.stringify({format:'bullioniq-account-json-v1',accountId:'a'}),'a');
  await assert.rejects(()=>verifyRecoveryBackup(malformed.raw,'a',malformed.recoveryKey));
});
