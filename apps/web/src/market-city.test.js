import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultCity, storedCity, rememberCity} from './market-city.js';
test('default and validated city preferences, no coordinates stored',()=>{
  const data=new Map();
  const context={localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}};
  assert.equal(storedCity(context)??defaultCity,'hyderabad');
  assert.equal(rememberCity('pune',context),true);
  assert.equal(storedCity(context),'pune');
  assert.equal(rememberCity('17.4,78.5',context),false);
  assert.equal(storedCity(context),'pune');
  assert.equal(data.size,1);
  assert.equal(storedCity({get localStorage(){throw Error('blocked');}}),null);
});
