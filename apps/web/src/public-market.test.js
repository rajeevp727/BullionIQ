import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dailySnapshot} from './public-market.js';
const fixture=name=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url)));
const report=fixture('report'), rows=fixture('observations');
function mock(data, market=report) {
  return async (url,init)=>{
    assert.equal(init.credentials,'omit');
    assert.deepEqual(Object.keys(init.headers),['Accept']);
    if(url.endsWith('/commits/main'))return Response.json({sha:'a'.repeat(40)});
    assert.ok(url.endsWith('?ref='+'a'.repeat(40)));
    return Response.json(url.includes('report.json')?market:data);
  };
}
test('same-revision public worker snapshot reproduces both signals without credentials',async()=>{
  const result=await dailySnapshot(report.asOfDate,null,mock(rows));
  assert.deepEqual(result.report.gold,report.gold);
});
test('reject stale, duplicate or inconsistent public prices',async()=>{
  assert.equal(await dailySnapshot('2099-01-01',null,mock(rows)),null);
  await assert.rejects(dailySnapshot(report.asOfDate,null,mock([...rows,rows[0]])));
  await assert.rejects(dailySnapshot(report.asOfDate,null,mock(rows.slice(1))));
});

test('validated previous city quotes survive public refresh and invalid history is rejected',async()=>{
  const day=report.asOfDate;
  const previous=new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
  const quote={date:previous,gold24:12595,gold22:11545,gold18:9446,silver:160};
  const previousCityRates={gold:{hyderabad:quote},silver:{hyderabad:quote}};
  const result=await dailySnapshot(day,null,mock(rows,{...report,previousCityRates}));
  assert.deepEqual(result.report.previousCityRates,previousCityRates);
  await assert.rejects(dailySnapshot(day,null,mock(rows,{...report,previousCityRates:{gold:{unknown:quote},silver:{}}})),/Invalid previous city rates/);
});
