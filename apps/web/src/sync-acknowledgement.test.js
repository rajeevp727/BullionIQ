import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_USER_DATA,saveAccountUserData,loadAccountUserData,recordPendingPurchases,recordPurchaseDeletions,setPendingProfile,setPendingTargets,hasPendingProfile,hasPendingTargets,loadPendingPurchaseIds,loadDeletedPurchaseIds,commitSyncAcknowledgement,recoverAccountMutation,commitAccountMutation} from './cloud-data.js';
const purchase=id=>({id,metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100});
const ledger={...DEFAULT_USER_DATA,purchases:[purchase('a'),purchase('b')]};
const ack={pendingPurchaseIds:['a'],deletedPurchaseIds:['old'],profile:true,targets:true};
const key='bullioniq:user-data:v1:account:user';
function setup(){
 const map=new Map();
 const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
 saveAccountUserData('user',ledger,storage);
 recordPendingPurchases('user',[],ledger.purchases,storage);
 recordPurchaseDeletions('user',[purchase('old'),purchase('other')],[],storage);
 setPendingProfile('user',true,storage);setPendingTargets('user',true,storage);
 saveAccountUserData('other',ledger,storage);
 return {storage,map};
}
function verify(storage,next){
 assert.deepEqual(loadAccountUserData('user',storage),next);
 assert.deepEqual(loadPendingPurchaseIds('user',storage),['b']);
 assert.deepEqual(loadDeletedPurchaseIds('user',storage),['other']);
 assert.equal(hasPendingProfile('user',storage),false);
 assert.equal(hasPendingTargets('user',storage),false);
 assert.equal(storage.getItem(key+':mutation-journal'),null);
 assert.deepEqual(loadAccountUserData('other',storage),ledger);
}
test('acknowledgement preserves unrelated markers and isolates accounts',()=>{
 const {storage}=setup(); const next={...ledger,profile:{name:'Verified',dob:''}};
 commitSyncAcknowledgement('user',next,ack,storage);verify(storage,next);
});
test('every interrupted acknowledgement write recovers on replay',()=>{
 for(const suffix of ['',':pending-purchases',':deleted-purchases',':pending-profile',':pending-targets']){
  const {storage}=setup();const next={...ledger,profile:{name:'Verified',dob:''}};
  const write=storage.setItem;storage.setItem=(k,v)=>{if(k===key+suffix)throw Error('quota');write(k,v);};
  assert.throws(()=>commitSyncAcknowledgement('user',next,ack,storage),/quota/);
  assert.ok(storage.getItem(key+':mutation-journal'));
  assert.throws(()=>commitAccountMutation('user',ledger,{profile:{name:'Edit',dob:''}},storage),/interrupted/);
  storage.setItem=write;recoverAccountMutation('user',storage);verify(storage,next);
 }
});
test('journal allocation failure leaves prior ledger and all markers untouched',()=>{
 const {storage,map}=setup();const before=[...map];const write=storage.setItem;
 storage.setItem=(k,v)=>{if(k.endsWith(':mutation-journal'))throw Error('quota');write(k,v);};
 assert.throws(()=>commitSyncAcknowledgement('user',ledger,ack,storage),/quota/);
 assert.deepEqual([...map],before);
});
test('journal removal failure replays idempotently',()=>{
 const {storage}=setup();const remove=storage.removeItem;
 storage.removeItem=()=>{throw Error('interrupted');};
 assert.throws(()=>commitSyncAcknowledgement('user',ledger,ack,storage),/interrupted/);
 storage.removeItem=remove;recoverAccountMutation('user',storage);verify(storage,ledger);
});
