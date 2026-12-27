import test from 'node:test';
import assert from 'node:assert/strict';
import {origin,verifyDeployment} from './verify-deployment.mjs';
const web='https://app.example.test';
const mock=async(url,options)=>{
 assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.ok(url.startsWith(web));assert.equal(options.method,'GET');
 const headers=url===web+'/'?{'content-security-policy':"connect-src 'self' https://auth.trisend.rajeevstech.in;",'x-frame-options':'DENY','x-content-type-options':'nosniff'}:{'content-type':'application/json'};
 return new Response(null,{status:200,headers});
};
test('static web and public market paths pass with no API calls',async()=>{const checks=await verifyDeployment(web,mock);assert.equal(checks.length,3);assert.ok(checks.every(c=>c.passed));});
test('invalid origins rejected',()=>{for(const v of ['http://example.test','https://user@example.test','https://example.test/path','https://example.test/?x=1','https://example.test/#x'])assert.throws(()=>origin(v));assert.equal(origin(web+'/'),web);});
test('network failure is not success',async()=>assert.ok((await verifyDeployment(web,async()=>{throw Error('offline')})).every(c=>!c.passed)));
test('503 or missing headers fail',async()=>assert.ok((await verifyDeployment(web,async()=>new Response(null,{status:503}))).every(c=>!c.passed)));
test('market endpoints must not return HTML fallback',async()=>{const checks=await verifyDeployment(web,async(url,opts)=>url===web+'/'?mock(url,opts):new Response('html',{headers:{'content-type':'text/html'}}));assert.deepEqual(checks.map(c=>c.passed),[true,false,false]);});
test('cleanup failure produces one failed result per probe',async()=>{const checks=await verifyDeployment(web,async(url,opts)=>{const r=await mock(url,opts);return {status:r.status,headers:r.headers,body:{cancel:async()=>{throw Error('cleanup');}}};});assert.equal(checks.length,3);assert.ok(checks.every(c=>!c.passed));});

test('shared sync CSP accepts one exact Workers HTTPS origin only', async()=>{
 const {validSyncConnectPolicy}=await import('./verify-deployment.mjs');
 assert.equal(validSyncConnectPolicy("connect-src 'self' https://auth.trisend.rajeevstech.in https://bullioniq-sync.example.workers.dev;"),true);
 for(const value of ["https://*.workers.dev","https://evil.test","http://test.workers.dev","https://test.workers.dev/path","https://a.workers.dev https://b.workers.dev"]) {
  assert.equal(validSyncConnectPolicy("connect-src 'self' https://auth.trisend.rajeevstech.in "+value+";"),false);
 }
});
