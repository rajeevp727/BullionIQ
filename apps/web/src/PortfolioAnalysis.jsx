import {useMemo,useState} from 'react';
import {analysePortfolio} from './portfolio-analysis.js';

const money=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'});
const amount=n=>n===null?'—':money.format(n);
export default function PortfolioAnalysis({records,market,today}) {
  const result=useMemo(()=>analysePortfolio(records,market,today),[records,market,today]);
  const [metric,select]=useState('spend');
  const months=result.months.slice(0,12);
  const peak=Math.max(1,...months.map(m=>m[metric]));
  if(!records.length)return null;
  return <details className="mini-panel insights">
    <summary>Estimated value {amount(result.value)} · Gain/loss {amount(result.gain)}</summary>
    <p className="hint">Indicative 999 benchmark adjusted for purity. Gain compares metal value with full invoice cost. Actual resale proceeds may differ.</p>
    {result.excluded>0 && <p>{result.excluded} future or invalid purchases excluded.</p>}
    {Object.entries(result.metals).map(([name,m])=>m.weight>0 && <article key={name}>
      <h3>{name==='gold'?'Gold':'Silver'} · {m.weight.toFixed(3)} g</h3>
      {m.unpriced>0 && <p className="hint">Valuation withheld for {m.unpriced} invoices without a usable purity or current price.</p>}
      <div className="history-stats">{[['Estimated value',m.value],['Unrealized gain/loss',m.gain],['Average cost / g',m.average],['Invoice cost',m.spend],['GST',m.gst],['Making charges',m.making]].map(([label,n])=><div key={label}><span>{label}</span><strong>{amount(n)}</strong></div>)}</div>
      {m.missingCosts>0 && <small>GST and making totals exclude {m.missingCosts} invoices with incomplete charges.</small>}
    </article>)}
    <h3>Last 12 purchase months</h3>
    <div className="periods">{['spend','gold','silver'].map(key=><button type="button" key={key} aria-pressed={metric===key} className={metric===key?'selected':''} onClick={()=>select(key)}>{key==='spend'?'Spend':key==='gold'?'Gold':'Silver'}</button>)}</div>
    {months.map(m=><div key={m.month} className="target-row"><span>{m.month}</span><meter aria-label={metric+' '+m.month} min={0} max={peak} value={m[metric]}/><strong>{metric==='spend'?amount(m.spend):m[metric].toFixed(3)+' g'}</strong></div>)}
  </details>;
}
