import test from 'node:test';
import assert from 'node:assert/strict';
import {captureMode,captureSupported} from './capture-policy.js';
test('every unlocked workspace route and panel allows capture',()=>{
  for(const page of ['home','prices','portfolio','alerts','settings']) for(const panel of ['','auth','backups']) assert.equal(captureMode(page,panel),'public');
});
test('only a capable native build uses the screenshot handshake',()=>{
  assert.equal(captureSupported({navigator:{userAgent:'BullionIQAndroid/1 BullionCapture/1 BullionBuild/5'}}),true);
  assert.equal(captureSupported({navigator:{userAgent:'BullionIQAndroid/1 BullionBuild/4'}}),false);
  assert.equal(captureSupported({}),false);
});
