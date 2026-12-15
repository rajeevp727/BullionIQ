import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLocalUserData, loadAccountUserData, migrateLegacyUserDataOnce } from './cloud-data.js';
const key = 'bullioniq:user-data:v1';
const account = id => key + ':account:' + id;
function storage(entries = []) {
  const map = new Map(entries);
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), map };
}
const purchase = i => ({id:String(i),metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100});
test('missing cache initializes an empty ledger without writing', () => {
  const s=storage();
  assert.deepEqual(loadLocalUserData(s).purchases,[]);
  assert.equal(s.map.size,0);
});
test('malformed cache and invalid records preserve original bytes', () => {
  for(const raw of ['{','null','[]',JSON.stringify({purchases:[{}]})]){
    const s=storage([[key,raw]]);
    assert.throws(()=>loadLocalUserData(s),/preserved/);
    assert.equal(s.getItem(key),raw);
    assert.throws(()=>migrateLegacyUserDataOnce('a',s),/preserved/);
    assert.equal(s.map.size,1);
  }
});
test('legacy purchase cache corruption is not silently discarded',()=>{
  const s=storage([['bullioniq:purchases:v1','{']]);
  assert.throws(()=>loadLocalUserData(s),/preserved/);
  assert.equal(s.map.size,1);
});
test('capacity boundary preserves oversized account and isolates other accounts',()=>{
  const valid=JSON.stringify({purchases:Array.from({length:5000},(_,i)=>purchase(i))});
  const invalid=JSON.stringify({purchases:Array.from({length:5001},(_,i)=>purchase(i))});
  const s=storage([[account('a'),invalid],[account('b'),valid]]);
  assert.throws(()=>loadAccountUserData('a',s),/preserved/);
  assert.equal(loadAccountUserData('b',s).purchases.length,5000);
  assert.equal(s.getItem(account('a')),invalid);
  assert.equal(s.getItem(account('b')),valid);
});
