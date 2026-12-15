import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseMetal } from '../src/analysis.js';

const observations = Array.from({ length: 35 }, (_, i) => {
  const date = new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
  return { id: `gold-${date}`, date, metal: 'gold', priceInrPerGram: 10000 - i * 10 };
});

test('insufficient history always returns WAIT', () => {
  const result = analyseMetal('gold', observations.slice(0, 5), '2026-10-05');
  assert.equal(result.signal, 'WAIT');
  assert.equal(result.status, 'INSUFFICIENT_HISTORY');
});

test('missing observations return WAIT', () => {
  const result = analyseMetal('silver', [], '2026-11-04');
  assert.equal(result.signal, 'WAIT');
  assert.equal(result.status, 'NO_DATA');
});

test('stale observations suppress BUY', () => {
  const rows = [...observations, { id: 'gold-old', date: '2026-10-01', metal: 'gold', priceInrPerGram: 5000 }];
  const result = analyseMetal('gold', rows, '2026-11-20');
  assert.equal(result.signal, 'WAIT');
  assert.equal(result.status, 'STALE_DATA');
});


function flatGoldWithDiscount() {
  const rows = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
    return { id: `gold-${date}`, date, metal: 'gold', purity: 999, priceInrPerGram: i === 29 ? 9500 : 10000 };
  });
  return rows;
}

test('gold BUY signal is based on gold observations and includes explainable reasons', () => {
  const rows = flatGoldWithDiscount();
  const result = analyseMetal('gold', rows, rows.at(-1).date);
  assert.equal(result.signal, 'BUY');
  assert.equal(result.status, 'OK');
  assert.ok(result.score >= 2);
  assert.ok(result.reasons.some(reason => reason.includes('previous observation')));
  assert.ok(result.reasons.some(reason => reason.includes('30-observation')));
});

test('extreme silver observations cannot change the independent gold signal', () => {
  const goldRows = flatGoldWithDiscount();
  const silverRows = Array.from({ length: 30 }, (_, i) => ({
    id: `silver-${i}`,
    date: goldRows[i].date,
    metal: 'silver',
    purity: 999,
    priceInrPerGram: i === 29 ? 1 : 1000
  }));
  const asOfDate = goldRows.at(-1).date;
  const goldOnly = analyseMetal('gold', goldRows, asOfDate);
  const mixed = analyseMetal('gold', [...goldRows, ...silverRows], asOfDate);
  assert.equal(mixed.signal, goldOnly.signal);
  assert.equal(mixed.score, goldOnly.score);
  assert.equal(mixed.priceInrPerGram, goldOnly.priceInrPerGram);
});

test('buildReport publishes independent gold and silver signal objects', async () => {
  const { buildReport } = await import('../src/analysis.js');
  const goldRows = flatGoldWithDiscount();
  const silverRows = Array.from({ length: 30 }, (_, i) => ({
    id: `silver-${i}`,
    date: goldRows[i].date,
    metal: 'silver',
    purity: 999,
    priceInrPerGram: 1000 + i * 10
  }));
  const report = buildReport([...goldRows, ...silverRows], goldRows.at(-1).date);
  assert.equal(report.gold.metal, 'gold');
  assert.equal(report.silver.metal, 'silver');
  assert.equal(report.gold.signal, 'BUY');
  assert.equal(report.silver.signal, 'WAIT');
  assert.notEqual(report.gold.reasons, report.silver.reasons);
});


function flatSilverWithDiscount() {
  const rows = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
    return { id: `silver-${date}`, date, metal: 'silver', purity: 999, priceInrPerGram: i === 29 ? 950 : 1000 };
  });
  return rows;
}

test('silver BUY signal is based on silver observations and includes explainable reasons', () => {
  const rows = flatSilverWithDiscount();
  const result = analyseMetal('silver', rows, rows.at(-1).date);
  assert.equal(result.signal, 'BUY');
  assert.equal(result.status, 'OK');
  assert.ok(result.score >= 2);
  assert.ok(result.reasons.some(reason => reason.includes('previous observation')));
  assert.ok(result.reasons.some(reason => reason.includes('30-observation')));
});

test('extreme gold observations cannot change the independent silver signal', () => {
  const silverRows = flatSilverWithDiscount();
  const goldRows = Array.from({ length: 30 }, (_, i) => ({
    id: `gold-${i}`,
    date: silverRows[i].date,
    metal: 'gold',
    purity: 999,
    priceInrPerGram: i === 29 ? 1000000 : 10000
  }));
  const asOfDate = silverRows.at(-1).date;
  const silverOnly = analyseMetal('silver', silverRows, asOfDate);
  const mixed = analyseMetal('silver', [...silverRows, ...goldRows], asOfDate);
  assert.equal(mixed.signal, silverOnly.signal);
  assert.equal(mixed.score, silverOnly.score);
  assert.equal(mixed.priceInrPerGram, silverOnly.priceInrPerGram);
});

test('buildReport calculates silver BUY independently of gold price movement', async () => {
  const { buildReport } = await import('../src/analysis.js');
  const silverRows = flatSilverWithDiscount();
  const goldRows = Array.from({ length: 30 }, (_, i) => ({
    id: `gold-${i}`,
    date: silverRows[i].date,
    metal: 'gold',
    purity: 999,
    priceInrPerGram: 10000 + i * 100
  }));
  const report = buildReport([...silverRows, ...goldRows], silverRows.at(-1).date);
  assert.equal(report.silver.signal, 'BUY');
  assert.equal(report.gold.signal, 'WAIT');
  assert.equal(report.silver.metal, 'silver');
  assert.equal(report.gold.metal, 'gold');
});


test('both metals suppress BUY with nine or fewer valid observations', () => {
  for (const metal of ['gold', 'silver']) {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      id: `${metal}-short-${i}`,
      date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
      metal,
      priceInrPerGram: 10000 - i * 100
    }));
    const result = analyseMetal(metal, rows, rows.at(-1).date);
    assert.equal(result.signal, 'WAIT');
    assert.equal(result.status, 'INSUFFICIENT_HISTORY');
    assert.ok(result.reasons.some(reason => reason.includes('Fewer than 10 observations')));
  }
});

test('ten valid observations clear the insufficient-history status without forcing BUY', () => {
  for (const metal of ['gold', 'silver']) {
    const rows = Array.from({ length: 10 }, (_, i) => ({
      id: `${metal}-threshold-${i}`,
      date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
      metal,
      priceInrPerGram: 10000
    }));
    const result = analyseMetal(metal, rows, rows.at(-1).date);
    assert.equal(result.status, 'OK');
    assert.equal(result.signal, 'WAIT');
    assert.equal(result.observationCount, 10);
  }
});


test('stale observations suppress otherwise qualifying BUY signals for both metals', () => {
  for (const metal of ['gold', 'silver']) {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      id: `${metal}-stale-${i}`,
      date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
      metal,
      priceInrPerGram: i === 29 ? 950 : 1000
    }));
    const asOfDate = new Date(Date.UTC(2026, 11, 5)).toISOString().slice(0, 10);
    const result = analyseMetal(metal, rows, asOfDate);
    assert.equal(result.signal, 'WAIT');
    assert.equal(result.status, 'STALE_DATA');
    assert.ok(result.reasons.some(reason => reason.includes('signal suppressed')));
  }
});

test('four-day-old observations remain eligible while five-day-old observations are stale', () => {
  for (const metal of ['gold', 'silver']) {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      id: `${metal}-freshness-${i}`,
      date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
      metal,
      priceInrPerGram: i === 29 ? 950 : 1000
    }));
    const latestDate = rows.at(-1).date;
    const fourDaysLater = new Date(Date.parse(`${latestDate}T00:00:00Z`) + 4 * 86400000).toISOString().slice(0, 10);
    const fiveDaysLater = new Date(Date.parse(`${latestDate}T00:00:00Z`) + 5 * 86400000).toISOString().slice(0, 10);
    const fresh = analyseMetal(metal, rows, fourDaysLater);
    const stale = analyseMetal(metal, rows, fiveDaysLater);
    assert.notEqual(fresh.status, 'STALE_DATA');
    assert.equal(fresh.signal, 'BUY');
    assert.equal(stale.status, 'STALE_DATA');
    assert.equal(stale.signal, 'WAIT');
  }
});


test('missing, non-finite and non-positive prices never create a BUY signal', () => {
  for (const metal of ['gold', 'silver']) {
    const invalidRows = [
      { id: 'missing', date: '2026-11-30', metal },
      { id: 'zero', date: '2026-11-30', metal, priceInrPerGram: 0 },
      { id: 'negative', date: '2026-11-30', metal, priceInrPerGram: -10 },
      { id: 'nan', date: '2026-11-30', metal, priceInrPerGram: Number.NaN },
      { id: 'infinity', date: '2026-11-30', metal, priceInrPerGram: Number.POSITIVE_INFINITY }
    ];
    const noData = analyseMetal(metal, invalidRows, '2026-11-30');
    assert.equal(noData.signal, 'WAIT');
    assert.equal(noData.status, 'NO_DATA');

    const partial = analyseMetal(metal, [
      ...invalidRows,
      ...Array.from({ length: 5 }, (_, i) => ({
        id: `${metal}-valid-${i}`,
        date: new Date(Date.UTC(2026, 10, 26 + i)).toISOString().slice(0, 10),
        metal,
        priceInrPerGram: 10000
      }))
    ], '2026-11-30');
    assert.equal(partial.signal, 'WAIT');
    assert.equal(partial.status, 'INSUFFICIENT_HISTORY');
    assert.equal(partial.observationCount, 5);
  }
});

test('future observations are excluded from the report as of date', () => {
  for (const metal of ['gold', 'silver']) {
    const rows = [
      { id: 'today', date: '2026-11-30', metal, priceInrPerGram: 10000 },
      { id: 'future', date: '2026-12-01', metal, priceInrPerGram: 1 }
    ];
    const result = analyseMetal(metal, rows, '2026-11-30');
    assert.equal(result.observationCount, 1);
    assert.equal(result.signal, 'WAIT');
    assert.equal(result.status, 'INSUFFICIENT_HISTORY');
  }
});


test('analysis preserves per-metal source, source URL and retrieval timestamp', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    id: `gold-source-${i}`,
    date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
    metal: 'gold',
    priceInrPerGram: 10000,
    source: 'Verified Gold Provider',
    sourceUrl: 'https://provider.example/gold',
    retrievedAt: '2026-11-10T08:00:00.000Z'
  }));
  const result = analyseMetal('gold', rows, rows.at(-1).date);
  assert.equal(result.source, 'Verified Gold Provider');
  assert.equal(result.sourceUrl, 'https://provider.example/gold');
  assert.equal(result.retrievedAt, '2026-11-10T08:00:00.000Z');
  assert.equal(result.asOf, rows.at(-1).date);
});

test('optimized averages match reference array calculations across month and year boundaries',()=>{
  const history=Array.from({length:400},(_,i)=>({id:String(i),metal:i%2?'gold':'silver',date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),priceInrPerGram:100+Math.sin(i)*10+i/100}));
  const shuffled=[...history].reverse();
  for(const day of ['2026-01-01','2026-02-01','2026-12-31','2027-01-01','2027-02-04'])for(const metal of ['gold','silver']){
    const rows=history.filter(x=>x.metal===metal&&x.date<=day);
    const actual=analyseMetal(metal,shuffled,day);
    if(!rows.length){assert.equal(actual.status,'NO_DATA');continue;}
    const mean=rows=>rows.length?rows.reduce((s,x)=>s+x.priceInrPerGram,0)/rows.length:null;
    const prev=new Date(day+'T00:00:00Z');prev.setUTCDate(0);
    assert.equal(actual.average7d,mean(rows.slice(-7)));
    assert.equal(actual.average30d,mean(rows.slice(-30)));
    assert.equal(actual.average90d,mean(rows.slice(-90)));
    assert.equal(actual.currentMonthAverage,mean(rows.filter(x=>x.date.startsWith(day.slice(0,7)))));
    assert.equal(actual.previousMonthAverage,mean(rows.filter(x=>x.date.startsWith(prev.toISOString().slice(0,7)))));
    assert.equal(actual.low30d,Math.min(...rows.slice(-30).map(x=>x.priceInrPerGram)));
    assert.equal(actual.high30d,Math.max(...rows.slice(-30).map(x=>x.priceInrPerGram)));
  }
});
