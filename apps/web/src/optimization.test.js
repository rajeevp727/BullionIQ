import test from 'node:test';
import assert from 'node:assert/strict';
import { filterPortfolio, paginatePortfolio, portfolioView, portfolioTotals } from './portfolio-view.js';
import { mergeUserData, DEFAULT_USER_DATA } from './cloud-data.js';
const records=Array.from({length:5000},(_,i)=>({id:String(i),metal:i%2?'gold':'silver',date:'2026-12-'+String(i%28+1).padStart(2,'0'),weightGrams:0.123,totalPaid:100.01,jeweller:i%2?'Alpha':'Beta'}));
test('5000-record portfolio preserves ordering, pagination, counts and integer totals',()=>{
 const before=records.map(x=>x.id);
 const filtered=filterPortfolio(records,{query:'ALPHA',metal:'gold',sort:'oldest'});
 assert.equal(filtered.length,2500);
 for(const page of [1,2,250,999]){
   assert.deepEqual(paginatePortfolio(filtered,page),portfolioView(records,{query:'ALPHA',metal:'gold',sort:'oldest',page}));
 }
 assert.deepEqual(portfolioTotals(records),{spend:500050,gold:307.5,silver:307.5});
 assert.deepEqual(records.map(x=>x.id),before);
});
test('5000-record merge preserves pending edits, remote changes, deletions and ordering',()=>{
 const local=records.map(x=>({...x,totalPaid:200}));
 const pending=local.filter((_,i)=>i%2===0).map(x=>x.id);
 const deleted=['0','1'];
 const result=mergeUserData({...DEFAULT_USER_DATA,purchases:records},{...DEFAULT_USER_DATA,purchases:local},{pendingPurchaseIds:pending,deletedPurchaseIds:deleted});
 assert.equal(result.purchases.length,4998);
 for(const p of result.purchases)assert.equal(p.totalPaid,Number(p.id)%2===0?200:100.01);
 assert.ok(result.purchases.every((p,i,a)=>i===0||a[i-1].date>=p.date));
});
