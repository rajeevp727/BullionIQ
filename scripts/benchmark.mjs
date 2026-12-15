import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { filterPortfolio, paginatePortfolio, portfolioTotals } from '../apps/web/src/portfolio-view.js';
import { mergeUserData, DEFAULT_USER_DATA } from '../apps/web/src/cloud-data.js';
import { buildReport } from '../apps/worker/src/analysis.js';

const records=Array.from({length:5000},(_,i)=>({id:String(i),metal:i%2?'gold':'silver',date:'2026-12-'+String(i%28+1).padStart(2,'0'),weightGrams:0.123,totalPaid:100.01,jeweller:i%2?'Alpha':'Beta'}));
const remote={...DEFAULT_USER_DATA,purchases:records};
const local={...DEFAULT_USER_DATA,purchases:records.map(p=>({...p,totalPaid:200}))};
const pending=records.filter((_,i)=>i%2===0).map(p=>p.id);
const options={pendingPurchaseIds:pending};
const filtered=filterPortfolio(records,{query:'alpha',metal:'gold',sort:'oldest'});
const observations=Array.from({length:7300},(_,i)=>({metal:i%2?'gold':'silver',date:new Date(Date.UTC(2016,0,1+Math.floor(i/2))).toISOString().slice(0,10),priceInrPerGram:1000+i/100}));
const asOf=observations.at(-1).date;
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
// Reference isolates the previous array-membership strategy on identical valid fixtures.
function referenceMerge(){
  const map=new Map(records.map(p=>[p.id,p]));
  for(const p of local.purchases)if(pending.includes(p.id))map.set(p.id,p);
  return [...map.values()].sort((a,b)=>b.date.localeCompare(a.date));
}
function measure(name,fn,validate,iterations=100,batch=1){
  for(let i=0;i<20;i++)validate(fn());
  const samples=[];
  for(let i=0;i<iterations;i++){
    const start=performance.now();
    let result;
    for(let j=0;j<batch;j++)result=fn();
    samples.push((performance.now()-start)/batch);
    validate(result);
  }
  samples.sort((a,b)=>a-b);
  return {name,iterations,batch,medianMs:samples[Math.floor(samples.length/2)],p95Ms:samples[Math.ceil(samples.length*.95)-1],meanMs:mean(samples)};
}
const expected=referenceMerge();
assert.deepEqual(mergeUserData(remote,local,options).purchases,expected);
const results=[
 measure('reference array-membership merge',referenceMerge,r=>assert.equal(r.length,5000)),
 measure('optimized account merge',()=>mergeUserData(remote,local,options),r=>assert.equal(r.purchases.length,5000)),
 measure('portfolio filtering and sorting',()=>filterPortfolio(records,{query:'alpha',metal:'gold',sort:'oldest'}),r=>assert.equal(r.length,2500)),
 measure('cached page selection',()=>paginatePortfolio(filtered,200),r=>assert.equal(r.rows.length,10),100,100),
 measure('portfolio totals',()=>portfolioTotals(records),r=>assert.deepEqual(r,{spend:500050,gold:307.5,silver:307.5})),
 measure('two-metal report',()=>buildReport(observations,asOf),r=>{assert.equal(r.gold.observationCount,3650);assert.equal(r.silver.observationCount,3650);})
];
console.log(JSON.stringify({node:process.version,platform:process.platform,arch:process.arch,fixtures:{purchases:5000,observations:7300},results},null,2));
