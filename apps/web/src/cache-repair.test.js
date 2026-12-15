import test from 'node:test';
import assert from 'node:assert/strict';
import { openAccountRepair, applyAccountRepair, validateRepairLedger } from './cache-repair.js';
const base='bullioniq:user-data:v1', key=base+':account:a', migration=base+':legacy-migrated-to';
const purchase=i=>({id:String(i),metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100});
const ledger=purchases=>JSON.stringify({profile:{name:'',dob:''},targets:{gold:2,silver:200},purchases});
function storage(entries=[], failKey) {
 const map=new Map([[migration,'a'],[key,'{'],[base+':account:b','other'],...entries]);
 return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>{if(k===failKey)throw Error('quota');map.set(k,v)}};
}
test('repair retains original raw bytes and leaves other account and markers untouched',()=>{
 const s=storage([[key+':pending-purchases','["1"]']]);const snap=openAccountRepair('a',s);
 const next=applyAccountRepair('a',snap,ledger([purchase(1)]),s);
 assert.equal(next.purchases.length,1);assert.equal(s.getItem(key+':repair-original'),'{');
 assert.equal(s.getItem(base+':account:b'),'other');assert.equal(s.getItem(key+':pending-purchases'),'["1"]');
});
test('reject stale snapshot, cross-account scope, missing pending edits and valid cache',()=>{
 const s=storage([[key+':pending-purchases','["1"]']]);const snap=openAccountRepair('a',s);
 assert.throws(()=>applyAccountRepair('b',snap,ledger([]),s),/Account changed/);
 assert.throws(()=>applyAccountRepair('a',snap,ledger([]),s),/pending purchase/);
 s.setItem(key,'[');assert.throws(()=>applyAccountRepair('a',snap,ledger([purchase(1)]),s),/Cache changed/);
 s.setItem(key,ledger([]));assert.throws(()=>openAccountRepair('a',s),/readable/);
 assert.equal(s.getItem(key+':repair-original'),null);
});
test('strict ledger validation covers capacity, duplicates and invalid fields',()=>{
 assert.equal(validateRepairLedger(ledger(Array.from({length:5000},(_,i)=>purchase(i)))).purchases.length,5000);
 for(const data of [ledger(Array.from({length:5001},(_,i)=>purchase(i))),ledger([purchase(1),purchase(1)]),ledger([{...purchase(1),date:'2026-02-30'}]),ledger([{...purchase(1),weightGrams:0}]),'{}','{']) assert.throws(()=>validateRepairLedger(data));
});
test('failed replacement preserves original and backup; earlier backup is never overwritten',()=>{
 const s=storage([],key);const snap=openAccountRepair('a',s);
 assert.throws(()=>applyAccountRepair('a',snap,ledger([]),s),/quota/);
 assert.equal(s.getItem(key),'{');assert.equal(s.getItem(key+':repair-original'),'{');
 assert.throws(()=>applyAccountRepair('a',snap,ledger([]),s),/previous repair backup/);
});
test('invalid migration or metadata prevents repair',()=>{
 for(const entries of [[[migration,null]],[[migration+':owner','b']],[[key+':pending-purchases','{']],[[key+':pending-targets','yes']]]) assert.throws(()=>openAccountRepair('a',storage(entries)));
});
