import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSettings} from './settings-validation.js';
test('settings preserve valid preferences and boundary targets',()=>{
 assert.deepEqual(validateSettings({name:' Raja ',dob:'2000-02-29'},{gold:'0',silver:'100000'}),{profile:{name:'Raja',dob:'2000-02-29'},targets:{gold:0,silver:100000}});
 assert.equal(validateSettings({name:'',dob:''},{gold:2,silver:200}).profile.dob,'');
});
test('settings reject invalid dates, names and targets',()=>{
 for(const dob of ['2026-02-30','bad','0000-01-01']) assert.throws(()=>validateSettings({name:'A',dob},{gold:2,silver:200}));
 for(const gold of ['',-1,100001,Infinity,NaN,true,null]) assert.throws(()=>validateSettings({name:'A',dob:''},{gold,silver:200}));
 assert.throws(()=>validateSettings({name:'x'.repeat(101),dob:''},{gold:2,silver:200}));
});
