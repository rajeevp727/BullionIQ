import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_USER_DATA,saveLocalUserData,migrateLegacyUserDataOnce,loadAccountUserData,hasPendingProfile,hasPendingTargets,loadDeletedPurchaseIds,loadPendingPurchaseIds} from './cloud-data.js';
const base='bullioniq:user-data:v1', key=base+':account:a', marker=base+':legacy-migrated-to';
const ledger={...DEFAULT_USER_DATA,profile:{name:'Owner',dob:''},targets:{gold:3,silver:250},purchases:[{id:'legacy',metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100}]};
function setup(){
 const map=new Map();
 const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
 saveLocalUserData(ledger,storage);return {map,storage};
}
test('legacy migration recovers interrupted writes without losing pending settings',()=>{
 for(const failedKey of [key,key+':pending-purchases',key+':deleted-purchases',key+':pending-profile',key+':pending-targets',marker]){
  const {storage}=setup();const write=storage.setItem;
  storage.setItem=(k,v)=>{if(k===failedKey)throw Error('quota');write(k,v);};
  assert.throws(()=>migrateLegacyUserDataOnce('a',storage),/quota/);
  assert.equal(storage.getItem(marker+':owner'),'a');
  assert.deepEqual(migrateLegacyUserDataOnce('b',storage),DEFAULT_USER_DATA);
  storage.setItem=write;
  assert.deepEqual(migrateLegacyUserDataOnce('a',storage),ledger);
  assert.deepEqual(loadAccountUserData('a',storage),ledger);
  assert.equal(hasPendingProfile('a',storage),true);
  assert.equal(hasPendingTargets('a',storage),true);
  assert.deepEqual(loadPendingPurchaseIds('a',storage),['legacy']);
  assert.equal(storage.getItem(marker),'a');
  assert.equal(storage.getItem(key+':mutation-journal'),null);
 }
});
test('invalid pending flags and blank deletion metadata fail closed',()=>{
 const {storage,map}=setup();migrateLegacyUserDataOnce('a',storage);
 for(const [suffix,read] of [[':pending-profile',hasPendingProfile],[':pending-targets',hasPendingTargets],[':deleted-purchases',loadDeletedPurchaseIds]]){
  for(const value of ['','true','garbage']){
   storage.setItem(key+suffix,value);const before=[...map];
   assert.throws(()=>read('a',storage));
   assert.deepEqual([...map],before);
  }
 }
});
test('migration journal allocation failure is retryable and reserves ownership',()=>{
 const {storage}=setup();const write=storage.setItem;
 storage.setItem=(k,v)=>{if(k===key+':mutation-journal')throw Error('quota');write(k,v);};
 assert.throws(()=>migrateLegacyUserDataOnce('a',storage),/quota/);
 assert.equal(storage.getItem(key),null);
 assert.deepEqual(migrateLegacyUserDataOnce('b',storage),DEFAULT_USER_DATA);
 storage.setItem=write;
 assert.deepEqual(migrateLegacyUserDataOnce('a',storage),ledger);
});
