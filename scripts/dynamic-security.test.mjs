import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createIdentityStub, requestLoopback, parseListeningLine, GROUPS } from './dynamic-security.mjs';

test('fixture accepts only loopback dynamic listening records and valid ports', () => {
  assert.deepEqual(parseListeningLine(JSON.stringify({Message:'Now listening on: https://127.0.0.1:12345'})),{protocol:'https',port:12345});
  assert.deepEqual(parseListeningLine('Now listening on: http://127.0.0.1:54321'),{protocol:'http',port:54321});
  for (const line of ['Now listening on: https://0.0.0.0:80', 'Now listening on: https://127.0.0.1:0',
    'Now listening on: https://127.0.0.1:65536', 'Now listening on: https://example.test:443',
    'unrelated Now listening on: https://127.0.0.1:80']) assert.equal(parseListeningLine(line),null);
});
test('transport rejects external paths and invalid ports without connecting', async () => {
  for (const args of [{port:0,path:'/health'},{port:65536,path:'/health'},{port:443,path:'https://example.test'},
    {port:443,path:'//example.test/health'},{port:443,path:'/bad\r\nInjected: x'}])
    await assert.rejects(requestLoopback(args), /INVALID_LOOPBACK_REQUEST/);
});
test('loopback stub returns isolated identities and never follows redirects in transport', async () => {
  const stub = await createIdentityStub();
  try {
    const req = (path,token) => requestLoopback({port:stub.port,path,headers:token ? {Authorization:'Bearer '+token}:{}});
    assert.equal((await req('/health')).status,200);
    stub.state.health=false; assert.equal((await req('/health')).status,503);
    const a=JSON.parse((await req('/auth/me','f80-alice-synthetic-token')).body);
    const b=JSON.parse((await req('/auth/me','f80-bob-synthetic-token')).body);
    assert.notEqual(a.userId,b.userId);
    assert.equal(a.emailVerified,true); assert.equal(b.emailVerified,false);
    assert.equal((await req('/auth/me','invalid')).status,401);
    const redirect=await req('/auth/me','f80-redirect');
    assert.equal(redirect.status,302); assert.equal(stub.state.redirectTrapCalls,0);
  } finally { await stub.close(); }
});
test('fixture records rejected unknown provider operation and malformed/error responses',async()=>{
  const stub=await createIdentityStub();
  try {
    const req=(path,token)=>requestLoopback({port:stub.port,path,headers:{Authorization:'Bearer '+token}});
    assert.equal((await req('/other','fake')).status,404);
    assert.equal(stub.state.unexpectedCalls,1);
    assert.equal((await req('/auth/me','f80-provider-unavailable')).status,503);
    const malformed=await req('/auth/me','f80-malformed-provider'); assert.equal(malformed.status,200);
    assert.throws(()=>JSON.parse(malformed.body));
    assert.equal(JSON.parse((await req('/auth/me','f80-wrong-role')).body).role,'OtherRole');
    assert.equal(JSON.parse((await req('/auth/me','f80-wrong-app')).body).appId,'other-app');
  } finally { await stub.close(); }
});
test('CLI refuses external targets and does not print arguments',()=>{
  const p=fileURLToPath(new URL('./dynamic-security.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[p,'https://private.example.test/secret'],{encoding:'utf8',timeout:5000});
  assert.equal(result.status,1); assert.match(result.stderr,/NO_EXTERNAL_TARGET_ARGUMENTS/);
  assert.ok(!result.stderr.includes('private.example.test'));
});
test('dynamic gate defines all twelve unique mandatory probe groups',()=>{
  assert.equal(GROUPS.length,15); assert.equal(new Set(GROUPS).size,GROUPS.length);
  assert.ok(GROUPS.includes('request_size_limit')&&GROUPS.includes('backup_account_isolation')&&GROUPS.includes('sensitive_log_redaction'));
});

test('raw duplicate Authorization request includes mandatory Host and preserves both values on wire',async()=>{
  let raw;
  const server=createServer((req,res)=>{raw=req.rawHeaders;res.end('ok');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const port=server.address().port;
    const response=await requestLoopback({port,path:'/',headers:['Authorization','Bearer one','Authorization','Bearer two']});
    assert.equal(response.status,200);
    assert.equal(raw.filter((v,i)=>i%2===0&&v.toLowerCase()==='authorization').length,2);
    const index=raw.findIndex((v,i)=>i%2===0&&v.toLowerCase()==='host');
    assert.equal(raw[index+1],'127.0.0.1:'+port);
  } finally { server.closeAllConnections(); await new Promise(resolve=>server.close(resolve)); }
});
