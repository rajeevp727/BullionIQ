import { selectHistory } from './history-chart.js';
import { isIsoDate } from './market-metadata.js';

// Calendar periods follow the India day supplied by the dashboard; UTC date
// arithmetic avoids device-timezone shifts. Only observed benchmark data count.
export function buyingWindow(today, period) {
  if (!isIsoDate(today) || !['week','month'].includes(period)) return null;
  const start = new Date(today+'T00:00:00Z');
  if (period==='month') start.setUTCDate(1);
  else start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
  return {start:start.toISOString().slice(0,10),end:today};
}

export function buyingOpportunity(observations, metal, period, today, market) {
  const window = buyingWindow(today,period);
  if (!window || !['gold','silver'].includes(metal)) return null;
  const asOf = market?.asOfDate;
  const rows = selectHistory(observations,metal,'All',isIsoDate(asOf)&&asOf<=today?asOf:null)
    .filter(row=>row.date>=window.start);
  const low = rows.reduce((best,row)=>!best||row.priceInrPerGram<=best.priceInrPerGram?row:best,null);
  const latest = rows.at(-1);
  const quote = market?.[metal];
  const fresh = !market?.offline && market?.reportStatus==='CURRENT_REPORT' && asOf===today &&
    quote?.currentBenchmark===true && quote.asOf===today && latest?.date===today &&
    latest.priceInrPerGram===quote.priceInrPerGram;
  const latestGap = low && latest ? Math.round((latest.priceInrPerGram-low.priceInrPerGram)*100)/100 : null;
  const nearLow = low && latest && latest.priceInrPerGram<=low.priceInrPerGram*1.01+1e-8;
  const status = !fresh?'PENDING':rows.length<2?'INSUFFICIENT':nearLow&&quote.signal==='BUY'?'CONSIDER':'WAIT';
  return { ...window,low,latest,latestGap,count:rows.length,status };
}
