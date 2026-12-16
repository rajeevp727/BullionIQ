import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateLegacyUserDataOnce, loadAnonymousUserData, fetchUserData, saveUserData, DEFAULT_USER_DATA } from './cloud-data.js';
import { buildCacheRecoveryExport } from './cache-recovery-export.js';
import { requestEmailOtp, signInWithEmailOtp, validateAuthSession, logoutAuthSession } from './auth-client.js';
const key='bullioniq:user-data:v1';
const marker=key+':legacy-migrated-to';
test('empty or whitespace ownership markers never expose or migrate legacy bytes',()=>{
  for(const suffix of ['',':owner']) for(const malformed of ['', '   ']){
    const map=new Map([[marker+suffix,malformed],[key,JSON.stringify({...DEFAULT_USER_DATA,profile:{name:'Private',dob:''}})]]);
    const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
    const before=[...map];
    assert.equal(loadAnonymousUserData(storage).profile.name,'');
    assert.throws(()=>migrateLegacyUserDataOnce('other',storage),/ownership marker/);
    assert.throws(()=>buildCacheRecoveryExport(null,storage),/No recoverable/);
    assert.throws(()=>buildCacheRecoveryExport('other',storage),/No recoverable/);
    assert.deepEqual([...map],before);
  }
});
test('private data calls reject unsafe origins before transmitting credentials',async()=>{
  let calls=0;
  const fetcher=async()=>{calls++;throw new Error('unexpected network')};
  for(const base of ['http://example.test','https://user@example.test','https://example.test/path','https://example.test/?x=1','https://example.test/#x']){
    await assert.rejects(fetchUserData(base,'secret',fetcher),/Invalid data API origin/);
    await assert.rejects(saveUserData(base,'secret',DEFAULT_USER_DATA,fetcher),/Invalid data API origin/);
  }
  assert.equal(calls,0);
});
test('data and authentication fetches disallow redirects and caching',async()=>{
  const calls=[];
  const fetcher=async(url,options)=>{
    calls.push({url,options});
    const body=url.endsWith('/verify')?{authCode:'code'}:url.endsWith('/exchange')?{accessToken:'a',refreshToken:'r'}:url.endsWith('/auth/me')?{id:'alice',appId:'bullioniq',role:'BullionIQ'}:{...DEFAULT_USER_DATA,userId:'alice',revision:'r1'};
    return {ok:true,status:200,json:async()=>body};
  };
  await fetchUserData('https://api.example.test/','a',fetcher);
  await saveUserData('https://api.example.test','a',DEFAULT_USER_DATA,fetcher);
  await requestEmailOtp('https://identity.example.test','alice@example.test','bullioniq',fetcher);
  await signInWithEmailOtp('https://identity.example.test',{email:'alice@example.test',appId:'bullioniq',otp:'123456'},fetcher);
  await validateAuthSession('https://identity.example.test',{accessToken:'a'},fetcher);
  await logoutAuthSession('https://identity.example.test',{accessToken:'a'},fetcher);
  assert.equal(calls.length,7);
  assert.ok(calls.every(x=>x.options.redirect==='error'&&x.options.cache==='no-store'));
});
