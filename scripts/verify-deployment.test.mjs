import test from 'node:test';
import assert from 'node:assert/strict';
import {origin,verifyDeployment,validFullCsp,validSecurityHeaders} from './verify-deployment.mjs';
import {readFileSync} from 'node:fs';
const policy=JSON.parse(readFileSync(new URL('../apps/web/public/staticwebapp.config.json',import.meta.url),'utf8')).globalHeaders;
const web='https://app.example.test';
const mock=async(url,options)=>{
 assert.equal(options.redirect,'error');assert.equal(options.cache,'no-store');assert.ok(url.startsWith(web));assert.equal(options.method,'GET');
 const headers=url===web+'/'?policy:{'content-type':'application/json'};
 return new Response(null,{status:200,headers});
};
test('static web and public market paths pass with no API calls',async()=>{const checks=await verifyDeployment(web,mock);assert.equal(checks.length,3);assert.ok(checks.every(c=>c.passed));});
test('invalid origins rejected',()=>{for(const v of ['http://example.test','https://user@example.test','https://example.test/path','https://example.test/?x=1','https://example.test/#x'])assert.throws(()=>origin(v));assert.equal(origin(web+'/'),web);});
test('network failure is not success',async()=>assert.ok((await verifyDeployment(web,async()=>{throw Error('offline')})).every(c=>!c.passed)));
test('503 or missing headers fail',async()=>assert.ok((await verifyDeployment(web,async()=>new Response(null,{status:503}))).every(c=>!c.passed)));
test('market endpoints must not return HTML fallback',async()=>{const checks=await verifyDeployment(web,async(url,opts)=>url===web+'/'?mock(url,opts):new Response('html',{headers:{'content-type':'text/html'}}));assert.deepEqual(checks.map(c=>c.passed),[true,false,false]);});
test('cleanup failure produces one failed result per probe',async()=>{const checks=await verifyDeployment(web,async(url,opts)=>{const r=await mock(url,opts);return {status:r.status,headers:r.headers,body:{cancel:async()=>{throw Error('cleanup');}}};});assert.equal(checks.length,3);assert.ok(checks.every(c=>!c.passed));});

test('shared sync CSP allows only the existing TriSend and exact GitHub HTTPS origins', async()=>{
 const {validSyncConnectPolicy}=await import('./verify-deployment.mjs');
 assert.equal(validSyncConnectPolicy("connect-src 'self' https://auth.trisend.rajeevstech.in https://api.github.com;"),true);
 for(const value of ["https://*.workers.dev","https://evil.test","https://sync.example.workers.dev","https://auth.trisend.rajeevstech.in"])assert.equal(validSyncConnectPolicy("connect-src 'self' https://auth.trisend.rajeevstech.in https://api.github.com "+value+";"),false);
});
test('full deployed security policy rejects weakened, duplicate and extra CSP directives',()=>{
 const good=policy['Content-Security-Policy'];
 assert.equal(validFullCsp(good),true);
 for(const bad of [good.replace("script-src 'self'","script-src 'self' 'unsafe-inline'"),good.replace("frame-ancestors 'none'","frame-ancestors *"),good+"; script-src 'self'",good+"; worker-src *",good.replace("object-src 'none'","")])assert.equal(validFullCsp(bad),false);
 for(const name of Object.keys(policy)){const h=new Headers(policy);h.delete(name);assert.notEqual(validSecurityHeaders(h),true);}
 const h=new Headers(policy);h.set('Strict-Transport-Security','max-age=30');assert.equal(validSecurityHeaders(h),false);
});
test('live publication must match the specifically configured sync origin',()=>{
 const configured=policy['Content-Security-Policy'].replace("connect-src 'self' https://auth.trisend.rajeevstech.in https://api.github.com;","connect-src 'self' https://auth.trisend.rajeevstech.in https://sync.example.workers.dev;");
 assert.equal(validSecurityHeaders(new Headers(policy),configured),false);
 const h=new Headers({...policy,'Content-Security-Policy':configured});
 assert.equal(validSecurityHeaders(h,configured),false);
});
