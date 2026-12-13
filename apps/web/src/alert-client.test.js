import test from 'node:test';
import assert from 'node:assert/strict';
import { alertRequest, normalizeAlertPreferences } from './alert-client.js';
const prefs = {gold:{enabled:true,dipPct:'0.1'},silver:{enabled:false,dipPct:100},monthlyReminder:true};
const base = 'https://api.example.test';
test('normalizes threshold boundaries and rejects malformed values',()=>{
  assert.equal(normalizeAlertPreferences(prefs).gold.dipPct,0.1);
  for(const dipPct of [0,-1,101,'',null,Infinity,true]) assert.throws(()=>normalizeAlertPreferences({...prefs,gold:{enabled:true,dipPct}}));
});
test('sends bearer and revision only to configured origin',async()=>{
  const result=await alertRequest(base,'token','preferences',{revision:'r',preferences:prefs},async(url,opts)=>{
    assert.equal(url,base+'/api/me/alerts/preferences');
    assert.equal(opts.headers.Authorization,'Bearer token');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.method,'PUT');
    assert.equal(JSON.parse(opts.body).revision,'r');
    return {ok:true,json:async()=>({revision:'next',preferences:prefs})};
  });
  assert.equal(result.revision,'next');
});
test('fails closed on invalid origins, expired session and conflicts',async()=>{
  for(const origin of ['http://evil.test','https://api.example.test/path','https://u:p@api.example.test']) await assert.rejects(alertRequest(origin,'token','history',undefined,()=>{throw Error('unexpected fetch')}),/origin/);
  await assert.rejects(alertRequest(base,'','history'),/Sign in/);
  for(const [status,pattern] of [[401,/expired/],[409,/Reload/],[503,/unavailable/]]) await assert.rejects(alertRequest(base,'token','history',undefined,async()=>({status,ok:false})),pattern);
  await assert.rejects(alertRequest(base,'token','history',undefined,async()=>({ok:true,json:async()=>({})})),/Invalid alert history/);
});
