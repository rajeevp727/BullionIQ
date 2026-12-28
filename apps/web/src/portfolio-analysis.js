import { normalizePurity } from './invoice-benchmark.js';
import { isIsoDate } from './market-metadata.js';

const bucket=()=>({spend:0,weight:0,gst:0,making:0,missingCosts:0,unpriced:0,value:0});
export function analysePortfolio(records,market,today) {
  const metals={gold:bucket(),silver:bucket()};
  const months=new Map();
  let excluded=0;
  for (const p of records) {
    if(!isIsoDate(p.date)||p.date>today||!Object.hasOwn(metals,p.metal)||
       !Number.isFinite(p.weightGrams)||p.weightGrams<=0||!Number.isFinite(p.totalPaid)||p.totalPaid<0) {
      excluded++;
      continue;
    }
    const key=p.date.slice(0,7),m=metals[p.metal];
    if (!months.has(key)) months.set(key,{month:key,spend:0,gold:0,silver:0});
    const month=months.get(key);
    month.spend+=Math.round(p.totalPaid*100);
    month[p.metal]+=Math.round(p.weightGrams*1000);
    m.spend+=Math.round(p.totalPaid*100);
    m.weight+=Math.round(p.weightGrams*1000);
    if ([p.gstAmount,p.makingCharges].every(n=>Number.isFinite(n)&&n>=0)) {
      m.gst+=Math.round(p.gstAmount*100);
      m.making+=Math.round(p.makingCharges*100);
    } else m.missingCosts++;
    const quote=market?.[p.metal];
    let purity;
    if (/^(?:\d{3}|(?:18|22|24)\s*k)$/i.test(String(p.purity).trim()) &&
        !(p.metal==='silver' && /k/i.test(p.purity))) {
      try {purity=normalizePurity(p.purity);} catch { /* Unknown grade */ }
    }
    if(!purity || market?.asOfDate!==today || !quote?.currentBenchmark ||
        !Number.isFinite(quote.priceInrPerGram) || quote.priceInrPerGram<=0) m.unpriced++;
    else m.value+=Math.round(p.weightGrams*purity/999*quote.priceInrPerGram*100);
  }
  for (const m of Object.values(metals)) {
    m.average=m.weight ? m.spend*10/m.weight : null;
    m.gain=m.unpriced||!m.weight?null:(m.value-m.spend)/100;
    m.value=m.gain===null?null:m.value/100;
    m.spend/=100;
    m.gst/=100;
    m.making/=100;
    m.weight/=1000;
  }
  const all=Object.values(metals).filter(m=>m.weight);
  const complete=all.length>0&&all.every(m=>!m.unpriced);
  const sum=key=>all.reduce((n,m)=>n+m[key],0);
  return {metals,excluded,value:complete?sum('value'):null,gain:complete?sum('gain'):null,
    months:[...months.values()].sort((a,b)=>b.month.localeCompare(a.month))
      .map(m=>({...m,spend:m.spend/100,gold:m.gold/1000,silver:m.silver/1000}))};
}
