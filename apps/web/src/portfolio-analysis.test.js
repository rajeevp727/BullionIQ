import test from 'node:test';
import assert from 'node:assert/strict';
import {analysePortfolio} from './portfolio-analysis.js';
const day='2026-12-28';
const quote={currentBenchmark:true,priceInrPerGram:999};
const market={asOfDate:day,gold:quote,silver:quote};
const item={date:day,metal:'gold',purity:'22K',weightGrams:2,totalPaid:2100,gstAmount:60,makingCharges:40};
test('purity, weighted landed cost, loss, fees and monthly grams',()=>{
 const x=analysePortfolio([item,{...item,weightGrams:1,purity:'999',totalPaid:900,date:'2026-11-01'}],market,day);
 assert.equal(x.value,2831);assert.equal(x.gain,-169);assert.equal(x.metals.gold.average,1000);
 assert.equal(x.metals.gold.gst,120);assert.equal(x.metals.gold.making,80);
 assert.deepEqual(x.months.map(m=>m.gold),[2,1]);
});
test('incomplete mix or stale quotes never produce an understated total',()=>{
 for (const purity of ['unknown','22K','0','1000'])assert.equal(analysePortfolio([item,{...item,metal:'silver',purity}],market,day).value,null);
 assert.equal(analysePortfolio([item],market,'2026-12-29').value,null);
 assert.equal(analysePortfolio([item],null,day).gain,null);
 assert.equal(analysePortfolio([item],market,'2026-12-27').excluded,1);
 assert.equal(analysePortfolio([{...item,metal:'silver',purity:'925'}],market,day).value,1850);
});
