import test from 'node:test';
import assert from 'node:assert/strict';
import { origin, verifyDeployment } from './verify-deployment.mjs';
const web='https://app.example.test', api='https://api.example.test';
const mock = async (url, options) => {
  assert.equal(options.redirect,'error');
  const headers = url === web ? {'content-security-policy':"default-src 'self'"} : {'cache-control':'no-store','x-frame-options':'DENY'};
  if(options.headers.Origin===web) headers['access-control-allow-origin']=web;
  return new Response(null,{status:200,headers});
};
test('healthy deployment', async()=>assert.ok((await verifyDeployment(web,api,mock)).every(c=>c.passed)));
test('invalid origins rejected',()=>{for(const v of ['http://example.test','https://user@example.test','https://example.test/path','https://example.test/?x=1','https://example.test/#x']) assert.throws(()=>origin(v)); assert.equal(origin(web+'/'),web);});
test('network failure is not success',async()=>assert.ok((await verifyDeployment(web,api,async()=>{throw Error('offline')})).every(c=>!c.passed)));
test('readiness 503 and missing headers fail',async()=>{const checks=await verifyDeployment(web,api,async()=>new Response(null,{status:503}));assert.ok(checks.every(c=>!c.passed));});
test('wildcard CORS rejected',async()=>{const checks=await verifyDeployment(web,api,async()=>new Response(null,{headers:{'access-control-allow-origin':'*'}}));assert.equal(checks[3].passed,false);assert.equal(checks[4].passed,false);});

test('cleanup failure produces exactly one failed result per probe', async () => {
  const checks = await verifyDeployment(web, api, async (url, options) => {
    const response = await mock(url, options);
    return { status: response.status, headers: response.headers, body: { cancel: async () => { throw new Error('cleanup failed'); } } };
  });
  assert.equal(checks.length, 5);
  assert.equal(new Set(checks.map(c => c.name)).size, 5);
  assert.ok(checks.every(c => !c.passed));
});
