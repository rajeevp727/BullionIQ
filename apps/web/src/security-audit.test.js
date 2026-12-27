import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateLegacyUserDataOnce, loadAnonymousUserData, DEFAULT_USER_DATA } from './cloud-data.js';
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
test('authentication fetches disallow redirects and caching',async()=>{
  const calls=[];
  const fetcher=async(url,options)=>{
    calls.push({url,options});
    const body=url.endsWith('/verify')?{authCode:'code'}:url.endsWith('/exchange')?{accessToken:'a',refreshToken:'r'}:url.endsWith('/auth/me')?{id:'alice',appId:'bullioniq',role:'BullionIQ'}:{...DEFAULT_USER_DATA,userId:'alice',revision:'r1'};
    return {ok:true,status:200,json:async()=>body};
  };
  await requestEmailOtp('https://identity.example.test','alice@example.test','bullioniq',fetcher);
  await signInWithEmailOtp('https://identity.example.test',{email:'alice@example.test',appId:'bullioniq',otp:'123456'},fetcher);
  await validateAuthSession('https://identity.example.test',{accessToken:'a'},fetcher);
  await logoutAuthSession('https://identity.example.test',{accessToken:'a'},fetcher);
  assert.equal(calls.length,5);
  assert.ok(calls.every(x=>x.options.redirect==='error'&&x.options.cache==='no-store'));
});
