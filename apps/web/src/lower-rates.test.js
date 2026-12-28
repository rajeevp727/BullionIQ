import test from 'node:test';
import assert from 'node:assert/strict';
import {lowerRates} from './lower-rates.js';
const day='2026-12-28';
const a={date:day,gold24:12595,gold22:11545,gold18:9446,silver:160};
const b={...a,gold24:12600,silver:159};
const report={asOfDate:day,cities:{hyderabad:a,warangal:b,mumbai:b,pune:a,delhi:a}};
test('lowest varies by state and metal, single cities excluded',()=>{
  assert.deepEqual(lowerRates(report,day,'gold'),new Set(['hyderabad','pune']));
  assert.deepEqual(lowerRates(report,day,'silver'),new Set(['warangal','mumbai']));
});
test('ties, incomplete, invalid and indicative rates have no marker',()=>{
  for(const warangal of [a,undefined,{...b,indicative:true},{...b,gold24:NaN},{...a,gold24:12595.001}])
    assert.equal(lowerRates({...report,cities:{hyderabad:a,warangal}},day,'gold').size,0);
});
test('check the date for each metal and withhold comparisons offline',()=>{
  const data={...report,cities:{hyderabad:a,warangal:{...b,silverDate:'2026-12-25'}}};
  assert.equal(lowerRates(data,day,'silver').size,0);
  assert.ok(lowerRates(data,day,'gold').has('hyderabad'));
  assert.equal(lowerRates(data,'2026-12-29','gold').size,0);
  assert.equal(lowerRates({...data,offline:true},day,'gold').size,0);
});
