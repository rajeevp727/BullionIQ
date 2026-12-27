import test from 'node:test';
import assert from 'node:assert/strict';
import { saveInAndroid, isAndroidWorkspace } from './native-export.js';

test('ordinary browsers retain standard export and OAuth behavior', () => {
  assert.equal(saveInAndroid('bullioniq-purchases.csv','hello',{}),false);
  assert.equal(isAndroidWorkspace({navigator:{userAgent:'Mozilla Chrome'}}),false);
});
test('Android native save sends only bounded chunks and the exact filename', () => {
  const messages=[];
  const text='a'.repeat(23999)+'😀'+'b'.repeat(24000);
  assert.equal(saveInAndroid('bullioniq-private-account.json',text,{BullionIQFiles:{postMessage:m=>messages.push(JSON.parse(m))}}),true);
  assert.deepEqual(messages[0],{action:'begin',name:'bullioniq-private-account.json'});
  assert.equal(messages.at(-1).action,'finish');
  assert.ok(messages.slice(1,-1).every(m=>m.action==='chunk' && m.text.length<=24000));
  assert.equal(messages.slice(1,-1).map(m=>m.text).join(''),text);
});
test('native save rejects other filenames and non-text content', () => {
  const context={BullionIQFiles:{postMessage(){throw new Error('must not be sent');}}};
  assert.throws(()=>saveInAndroid('../private.json','hello',context),/Unsupported export/);
  assert.throws(()=>saveInAndroid('bullioniq-purchases.csv',{},context),/Unsupported export/);
  assert.equal(isAndroidWorkspace({navigator:{userAgent:'Mozilla BullionIQAndroid/1'}}),true);
  assert.equal(isAndroidWorkspace({navigator:{userAgent:'Mozilla FakeBullionIQAndroid/1'}}),false);
});
