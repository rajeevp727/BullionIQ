import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normaliseHistory } from '../src/provider.js';
const row = {date:'2026-12-15', priceInrPerGram:100, purity:999};
test('valid INR rows survive malformed neighbors', () => {
  const result = normaliseHistory({data:[null, false, [], row, {...row, priceInrPerGram:true}, {...row, priceInrPerGram:[100]}]}, 'gold');
  assert.equal(result.length,1);
  assert.equal(result[0].priceInrPerGram,100);
});
test('reject explicit wrong metal or currency and rounded zero', () => {
  assert.deepEqual(normaliseHistory({data:[{...row, metal:'silver'}, {...row,currency:'USD'}, {...row,priceInrPerGram:0.00001}]},'gold'),[]);
});
test('accept minimum positive rounded value and explicit matching metadata', () => {
  assert.equal(normaliseHistory({data:[{...row,metal:'GOLD',currency:'inr',priceInrPerGram:0.0001}]},'gold')[0].priceInrPerGram,0.0001);
});
