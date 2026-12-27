import test from 'node:test';
import assert from 'node:assert/strict';
import {saveLocalUserData,saveAccountUserData} from './cloud-data.js';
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
