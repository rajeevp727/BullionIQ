import test from 'node:test';
import assert from 'node:assert/strict';
import { yesterday, collectPreviousCityRates, validPreviousCityRates, cityDailyDifference } from '../src/city-history.js';

const today = '2026-12-28', priorDay = '2026-12-27';
const row = {date:priorDay,gold24:12595,gold22:11545,gold18:9446,silver:160};
const old = {asOfDate:priorDay,cities:{hyderabad:row}};
const previousCityRates = collectPreviousCityRates(old,today);
const current = {...row,date:today,gold24:12720,gold22:11660,gold18:9540,silver:157};
const report = {asOfDate:today,cities:{hyderabad:current},previousCityRates};

test('strict yesterday calendar date across month and year boundaries',()=>{
  assert.equal(yesterday('2027-01-01'),'2026-12-31');
  assert.equal(yesterday('2024-03-01'),'2024-02-29');
  assert.equal(yesterday('2026-02-30'),null);
});
test('signed daily difference for every displayed unit and unchanged rate',()=>{
  for (const [field,multiplier,expected] of [['gold24',1,125],['gold22',1,115],['gold18',1,94],['silver',1,-3],['silver',1000,-3000]])
    assert.equal(cityDailyDifference(report,today,'hyderabad',field,multiplier),expected);
  assert.equal(cityDailyDifference({...report,cities:{hyderabad:{...row,date:today}}},today,'hyderabad','silver'),0);
  assert.equal(cityDailyDifference({...report,cities:{hyderabad:{...current,silver:160.01}}},today,'hyderabad','silver'),0.01);
});
test('same-day rerun preserves yesterday, next day rolls forward, missing days do not fabricate',()=>{
  assert.deepEqual(collectPreviousCityRates(report,today),previousCityRates);
  assert.deepEqual(collectPreviousCityRates(report,'2026-12-29'),{gold:{hyderabad:current},silver:{hyderabad:current}});
  assert.deepEqual(collectPreviousCityRates(report,'2026-12-30'),{gold:{},silver:{}});
});
test('gold and silver dates are independent; no fallback to other city, date or source',()=>{
  const different={...report,cities:{hyderabad:{...current,silverDate:priorDay}}};
  assert.equal(cityDailyDifference(different,today,'hyderabad','silver'),null);
  assert.equal(cityDailyDifference(different,today,'hyderabad','gold24'),125);
  assert.equal(cityDailyDifference({...report,offline:true},today,'hyderabad','gold24'),null);
  assert.equal(cityDailyDifference(report,'2026-12-29','hyderabad','gold24'),null);
  assert.equal(cityDailyDifference(report,today,'warangal','gold24'),null);
  assert.equal(cityDailyDifference({...report,previousCityRates:undefined},today,'hyderabad','gold24'),null);
  assert.equal(cityDailyDifference({...report,cities:{hyderabad:{...current,indicative:true}}},today,'hyderabad','gold24'),null);
  assert.equal(cityDailyDifference({...report,previousCityRates:{gold:{hyderabad:{...row,date:'2026-12-26'}}}},today,'hyderabad','gold24'),null);
  assert.equal(cityDailyDifference({...report,cities:{hyderabad:{...current,indicative:true,gold24:null}}},today,'hyderabad','gold24'),null);
});
test('independent previous silver date and strict public history schema',()=>{
  const mixed = {...current,silverDate:priorDay};
  const previous = collectPreviousCityRates({asOfDate:today,cities:{hyderabad:mixed}},today);
  assert.deepEqual(previous.gold,{});
  assert.deepEqual(previous.silver,{hyderabad:mixed});
  assert.ok(validPreviousCityRates(previous,today));
  assert.ok(validPreviousCityRates(previousCityRates,today));
  assert.ok(!validPreviousCityRates({...previousCityRates,secret:'private'},today));
  assert.ok(!validPreviousCityRates({gold:{unknown:row},silver:{}},today));
  assert.ok(!validPreviousCityRates({gold:{hyderabad:{...row,extra:'private'}},silver:{}},today));
  assert.ok(!validPreviousCityRates({gold:{hyderabad:current},silver:{}},today));
});
