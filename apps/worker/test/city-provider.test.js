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
