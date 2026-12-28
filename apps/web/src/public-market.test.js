import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dailySnapshot} from './public-market.js';
const fixture=name=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url)));
const report=fixture('report'), rows=fixture('observations');
function mock(data) {
  return async (url,init)=>{
    assert.equal(init.credentials,'omit');
    assert.deepEqual(Object.keys(init.headers),['Accept']);
    if(url.endsWith('/commits/main'))return Response.json({sha:'a'.repeat(40)});
    assert.ok(url.endsWith('?ref='+'a'.repeat(40)));
    return Response.json(url.includes('report.json')?report:data);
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
