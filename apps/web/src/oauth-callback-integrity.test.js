import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildOAuthLoginUrl, readOAuthCallback, startOAuthCallbackAttempt, validateAuthSession } from './auth-client.js';

const origin='https://auth.example.test';
const identity={id:'account-a',email:'a@example.test',appId:'bullioniq',role:'BullionIQ'};
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const unexpected=()=>assert.fail('unexpected exchange');

test('Google and Microsoft launch only for the configured BullionIQ app',()=>{
  for(const provider of ['google','microsoft']){
    const url=new URL(buildOAuthLoginUrl(origin,provider,'bullioniq','https://app.example.test/'));
    assert.equal(url.pathname,'/auth/'+provider+'/login');
    assert.equal(url.searchParams.get('appId'),'bullioniq');
    assert.equal(url.searchParams.get('role'),'BullionIQ');
    for(const app of ['other',' bullioniq ','BULLIONIQ','',42])
      assert.throws(()=>buildOAuthLoginUrl(origin,provider,app,'https://app.example.test/'),/application ID is required/);
  }
});

test('malformed, duplicate or contradictory callback parameters never exchange a code',()=>{
  for(const search of ['?auth_code=', '?auth_code=one&auth_code=two','?auth_code=one&error=denied',
    '?error=denied&auth_error=other','?error=denied&error=other','?auth_code=one%20two','?auth_code=one%0A','?auth_code=%00','?error=']){
    assert.deepEqual(readOAuthCallback(search),{authCode:null,authError:'invalid_callback'});
    let cleared=0;
    assert.deepEqual(startOAuthCallbackAttempt(null,search,()=>cleared++,unexpected),{authError:'invalid_callback'});
    assert.equal(cleared,1);
  }
  assert.equal(startOAuthCallbackAttempt(null,'?source=home',unexpected,unexpected),null);
  assert.deepEqual(startOAuthCallbackAttempt(null,'?error=access_denied',()=>{},unexpected),{authError:'access_denied'});
  assert.deepEqual(startOAuthCallbackAttempt(null,'?auth_code=ticket',()=>{throw new Error('cannot clear callback');},unexpected),{authError:'invalid_callback'});
});

test('effect replay shares a single exchange even after the callback URL is cleared',async()=>{
  for(const provider of ['google','microsoft']){
    let cleared=0, calls=0;
    const attempt=startOAuthCallbackAttempt(null,'?auth_code='+provider+'-code',()=>cleared++,async code=>{
      calls++;
      assert.equal(cleared,1,'remove the code before exchanging');
      assert.equal(code,provider+'-code');
      return {accessToken:'access',refreshToken:'refresh'};
    });
    const replay=startOAuthCallbackAttempt(attempt,'',unexpected,unexpected);
    assert.equal(replay,attempt);
    assert.equal(replay.sessionPromise,attempt.sessionPromise);
    const [first,second]=await Promise.all([attempt.sessionPromise,replay.sessionPromise]);
    assert.equal(first,second);
    assert.equal(calls,1);
    assert.equal(cleared,1);
  }
});

test('a failed one-time exchange is shared, not retried during effect replay',async()=>{
  let calls=0;
  const attempt=startOAuthCallbackAttempt(null,'?auth_code=ticket',()=>{},async()=>{
    calls++; throw new Error('expired ticket');
  });
  const replay=startOAuthCallbackAttempt(attempt,'',unexpected,unexpected);
  await Promise.all([
    assert.rejects(attempt.sessionPromise,/expired ticket/),
    assert.rejects(replay.sessionPromise,/expired ticket/)
  ]);
  assert.equal(calls,1);
});

test('session identity must have exact app and role; only validated identity is published',async()=>{
  for(const result of [{id:'account-a'}, {...identity,appId:'other'}, {...identity,role:'Admin'}, {...identity,id:' '}, {...identity,id:' account-a'}]){
    await assert.rejects(validateAuthSession(origin,{accessToken:'access'},async()=>json(result)),/invalid user identity/);
  }
  const result=await validateAuthSession(origin,{accessToken:'access',refreshToken:'refresh',user:{id:'account-a',email:'stale@example.test'}},async()=>json(identity));
  assert.deepEqual(result.user,identity);
  assert.deepEqual(result.session.user,identity);
  for(const user of [null, {id:'account-b'}, {id:'account-a',appId:'other'}, {id:'account-a',role:'Admin'}]){
    await assert.rejects(validateAuthSession(origin,{accessToken:'access',user},async()=>json(identity)),/conflicting session identity/);
  }
});

test('refresh cannot silently change the originating account, and session requests are bounded',async()=>{
  let calls=0;
  await assert.rejects(validateAuthSession(origin,{accessToken:'expired',refreshToken:'refresh',user:{id:'account-b'}},async (url,options)=>{
    calls++;
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.cache,'no-store');
    if(calls===1)return json({},401);
    if(url.endsWith('/auth/refresh'))return json({accessToken:'rotated',refreshToken:'rotated-refresh',user:{id:'account-a'}});
    return json(identity);
  }),/conflicting session identity/);
  assert.equal(calls,3);
  calls=0;
  await assert.rejects(validateAuthSession(origin,{accessToken:'access',refreshToken:'refresh'},async()=>{
    calls++;throw new DOMException('timed out','TimeoutError');
  }),{name:'TimeoutError'});
  assert.equal(calls,1);
});

test('App source retains the callback attempt only until consumed and guards stale publication (not browser execution)',()=>{
  const src=readFileSync(new URL('./App.jsx',import.meta.url),'utf8');
  assert.match(src,/const oauthCallbackRef = useRef\(null\)/);
  assert.match(src,/startOAuthCallbackAttempt\(\s*oauthCallbackRef\.current/);
  assert.match(src,/await attempt\.sessionPromise/);
  assert.match(src,/!cancelled && generation === authAttemptRef\.current/);
  assert.match(src,/oauthCallbackRef\.current = null/);
  assert.match(src,/loadAuthSession\(session, \(\) => !cancelled\)/);
});
