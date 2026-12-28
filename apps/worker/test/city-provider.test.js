import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCity} from '../src/city-provider.js';
const gold = "Gold Rate in Hyderabad Today's gold price in Hyderabad stands at ₹12,595 per gram for 24 karat gold (99.9% purity), ₹11,545 per gram for 22 karat gold (91.6% purity), and ₹9,446 per gram for 18 karat gold. 28 December 2026";
const silver = "Silver Rate in Hyderabad The price of silver in Hyderabad today is ₹160 per gram and ₹1,60,000 per kilogram. 28 December 2026";
test('Hyderabad city rates use dated gram and kg quotes',()=>{
  const date='2026-12-28';
  assert.deepEqual(parseCity(gold,silver,date,'hyderabad'),{date,gold24:12595,gold22:11545,gold18:9446,silver:160});
  assert.throws(()=>parseCity(gold,silver,'2026-12-29','hyderabad'));
  assert.throws(()=>parseCity(gold,silver.replace('160','165'),date,'hyderabad'));
  assert.throws(()=>parseCity(gold.replaceAll('Hyderabad','Mumbai'),silver,date,'hyderabad'));
});

import {parseRegional} from '../src/city-provider.js';
import {cities,groups,validRate} from '../src/cities.js';
test('state groups have one or two distinct city options plus Delhi',()=>{
  assert.equal(Object.keys(groups).length,29);
  assert.equal(Object.keys(cities).length,51);
  assert.ok(Object.values(groups).every(ids=>ids.length>0 && ids.length<=2));
  assert.equal(Object.values(groups).flat().length,51);
});
test('regional quotes require the correct place, date and silver units',()=>{
  const day='2026-12-28';
  const page='Itanagar gold rate today 28 December 2026 22K gold ₹11,545 1 gram 24K gold ₹12,595 per gram 18K gold ₹9,446 per gram Today’s rate · 28 December 2026 ₹160Silver / gram';
  const row=parseRegional(page,day,'itanagar');
  assert.equal(row.indicative,true);
  assert.equal(row.silver,160);
  assert.throws(()=>parseRegional(page,day,'shimla'));
  assert.throws(()=>parseRegional(page.replace('/ gram','/ kg'),day,'itanagar'));
  assert.throws(()=>parseRegional(page,'2026-12-29','itanagar'));
  assert.ok(validRate(row,'2026-12-30'));
  assert.ok(!validRate(row,'2027-01-05'));
  assert.ok(!validRate({...row,silverDate:'2026-12-29'},day));
  assert.ok(!validRate({...row,indicative:'private'},day));
});
