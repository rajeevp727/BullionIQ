import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_USER_DATA,saveAccountUserData,loadAccountUserData,commitAccountMutation,recoverAccountMutation,loadDeletedPurchaseIds,loadPendingPurchaseIds,markUncertainRestore,hasUncertainRestore,clearUncertainRestore} from './cloud-data.js';
const purchase={id:'p',metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100};
function storage(){const map=new Map();return {map,fail:null,getItem:k=>map.get(k)??null,setItem(k,v){if(this.fail===k)throw new Error('quota');map.set(k,String(v));},removeItem:k=>map.delete(k)};}
const key='bullioniq:user-data:v1:account:a';
test('interrupted local mutation resumes without ghost deletions or account leakage',()=>{
 const s=storage(),current=saveAccountUserData('a',{...DEFAULT_USER_DATA,purchases:[purchase]},s);
 saveAccountUserData('b',{...DEFAULT_USER_DATA,purchases:[purchase]},s);
 s.fail=key+':deleted-purchases';
 assert.throws(()=>commitAccountMutation('a',current,{purchases:[]},s),/quota/);
 assert.ok(s.getItem(key+':mutation-journal'));
 s.fail=null;
 assert.throws(()=>commitAccountMutation('a',current,{purchases:[]},s),/interrupted/);
 recoverAccountMutation('a',s);
 assert.deepEqual(loadAccountUserData('a',s).purchases,[]);
 assert.deepEqual(loadDeletedPurchaseIds('a',s),['p']);
 assert.deepEqual(loadPendingPurchaseIds('a',s),[]);
 assert.equal(loadAccountUserData('b',s).purchases.length,1);
 assert.equal(s.getItem(key+':mutation-journal'),null);
});
test('journal creation failure preserves ledger and markers',()=>{
 const s=storage(),current=saveAccountUserData('a',{...DEFAULT_USER_DATA,purchases:[purchase]},s);
 const before=[...s.map];s.fail=key+':mutation-journal';
 assert.throws(()=>commitAccountMutation('a',current,{purchases:[]},s),/quota/);
 assert.deepEqual([...s.map],before);
});
test('uncertain restore prevents edits until explicitly cleared',()=>{
 const s=storage(),current=saveAccountUserData('a',DEFAULT_USER_DATA,s);
 markUncertainRestore('a',s);
 assert.equal(hasUncertainRestore('a',s),true);
 assert.equal(hasUncertainRestore('b',s),false);
 assert.throws(()=>commitAccountMutation('a',current,{purchases:[purchase]},s),/uncertain/);
 clearUncertainRestore('a',s);
 assert.equal(commitAccountMutation('a',current,{purchases:[purchase]},s).purchases.length,1);
});
