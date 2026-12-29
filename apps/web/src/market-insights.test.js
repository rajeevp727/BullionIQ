import test from 'node:test';
import assert from 'node:assert/strict';
import {insights,plan,ratio} from './market-insights.js';
import {initialAccount,changeAlerts,collectLocalAlerts,decodeAccount} from './account-json.js';
const today='2026-12-12';
const quote={status:'OK',signal:'WAIT',currentBenchmark:true,asOf:today,priceInrPerGram:100};
const market={gold:{...quote,priceInrPerGram:10000},silver:quote,asOfDate:today};
test('budget conserves paise and ratio requires aligned current benchmarks',()=>{
 assert.equal(ratio(market),100);
 assert.equal(ratio({...market,silver:{...quote,asOf:'2026-12-11'}}),null);
 assert.equal(plan(-1,30,market),null);
 assert.deepEqual(plan(20000,50,market).map(x=>x.grams),[1,100]);
 assert.equal(plan(10.01,50,market).reduce((sum,v)=>sum+v.spend,0),10.01);
});
test('scores historical signals using only observations up to each decision',()=>{
 const rows=Array.from({length:12},(_,i)=>({metal:'gold',priceInrPerGram:i===10?90:100,date:'2026-12-'+String(i+1).padStart(2,'0')}));
 const result=insights(rows,'gold','30D',today);
 assert.equal(result.dips.length,1);
 assert.ok(result.volatility>0);
 assert.equal(result.outcomes.BUY.hits,1);
 assert.equal(result.outcomes.WAIT.hits,1);
 assert.equal(insights(rows,'gold','30D','2026-12-11').outcomes.BUY.count,0);
});
test('price targets fire independently, deduplicate and survive backup decode',()=>{
 const a=initialAccount('user');
 const input={revision:a.alerts.revision,preferences:{...a.alerts.preferences,silver:{enabled:true,dipPct:3,targetPrice:100}}};
 const b=changeAlerts(a,input);
 const c=collectLocalAlerts(b,market,today);
 assert.equal(c.alerts.history[0].type,'target-price');
 assert.equal(collectLocalAlerts(c,market,today),c);
 assert.equal(collectLocalAlerts(b,market,'2026-12-13'),b);
 assert.deepEqual(decodeAccount(JSON.stringify(c),'user'),c);
 input.preferences.silver.targetPrice=-1;
 assert.throws(()=>changeAlerts(a,input));
});

test('all-history insights include genuine decisions older than one year',()=>{
 const end=Date.parse(today);
 const rows=Array.from({length:400},(_,i)=>({metal:'gold',priceInrPerGram:i===20?90:100,date:new Date(end-(399-i)*86400000).toISOString().slice(0,10)}));
 const result=insights(rows,'gold','All',today);
 assert.ok(result.dips.some(d=>d.date===rows[20].date));
 assert.equal(insights(rows,'gold','1Y',today).dips.length,0);
});
