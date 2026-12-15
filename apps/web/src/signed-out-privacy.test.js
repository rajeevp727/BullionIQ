import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAnonymousUserData, saveAnonymousUserData, migrateLegacyUserDataOnce, loadAccountUserData, DEFAULT_USER_DATA } from './cloud-data.js';
const base='bullioniq:user-data:v1', migration=base+':legacy-migrated-to', legacyPurchases='bullioniq:purchases:v1';
const account=id=>base+':account:'+id;
const p={id:'p',date:'2026-12-01',metal:'gold',weightGrams:1,totalPaid:100};
const raw=JSON.stringify({profile:{name:'Private',dob:''},targets:{gold:2,silver:200},purchases:[p]});
function storage(entries=[]) {
 const map=new Map(entries);return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
}
test('unclaimed legacy remains available and writable until migration',()=>{
 const s=storage([[base,raw]]);
 assert.equal(loadAnonymousUserData(s).profile.name,'Private');
 saveAnonymousUserData({...DEFAULT_USER_DATA,purchases:[p]},s);
 assert.equal(loadAnonymousUserData(s).purchases.length,1);
});
test('migrated or reserved legacy is hidden and immutable while signed out',()=>{
 for(const marker of [migration,migration+':owner']){
  const s=storage([[base,raw],[legacyPurchases,JSON.stringify([p])],[marker,'a']]);
  const before=[...s.map];
  assert.deepEqual(loadAnonymousUserData(s),DEFAULT_USER_DATA);
  assert.throws(()=>saveAnonymousUserData(DEFAULT_USER_DATA,s),/Sign in/);
  assert.deepEqual([...s.map],before);
 }
});
test('owner can finish reserved migration but another account cannot read damaged legacy',()=>{
 const s=storage([[base,'{'],[migration+':owner','a'],[account('b'),raw]]);
 assert.equal(migrateLegacyUserDataOnce('b',s).profile.name,'Private');
 assert.throws(()=>migrateLegacyUserDataOnce('a',s),/preserved/);
 s.setItem(base,raw);
 assert.equal(migrateLegacyUserDataOnce('a',s).purchases.length,1);
 assert.equal(s.getItem(migration),'a');
 assert.equal(loadAccountUserData('b',s).purchases.length,1);
});
test('conflicting markers fail closed for migration and anonymous writes',()=>{
 const s=storage([[base,raw],[migration,'a'],[migration+':owner','b']]);
 assert.deepEqual(loadAnonymousUserData(s),DEFAULT_USER_DATA);
 assert.throws(()=>migrateLegacyUserDataOnce('a',s),/ownership conflict/);
 assert.throws(()=>saveAnonymousUserData(DEFAULT_USER_DATA,s),/Sign in/);
});
