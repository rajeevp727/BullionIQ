import test from 'node:test';
import assert from 'node:assert/strict';
import { buyingWindow,buyingOpportunity } from './home-opportunity.js';

const today='2027-01-02';
const gold=(date,priceInrPerGram)=>({date,priceInrPerGram,metal:'gold'});
const data=[gold('2026-12-27',10),gold('2026-12-28',490),gold('2026-12-31',490),gold('2027-01-01',500),gold(today,504),gold('2027-01-03',1),{...gold(today,1),metal:'silver'},gold('2027-01-01',0)];
const market={asOfDate:today,reportStatus:'CURRENT_REPORT',gold:{asOf:today,currentBenchmark:true,priceInrPerGram:504,signal:'BUY'}};
test('week starts Monday and month starts on the first, including across years',()=>{
  assert.deepEqual(buyingWindow(today,'week'),{start:'2026-12-28',end:today});
  assert.deepEqual(buyingWindow(today,'month'),{start:'2027-01-01',end:today});
  assert.deepEqual(buyingWindow('2027-01-04','week'),{start:'2027-01-04',end:'2027-01-04'});
  assert.equal(buyingWindow('2027-02-30','week'),null);
  assert.equal(buyingWindow(today,'year'),null);
});
test('independent calendar lows, latest tied date, real records only',()=>{
  const week=buyingOpportunity(data,'gold','week',today,market);
  const month=buyingOpportunity(data,'gold','month',today,market);
  assert.equal(week.low.date,'2026-12-31');
  assert.equal(week.low.priceInrPerGram,490);
  assert.equal(week.latestGap,14);
  assert.equal(week.status,'WAIT');
  assert.equal(month.low.date,'2027-01-01');
  assert.equal(month.count,2);
  assert.equal(month.latestGap,4);
  assert.equal(month.status,'CONSIDER');
});
test('current signals require matching current observations and successful market report',()=>{
  for(const view of [{...market,offline:true},{...market,asOfDate:'2027-01-01'},{...market,reportStatus:'OUTDATED_REPORT'},{...market,gold:{...market.gold,asOf:'2027-01-01'}},{...market,gold:{...market.gold,priceInrPerGram:505}},{...market,gold:{...market.gold,currentBenchmark:false}}]){
    assert.equal(buyingOpportunity(data,'gold','month',today,view).status,'PENDING');
  }
  assert.equal(buyingOpportunity(data,'gold','month',today,{...market,gold:{...market.gold,signal:'WAIT'}}).status,'WAIT');
  assert.equal(buyingOpportunity([gold(today,504)],'gold','month',today,market).status,'INSUFFICIENT');
  assert.equal(buyingOpportunity([], 'silver','month',today,market).status,'PENDING');
});
test('historical report shows only actual dated lows; no future price recommendation',()=>{
  const result=buyingOpportunity(data,'gold','month',today,{...market,asOfDate:'2027-01-01',reportStatus:'OUTDATED_REPORT'});
  assert.equal(result.low.date,'2027-01-01');
  assert.equal(result.count,1);
  assert.equal(result.status,'PENDING');
});
