import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { exchangeAuthCode, requestEmailOtp, signInWithEmailOtp, validateAuthSession } from './auth-client.js';

const origin = 'https://auth.example.test';
const email = 'tester@example.test';
const input = {email, appId:'bullioniq', otp:'012345'};
const json = (body, status=200) => new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json'}});
const unexpected = () => assert.fail('unexpected network request');

test('OTP requests reject malformed email/app inputs before any transmission', async () => {
  for (const invalid of [undefined, 42, {}, '', 'two@@example.test', 'no-address', 'a b@example.test', 'a\0@example.test', 'a'.repeat(64)+'@'+'b'.repeat(63)+'.'+'c'.repeat(63)+'.'+'d'.repeat(62)]) {
    await assert.rejects(requestEmailOtp(origin, invalid, input.appId, unexpected), /email address and application ID/);
  }
  for (const appId of [null, 42, {}, '', ' ', 'bullion iq', 'a\0b', 'a'.repeat(129)]) {
    await assert.rejects(requestEmailOtp(origin, email, appId, unexpected), /email address and application ID/);
  }
  for (const otp of [123456, ['123456'], '12345', '1234567', '123456\n', '12345a', '１２３４５６']) {
    await assert.rejects(signInWithEmailOtp(origin, {...input,otp}, unexpected), /six-digit/);
  }
});

test('OTP request accepts maximum email length, preserves trimmed email, bounds POSTs and keeps leading zeros', async () => {
  const boundary = 'a'.repeat(64)+'@'+'b'.repeat(63)+'.'+'c'.repeat(63)+'.'+'d'.repeat(61);
  assert.equal(boundary.length,254);
  const calls = [];
  const fetcher = async (url, options) => {
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    assert.equal(options.cache,'no-store');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.signal.aborted,false);
    calls.push({url,body:JSON.parse(options.body)});
    if(url.endsWith('/request')) return json({message:'If eligible, a code was sent.'},202);
    if(url.endsWith('/verify')) return json({authCode:'one-time-code'});
    return json({accessToken:'access',refreshToken:'refresh'});
  };
  await requestEmailOtp(origin, ' '+boundary+' ', input.appId, fetcher);
  const session = await signInWithEmailOtp(origin,{...input,email:boundary},fetcher);
  assert.equal(session.accessToken,'access');
  assert.deepEqual(calls,[
    {url:origin+'/auth/email-otp/request',body:{email:boundary,appId:input.appId}},
    {url:origin+'/auth/email-otp/verify',body:{email:boundary,appId:input.appId,otp:'012345'}},
    {url:origin+'/auth/exchange',body:{code:'one-time-code',replaceOldest:false}}
  ]);
});

test('malformed successful OTP request responses are rejected rather than advancing to verification', async () => {
  for (const body of [null, [], false, 'accepted', {message:{text:'sent'}}]) {
    await assert.rejects(requestEmailOtp(origin,email,input.appId,async()=>json(body,202)),/invalid OTP request response/);
  }
  await assert.rejects(requestEmailOtp(origin,email,input.appId,async()=>new Response('<html>',{status:200})),/invalid OTP request response/);
});

test('invalid verification code envelopes stop before exchange and invalid session credentials are rejected', async () => {
  for (const body of [null, [], {}, {authCode:42},{authCode:['code']},{authCode:' '},{authCode:'code\n'}]) {
    let calls=0;
    await assert.rejects(signInWithEmailOtp(origin,input,async()=>{calls++; return json(body);}),/did not return an authentication code/);
    assert.equal(calls,1);
  }
  for (const body of [null,[],{}, {accessToken:1,refreshToken:'refresh'},{accessToken:'access',refreshToken:[]},{accessToken:'access token',refreshToken:'refresh'},{accessToken:'access',refreshToken:' '}]) {
    await assert.rejects(exchangeAuthCode(origin,'code',async()=>json(body)),/incomplete session/);
  }
  for (const code of [123,{},' ','one\ncode']) await assert.rejects(exchangeAuthCode(origin,code,unexpected),/authorization code is required/);
  await assert.rejects(validateAuthSession(origin,{accessToken:'access'},async()=>json(null)),/invalid user identity/);
});

test('network errors and invalid error bodies do not trigger retries or exchange', async () => {
  for (const stage of ['request','verify','exchange']) {
    let calls=0;
    const fetcher=async url=>{
      calls++;
      if(url.endsWith('/'+stage)) throw new DOMException('Network timeout','TimeoutError');
      return json({authCode:'one-time-code'});
    };
    const operation=stage==='request' ? requestEmailOtp(origin,email,input.appId,fetcher) : signInWithEmailOtp(origin,input,fetcher);
    await assert.rejects(operation,{name:'TimeoutError'});
    assert.equal(calls,stage==='exchange'?2:1);
  }
  await assert.rejects(requestEmailOtp(origin,email,input.appId,async()=>json({message:{unexpected:true}},429)),/OTP could not be requested/);
  await assert.rejects(signInWithEmailOtp(origin,input,async()=>new Response('<html>',{status:429})),/OTP verification failed/);
});

test('OTP panel source guards duplicate submits, email changes and cancelled account publication (not browser execution)', () => {
  const source=readFileSync(new URL('./App.jsx',import.meta.url),'utf8');
  const panel=source.slice(source.indexOf('function AuthPanel'),source.indexOf('const SettingsPanel = lazy'));
  assert.match(panel,/pendingRef\.current = true;/);
  assert.match(panel,/const requestedEmail = email\.trim\(\)/);
  assert.match(panel,/setEmail\(requestedEmail\)/);
  assert.match(panel,/id="auth-email"[^>]+disabled=\{busy\}/);
  assert.match(panel,/id="auth-otp"[^>]+disabled=\{busy\}/);
  assert.match(panel,/if \(!activeRef\.current\) return;\s*await onAuthenticated\(session, \(\) => activeRef\.current\)/);
  assert.match(source,/if \(!isCurrent\(\)\) return;\s*if \(attempt !== authAttemptRef\.current\) return;/);
});
