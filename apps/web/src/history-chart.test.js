import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChartPath, buildChartPoints, selectHistory, nearestChartPoint } from './history-chart.js';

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

test('flat prices stay centered and fewer than two points have no path', () => {
  const points = buildChartPoints([
    { date: dateAt(10), priceInrPerGram: 7000 },
    { date: dateAt(11), priceInrPerGram: 7000 }
  ], 640, 180, 18);
  assert.equal(points[0].y, 90);
  assert.equal(points[1].y, 90);
  assert.deepEqual(buildChartPoints([{ priceInrPerGram: 7000 }]), []);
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
