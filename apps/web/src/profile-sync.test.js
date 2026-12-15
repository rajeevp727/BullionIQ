import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeUserData, hasPendingProfile, setPendingProfile, migrateLegacyUserDataOnce, saveLocalUserData, reconcileAndSave } from './cloud-data.js';

const profile = (name, dob = '') => ({ profile: { name, dob }, targets: { gold: 2, silver: 200 }, purchases: [] });
function storage() {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,String(v)), removeItem: k => map.delete(k) };
}
test('explicit profile edit can clear both name and date of birth', () => {
  assert.deepEqual(mergeUserData(profile('Remote','2000-01-01'), profile(''), { pendingProfile: true }).profile, { name:'', dob:'' });
});
test('stale local profile does not overwrite newer remote profile without a pending edit', () => {
  assert.deepEqual(mergeUserData(profile('Remote'), profile('Stale'), { pendingProfile: false }).profile, {name:'Remote',dob:''});
});
test('pending profile marker is isolated and survives reload', () => {
  const s = storage();
  setPendingProfile('alice',true,s);
  assert.equal(hasPendingProfile('alice',s),true);
  assert.equal(hasPendingProfile('bob',s),false);
  setPendingProfile('alice',false,s);
  assert.equal(hasPendingProfile('alice',s),false);
});
test('legacy migration marks nonempty profile only for owning account', () => {
  const s = storage();
  saveLocalUserData(profile('Legacy'),s);
  migrateLegacyUserDataOnce('alice',s);
  migrateLegacyUserDataOnce('bob',s);
  assert.equal(hasPendingProfile('alice',s),true);
  assert.equal(hasPendingProfile('bob',s),false);
});
test('reconciliation preserves deliberate profile clearing across revision retry', async () => {
  let reads=0, writes=0;
  const fetcher=async (_,options)=>{
    if(options.method !== 'PUT') return {ok:true,json:async()=>({...profile('Remote'),userId:'alice',revision:'r'+(++reads)})};
    const body=JSON.parse(options.body);
    assert.deepEqual(body.profile,{name:'',dob:''});
    assert.equal(body.revision,'r'+reads);
    if(++writes===1) return {ok:false,status:409,json:async()=>({message:'Conflict'})};
    return {ok:true,json:async()=>({...body,userId:'alice',revision:'saved'})};
  };
  const saved=await reconcileAndSave('https://api.example.test','token',profile(''),{pendingProfile:true},fetcher);
  assert.equal(writes,2);
  assert.equal(saved.profile.name,'');
});
