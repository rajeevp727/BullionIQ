import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAlertPreferences } from './alert-client.js';
const prefs = {gold:{enabled:true,dipPct:'0.1'},silver:{enabled:false,dipPct:100},monthlyReminder:true};
test('normalizes threshold boundaries and rejects malformed values',()=>{
  assert.equal(normalizeAlertPreferences(prefs).gold.dipPct,0.1);
  for(const dipPct of [0,-1,101,'',null,Infinity,true]) assert.throws(()=>normalizeAlertPreferences({...prefs,gold:{enabled:true,dipPct}}));
});
