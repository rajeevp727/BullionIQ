import test from 'node:test';
import assert from 'node:assert/strict';
import {protectLegacy,historicalRecovery,validateArchive} from './legacy-vault.js';
import {archiveMarker} from './legacy-inventory.js';
import {initialAccount} from './account-json.js';

const base='bullioniq:user-data:v1',marker=base+':legacy-migrated-to',account=id=>base+':account:'+id;
const storage=(entries=[])=>{
  const map=new Map(entries);
  return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
};
function fixture(entries,after){
  const s=storage(entries);let doc=null;
  const vault={read:async()=>doc&&structuredClone(doc),append:async(id,rows)=>{
    const combined=[...(doc?.entries??[])];
    for(const e of rows)if(!combined.some(x=>x.raw===e.raw&&x.label===e.label))combined.push(e);
    doc={format:'bullioniq-historical-recovery-v1',accountId:id,entries:combined};
    after?.(s,vault);
    return structuredClone(doc);
  }};
  return {s,vault,options:{storage:s,vault,verifyLocal:async()=>initialAccount('a')}};
}
test('retire only verified scoped plaintext, retain markers and unrelated accounts, exact bytes preserved',async()=>{
  const {s,vault,options}=fixture([[marker,'a'],[base,'broken {'],[account('a'),'raw \uD800'],[account('a')+':mutation-journal','journal'],[account('b'),'other'],['theme','dark']]);
  assert.equal(await protectLegacy('a',options),3);
  assert.deepEqual([...s.map],[[marker,'a'],[account('b'),'other'],['theme','dark'],[archiveMarker('a'),'1']]);
  assert.deepEqual((await historicalRecovery('a',options)).entries,[{label:'account-ledger',raw:'raw \uD800'},{label:'mutation-journal',raw:'journal'},{label:'legacy-ledger',raw:'broken {'}]);
  assert.equal(await protectLegacy('a',options),0);
  assert.equal((await vault.read('a')).entries.length,3);
});
test('unclaimed guest data and shared-only accounts are not retired',async()=>{
  const {s,options}=fixture([[base,'guest'],[account('a'),'local']]);
  assert.equal(await protectLegacy('a',{...options,verifyLocal:async()=>null}),0);
  assert.equal(s.getItem(account('a')),'local');
  assert.equal(await protectLegacy('a',options),1);
  assert.equal(s.getItem(base),'guest');
});
test('conflicting ownership or wrong validated canonical identity does not erase sources',async()=>{
  const {s,options}=fixture([[marker,'a'],[marker+':owner','b'],[base,'legacy'],[account('a'),'raw']]);
  await assert.rejects(()=>protectLegacy('a',options),/ownership/);
  await assert.rejects(()=>protectLegacy('a',{...options,verifyLocal:async()=>initialAccount('b')}),/ownership/);
  assert.equal(s.getItem(account('a')),'raw');assert.equal(s.getItem(base),'legacy');
});
test('archive write or independent readback failure never retires plaintext',async()=>{
  const {s,options}=fixture([[account('a'),'original']]);
  await assert.rejects(()=>protectLegacy('a',{...options,vault:{read:async()=>null,append:async()=>{throw Error('quota');}}}),/quota/);
  assert.equal(s.getItem(account('a')),'original');
  await assert.rejects(()=>protectLegacy('a',{...options,vault:{read:async()=>null,append:async()=>({entries:[]})}}),/verification/);
  assert.equal(s.getItem(account('a')),'original');assert.equal(s.getItem(archiveMarker('a')),null);
});
test('source changes or sign-out during encryption stop all removals',async()=>{
  const f=fixture([[account('a'),'old']],s=>s.setItem(account('a'),'new'));
  await assert.rejects(()=>protectLegacy('a',f.options),/changed/);
  assert.equal(f.s.getItem(account('a')),'new');assert.equal((await f.vault.read('a')).entries[0].raw,'old');
  let active=true;const g=fixture([[account('a'),'old']],()=>{active=false;});
  await assert.rejects(()=>protectLegacy('a',{...g.options,guard:()=>active}),/changed/);
  assert.equal(g.s.getItem(account('a')),'old');
});
test('interrupted removal retains complete verified archive and retry deduplicates data',async()=>{
  const {s,options,vault}=fixture([[account('a'),'a'],[account('a')+':repair-original','b']]);
  const remove=s.removeItem;s.removeItem=k=>{if(k.endsWith('repair-original'))throw Error('blocked');remove(k);};
  await assert.rejects(()=>protectLegacy('a',options),/blocked/);
  assert.equal(s.getItem(account('a')),null);assert.equal(s.getItem(account('a')+':repair-original'),'b');
  assert.equal((await vault.read('a')).entries.length,2);
  s.removeItem=remove;assert.equal(await protectLegacy('a',options),1);
  assert.equal((await vault.read('a')).entries.length,2);
});
test('missing marked archive fails closed and validation rejects unknown fields or foreign account',async()=>{
  const {s,options}=fixture([[archiveMarker('a'),'1'],[account('a'),'new']]);
  await assert.rejects(()=>protectLegacy('a',options),/missing/);
  await assert.rejects(()=>historicalRecovery('a',options),/unavailable/);
  assert.equal(s.getItem(account('a')),'new');
  assert.throws(()=>validateArchive({format:'bullioniq-historical-recovery-v1',accountId:'b',entries:[]},'a'));
  assert.throws(()=>validateArchive({format:'bullioniq-historical-recovery-v1',accountId:'a',entries:[{label:'token',raw:'x'}]},'a'));
});
