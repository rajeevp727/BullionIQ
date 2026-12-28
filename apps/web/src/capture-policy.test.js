import test from 'node:test';
import assert from 'node:assert/strict';
import {captureMode,captureSupported} from './capture-policy.js';
test('only Home and Prices without a private overlay are public',()=>{
  for(const page of ['home','prices']) { assert.equal(captureMode(page,''),'public'); assert.equal(captureMode(page,'auth'),'private'); }
  for(const page of ['portfolio','alerts','settings','unknown']) assert.equal(captureMode(page,''),'private');
});
test('only a capable native build uses the screenshot handshake',()=>{
  assert.equal(captureSupported({navigator:{userAgent:'BullionIQAndroid/1 BullionCapture/1 BullionBuild/5'}}),true);
  assert.equal(captureSupported({navigator:{userAgent:'BullionIQAndroid/1 BullionBuild/4'}}),false);
  assert.equal(captureSupported({}),false);
});
