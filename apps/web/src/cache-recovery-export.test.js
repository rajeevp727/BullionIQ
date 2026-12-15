import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCacheRecoveryExport } from './cache-recovery-export.js';
const base='bullioniq:user-data:v1';
const migration=base+':legacy-migrated-to';
const account=id=>base+':account:'+encodeURIComponent(id);
function storage(entries) {
  const map=new Map(entries);
  return {map,getItem:k=>map.get(k)??null,setItem:()=>{throw new Error('unexpected write');}};
}
test('exports exact corrupt bytes and pending markers for selected account only',()=>{
  const s=storage([[account('a/b'),'{'],[account('a/b')+':pending-purchases','["p"]'],[account('b'),'private other account'],['token','secret']]);
  const before=[...s.map];
  assert.deepEqual(buildCacheRecoveryExport('a/b',s),{format:'bullioniq-cache-recovery-v1',scope:'account',entries:[{label:'account-ledger',raw:'{'},{label:'pending-purchases',raw:'["p"]'}]});
  assert.deepEqual([...s.map],before);
});
test('unclaimed anonymous legacy export excludes accounts',()=>{
  const s=storage([[base,'broken'],['bullioniq:purchases:v1','[]'],[account('a'),'private']]);
  assert.deepEqual(buildCacheRecoveryExport(null,s).entries.map(x=>x.raw),['broken','[]']);
  assert.throws(()=>buildCacheRecoveryExport('b',s),/No recoverable/);
});
test('migration and reservation isolate legacy bytes across account switches',()=>{
  for(const marker of [migration,migration+':owner']){
    const s=storage([[marker,'a'],[base,'legacy'],[account('b'),'b-data']]);
    assert.throws(()=>buildCacheRecoveryExport(null,s),/No recoverable/);
    assert.deepEqual(buildCacheRecoveryExport('b',s).entries.map(x=>x.raw),['b-data']);
    assert.deepEqual(buildCacheRecoveryExport('a',s).entries.map(x=>x.raw),['legacy']);
  }
});
test('conflicting migration ownership never exposes legacy records',()=>{
  const s=storage([[migration,'a'],[migration+':owner','b'],[base,'legacy']]);
  for(const id of [null,'a','b']) assert.throws(()=>buildCacheRecoveryExport(id,s),/No recoverable/);
});
test('missing and denied storage fail without fabricating exports',()=>{
  assert.throws(()=>buildCacheRecoveryExport('a',storage([])),/No recoverable/);
  assert.throws(()=>buildCacheRecoveryExport(' ',storage([])),/Invalid account/);
  assert.throws(()=>buildCacheRecoveryExport('a',null),/unavailable/);
  assert.throws(()=>buildCacheRecoveryExport('a',{getItem:()=>{throw new Error('denied')}}),/denied/);
});

test('retained repair original is exported only for the affected account',()=>{
  const s=storage([[account('a')+':repair-original','damaged original'],[account('b'),'other']]);
  assert.deepEqual(buildCacheRecoveryExport('a',s).entries,[{label:'repair-original',raw:'damaged original'}]);
  assert.deepEqual(buildCacheRecoveryExport('b',s).entries,[{label:'account-ledger',raw:'other'}]);
});
