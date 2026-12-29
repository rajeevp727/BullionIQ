import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChartPath, buildChartPoints, selectHistory, nearestChartPoint, historyRupeeChange } from './history-chart.js';

const dateAt = day => new Date(Date.UTC(2026, 11, day)).toISOString().slice(0, 10);

test('selects the requested range, sorts dates and ignores future/invalid/cross-metal rows', () => {
  const observations = [
    { date: dateAt(12), metal: 'gold', priceInrPerGram: 7300 },
    { date: dateAt(1), metal: 'gold', priceInrPerGram: 7000 },
    { date: dateAt(8), metal: 'gold', priceInrPerGram: 7200 },
    { date: dateAt(12), metal: 'silver', priceInrPerGram: 110 },
    { date: '2026-12-13', metal: 'gold', priceInrPerGram: 1 },
    { date: dateAt(10), metal: 'gold', priceInrPerGram: 0 },
    { date: 'not-a-date', metal: 'gold', priceInrPerGram: 7100 }
  ];
  const rows = selectHistory(observations, 'gold', '7D', dateAt(12));
  assert.deepEqual(rows.map(row => row.date), [dateAt(8), dateAt(12)]);
  assert.deepEqual(rows.map(row => row.priceInrPerGram), [7200, 7300]);
});

test('supports 30D, 90D and 1Y inclusive date windows', () => {
  const observations = [
    { date: '2025-12-13', metal: 'gold', priceInrPerGram: 6500 },
    { date: '2026-09-14', metal: 'gold', priceInrPerGram: 6800 },
    { date: '2026-11-13', metal: 'gold', priceInrPerGram: 7000 },
    { date: '2026-12-12', metal: 'gold', priceInrPerGram: 7300 }
  ];
  assert.equal(selectHistory(observations, 'gold', '30D', '2026-12-12').length, 2);
  assert.equal(selectHistory(observations, 'gold', '90D', '2026-12-12').length, 3);
  assert.equal(selectHistory(observations, 'gold', '1Y', '2026-12-12').length, 4);
});

test('deduplicates a date deterministically using the last valid observation', () => {
  const rows = selectHistory([
    { date: dateAt(12), metal: 'gold', priceInrPerGram: 7200 },
    { date: dateAt(12), metal: 'gold', priceInrPerGram: 7250 }
  ], 'gold', '7D', dateAt(12));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].priceInrPerGram, 7250);
});

test('builds finite chart coordinates and a stable SVG path', () => {
  const points = buildChartPoints([
    { date: dateAt(10), priceInrPerGram: 7000 },
    { date: dateAt(11), priceInrPerGram: 7100 },
    { date: dateAt(12), priceInrPerGram: 7050 }
  ]);
  assert.equal(points.length, 3);
  assert.ok(points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)));
  assert.equal(buildChartPath(points), 'M 18.00 162.00 L 320.00 18.00 L 622.00 90.00');
});

test('flat prices and single observations stay centered without inventing a path', () => {
  const points = buildChartPoints([
    { date: dateAt(10), priceInrPerGram: 7000 },
    { date: dateAt(11), priceInrPerGram: 7000 }
  ], 640, 180, 18);
  assert.equal(points[0].y, 90);
  assert.equal(points[1].y, 90);
  const one=buildChartPoints([{date:dateAt(12),priceInrPerGram:7000}]);
  assert.deepEqual(one,[{date:dateAt(12),priceInrPerGram:7000,x:320,y:90}]);
  assert.equal(buildChartPath(one),'');
  assert.deepEqual(buildChartPoints([]),[]);
  assert.equal(buildChartPath(points.slice(0, 1)), '');
});


test('pointer exploration snaps to the nearest real observation and clamps chart edges',()=>{
  const p=buildChartPoints([7000,7100,7050].map((value,i)=>({date:dateAt(10+i),priceInrPerGram:value})));
  assert.equal(nearestChartPoint(p,-10),0);
  assert.equal(nearestChartPoint(p,300),1);
  assert.equal(nearestChartPoint(p,640),2);
  assert.equal(nearestChartPoint(p,NaN),-1);
  assert.equal(nearestChartPoint([],50),-1);
});

test('all eight controls use inclusive daily windows, with All retaining older records',()=>{
  const asOf='2026-12-12', end=Date.parse(asOf);
  const rows=Array.from({length:400},(_,i)=>({date:new Date(end-i*86400000).toISOString().slice(0,10),metal:'gold',priceInrPerGram:7000+i}));
  const history=[...rows,...rows.map(row=>({...row,metal:'silver',priceInrPerGram:100})),{date:'2026-12-13',metal:'gold',priceInrPerGram:1}];
  for(const [period,count] of Object.entries({'1D':1,'7D':7,'1M':30,'3M':90,'6M':180,'9M':270,'1Y':365,All:400})){
    for(const metal of ['gold','silver']){
      const result=selectHistory(history,metal,period,asOf);
      assert.equal(result.length,count);
      assert.equal(result.at(-1).date,asOf);
      assert.ok(result.every(row=>row.metal===metal));
    }
  }
  assert.deepEqual(selectHistory(history,'gold','constructor',asOf),[]);
  assert.deepEqual(selectHistory(rows.slice(1),'gold','1D',asOf),[]);
});

test('history change compares actual per-gram endpoints across every range for each metal',()=>{
  const asOf='2026-12-12', end=Date.parse(asOf);
  const dates=Array.from({length:400},(_,i)=>new Date(end-i*86400000).toISOString().slice(0,10));
  const rows=dates.flatMap((date,i)=>[{date,metal:'gold',priceInrPerGram:10000-i*2},{date,metal:'silver',priceInrPerGram:100+i*.1}]);
  for(const [period,offset] of Object.entries({'1D':1,'7D':6,'1M':29,'3M':89,'6M':179,'9M':269,'1Y':364,All:399})){
    assert.deepEqual(historyRupeeChange(rows,'gold',period,asOf),{difference:offset*2,from:dates[offset],to:asOf});
    assert.deepEqual(historyRupeeChange(rows,'silver',period,asOf),{difference:-offset/10,from:dates[offset],to:asOf});
  }
});
test('missing yesterday, missing observations and single-point ranges are unavailable, not zero',()=>{
  const row={date:dateAt(12),metal:'gold',priceInrPerGram:7000};
  const old={...row,date:dateAt(10)},previous={...row,date:dateAt(11)};
  assert.equal(historyRupeeChange([row,old],'gold','1D',row.date),null);
  assert.equal(historyRupeeChange([previous],'gold','1D',row.date),null);
  assert.equal(historyRupeeChange([row],'gold','7D',row.date),null);
  assert.equal(historyRupeeChange([row,previous],'gold','1D',row.date).difference,0);
  assert.equal(historyRupeeChange([row,{...previous,priceInrPerGram:7000.01}],'gold','1D',row.date).difference,-.01);
});
