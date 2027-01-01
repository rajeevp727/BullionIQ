import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dailySnapshot} from './public-market.js';
import {isNewerMarketReport} from './market-metadata.js';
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

test('refresh accepts same-day corrections and never rolls back a newer report',()=>{
  const older={asOfDate:'2026-12-31',generatedAt:'2026-12-31T03:00:00Z'};
  const corrected={...older,generatedAt:'2026-12-31T05:00:00Z'};
  const newYear={asOfDate:'2027-01-01',generatedAt:'2027-01-01T03:00:00Z'};
  assert.equal(isNewerMarketReport(older,corrected),true);
  assert.equal(isNewerMarketReport(corrected,older),false);
  assert.equal(isNewerMarketReport(corrected,corrected),false);
  assert.equal(isNewerMarketReport(corrected,newYear),true);
  assert.equal(isNewerMarketReport(newYear,corrected),false);
});

test('late refresh can recover newest verified historical snapshot but never future data',async()=>{
 const next=new Date(Date.parse(report.asOfDate)+86400000).toISOString().slice(0,10);
 const previous=new Date(Date.parse(report.asOfDate)-86400000).toISOString().slice(0,10);
 assert.equal((await dailySnapshot(next,null,mock(rows),true)).report.asOfDate,report.asOfDate);
 assert.equal(await dailySnapshot(previous,null,mock(rows),true),null);
});
