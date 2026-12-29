import { analyseMetal } from '../../worker/src/analysis.js';
import { selectHistory } from './history-chart.js';

// Evaluate only decisions with a subsequent observation. Trends, dips and
// dispersion use the selected window; signals can warm up from earlier data.
export function insights(observations,metal,period,date) {
  const rows=selectHistory(observations,metal,period,date);
  const history=selectHistory(observations,metal,'All',date);
  const prices=rows.map(r=>r.priceInrPerGram);
  const moves=prices.slice(1).map((price,i)=>100*(price/prices[i]-1));
  const avg=moves.reduce((s,n)=>s+n,0)/moves.length;
  const volatility=moves.length<2?null:Math.sqrt(moves.reduce((s,n)=>s+(n-avg)**2,0)/(moves.length-1));
  const dips=[],outcomes={BUY:{hits:0,count:0},WAIT:{hits:0,count:0}};
  const offset=history.length-rows.length;
  for(let i=0;i<rows.length;i++) {
    const row=rows[i],end=offset+i+1;
    const past=history.slice(Math.max(0,end-90),end);
    const decision=analyseMetal(metal,past,row.date);
    if(decision.status!=='OK')continue;
    if(decision.drawdownFrom30dHighPct<=-3)dips.push({date:row.date,drop:decision.drawdownFrom30dHighPct});
    const next=prices[i+1];
    if(!next||next===prices[i])continue;
    const group=outcomes[decision.signal];
    group.count++;
    if((next>prices[i])===(decision.signal==='BUY'))group.hits++;
  }
  return {change:prices.length>1?100*(prices.at(-1)/prices[0]-1):null,volatility,dips,outcomes};
}
export function ratio(market) {
  const {gold,silver}=market||{};
  if(!gold?.currentBenchmark||!silver?.currentBenchmark||gold.asOf!==silver.asOf||!gold.asOf)return null;
  return gold.priceInrPerGram/silver.priceInrPerGram;
}
export function plan(amount,share,market) {
  if(!Number.isFinite(amount)||amount<=0||amount>1e9||!Number.isFinite(share)||share<0||share>100)return null;
  const total=Math.round(amount*100),gold=Math.round(total*share/100);
  return ['gold','silver'].map(metal=>{
    const paise=metal==='gold'?gold:total-gold;
    const quote=market?.[metal];
    return {metal,spend:paise/100,grams:quote?.currentBenchmark?Math.floor(paise*10/quote.priceInrPerGram)/1000:null};
  });
}
