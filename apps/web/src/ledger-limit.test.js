import test from 'node:test';
import assert from 'node:assert/strict';
import {saveLocalUserData,saveAccountUserData,mergeUserData,fetchUserData,saveUserData,reconcileAndSave} from './cloud-data.js';
const ledger=(n,start=0)=>({purchases:Array.from({length:n},(_,i)=>({id:String(i+start),metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100}))});
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),m};};
test('local and account writes accept 4999 and 5000, reject 5001 without changing stored bytes',()=>{
 const s=storage();
 for(const n of [4999,5000]){assert.equal(saveLocalUserData(ledger(n),s).purchases.length,n);assert.equal(saveAccountUserData('alice',ledger(n),s).purchases.length,n);}
 const before=[...s.m];
 assert.throws(()=>saveLocalUserData(ledger(5001),s),/limit/i);
 assert.throws(()=>saveAccountUserData('alice',ledger(5001),s),/limit/i);
 assert.deepEqual([...s.m],before);
});
test('merged ledger rejects overflow but permits deduplication and deletion at capacity',()=>{
 assert.throws(()=>mergeUserData(ledger(5000),ledger(1,5000)),/limit/i);
 assert.equal(mergeUserData(ledger(5000),ledger(1)).purchases.length,5000);
 assert.equal(mergeUserData(ledger(5000),ledger(1,5000),{deletedPurchaseIds:['0']}).purchases.length,5000);
});
test('oversized cloud reads and writes fail without truncation',async()=>{
 const fetcher=async()=>({ok:true,json:async()=>({profile:{name:'',dob:null},targets:{gold:2,silver:200},userId:'alice',revision:'r1',...ledger(5001)})});
 await assert.rejects(fetchUserData('https://api.example.test','token',fetcher),/limit/i);
 await assert.rejects(saveUserData('https://api.example.test','token',ledger(5001),()=>{throw Error('unexpected request');}),/limit/i);
 await assert.rejects(saveUserData('https://api.example.test','token',ledger(1),fetcher),/limit/i);
});
test('reconciliation overflow does not issue PUT',async()=>{
 let calls=0;
 await assert.rejects(reconcileAndSave('https://api.example.test','token',ledger(1,5000),{},async(_,opts)=>{calls++;assert.notEqual(opts.method,'PUT');return {ok:true,json:async()=>({profile:{name:'',dob:null},targets:{gold:2,silver:200},userId:'alice',...ledger(5000),revision:'r1'})};}),/limit/i);
 assert.equal(calls,1);
});
