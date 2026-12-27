import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_USER_DATA,migrateLegacyUserDataOnce,loadAccountUserData,recoverAccountMutation,hasUncertainRestore} from './cloud-data.js';
const base='bullioniq:user-data:v1', key=base+':account:a', journal=key+':mutation-journal';
const purchase={id:'old',date:'2026-12-01',metal:'gold',weightGrams:1,totalPaid:100};
function fixture(){
 const original={...DEFAULT_USER_DATA,purchases:[purchase]};
 const map=new Map([[base+':legacy-migrated-to','a'],[key,JSON.stringify(original)],[journal,JSON.stringify({userId:'a',entries:[['',JSON.stringify(DEFAULT_USER_DATA)],[':pending-purchases','[]'],[':deleted-purchases','["old"]'],[':pending-profile','0'],[':pending-targets','0']]})]]);
 return {map,storage:{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)}};
}
test('old interrupted deletion or acknowledgement replays only for its owner',()=>{
 const {map,storage}=fixture();
 assert.equal(migrateLegacyUserDataOnce('b',storage).purchases.length,0);
 assert.ok(map.has(journal));
 assert.deepEqual(migrateLegacyUserDataOnce('a',storage),DEFAULT_USER_DATA);
 assert.equal(map.get(key+':deleted-purchases'),'["old"]');
 assert.equal(map.has(journal),false);
});
test('interrupted legacy replay is retryable without resurrecting the deleted purchase',()=>{
 const {storage,map}=fixture();const write=storage.setItem;
 storage.setItem=(k,v)=>{if(k===key+':deleted-purchases')throw new Error('quota');write(k,v);};
 assert.throws(()=>recoverAccountMutation('a',storage),/quota/);assert.ok(map.has(journal));
 storage.setItem=write;recoverAccountMutation('a',storage);
 assert.equal(loadAccountUserData('a',storage).purchases.length,0);assert.equal(map.has(journal),false);
});
test('foreign journal and uncertain restore are not silently cleared',()=>{
 const {map,storage}=fixture();const data=JSON.parse(map.get(journal));data.userId='b';map.set(journal,JSON.stringify(data));
 const before=[...map];assert.throws(()=>recoverAccountMutation('a',storage),/Invalid local mutation journal/);assert.deepEqual([...map],before);
 map.set(key+':restore-uncertain','1');assert.equal(hasUncertainRestore('a',storage),true);assert.equal(hasUncertainRestore('b',storage),false);
});
