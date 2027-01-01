import { useState, useMemo } from 'react';
import PriceHistoryChart from './PriceHistoryChart.jsx';
import { buyingOpportunity } from './home-opportunity.js';

const money = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const date = new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',timeZone:'UTC'});
const formatDate = value=>date.format(new Date(value+'T00:00:00Z'));
const ranges = [['7D','1 week'],['1M','1 month'],['3M','3 months']];
const labels = {PENDING:'Await current rates',INSUFFICIENT:'More data needed',CONSIDER:'Consider buying',WAIT:'Wait for a better dip'};

export default function HomePriceOutlook({metal,observations,market,today}) {
  const [range,setRange]=useState('7D');
  const opportunities=useMemo(()=>['week','month'].map(period=>({
    period,...buyingOpportunity(observations,metal,period,today,market)
  })),[observations,metal,today,market]);
  return <>
    <div className="price-chart-grid single-rate">
      <PriceHistoryChart key={metal+range+market?.asOfDate} metal={metal} observations={observations} period={range} asOfDate={market?.asOfDate}/>
    </div>
    <div className="periods metal-selector" role="group" aria-label="Home chart range" style={{marginTop:8}}>
      {ranges.map(([value,label])=><button key={value} aria-pressed={range===value} className={range===value?'selected':''} onClick={()=>setRange(value)}>{label}</button>)}
    </div>
    <h3 style={{margin:'22px 0 4px'}}>Buying opportunities</h3>
    {opportunities.map(({period,low,latestGap,status,count,start,end})=>
      <div className="target-row" key={period} style={{alignItems:'flex-start',flexWrap:'wrap'}}>
        <div><strong>{period==='week'?'This week':'This month'}</strong>
          {start&&<div className="hint" style={{margin:0}}>{formatDate(start)} – {formatDate(end)} · {count} observed days</div>}
          <div style={{marginTop:6}}>{low?<>Lowest so far: <strong>{money.format(low.priceInrPerGram)}/g</strong> · {formatDate(low.date)}</>:'No verified prices yet'}</div>
          {latestGap!==null&&<div className="hint" style={{margin:0}}>Latest observed price: {latestGap===0?'at the low':money.format(latestGap)+'/g above the low'}</div>}
        </div>
        <span className={'signal '+(status==='CONSIDER'?'buy':'neutral')}>{labels[status]||labels.PENDING}</span>
      </div>)}
    <p className="hint" style={{fontSize:12}}>India benchmark (not selected-city retail prices). Consider buying when today's verified price is within 1% of the period low and the existing BUY signal agrees. Two observed days are required. Future lows are uncertain; compare actual jeweller prices, taxes and charges.</p>
  </>;
}
