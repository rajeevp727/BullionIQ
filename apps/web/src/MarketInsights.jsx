import {useMemo,useState} from 'react';
import {insights,plan,ratio} from './market-insights.js';

const percent=n=>n===null?'—':n.toFixed(2)+'%';
function History({metal,observations,period,date}) {
  const {change,volatility,dips,outcomes}=useMemo(()=>insights(observations,metal,period,date),[observations,metal,period,date]);
  return <article>
    <h3>{metal==='gold'?'Gold':'Silver'} · {period}</h3>
    <p>Change {percent(change)} · Volatility {percent(volatility)}</p>
    <p>{dips.length} observations at least 3% below the rolling 30-observation high</p>
    {dips.slice(-3).reverse().map(d=><p key={d.date}>{d.date} · {percent(d.drop)}</p>)}
    {Object.entries(outcomes).map(([signal,{hits,count}])=><p key={signal}>{signal} · {count?hits+' of '+count+' matched ('+percent(100*hits/count)+')':'No scored signals'}</p>)}
  </article>;
}
export default function MarketInsights({observations,period,market}) {
  const [amount,budget]=useState('');
  const [share,allocate]=useState(50);
  const result=plan(Number(amount),share,market);
  const rate=ratio(market);
  return <details className="mini-panel insights">
    <summary>Trends, signal history and monthly budget</summary>
    <p>Gold / silver ratio · {rate===null?'Matching current prices required':rate.toFixed(2)+' g silver per g gold'}</p>
    <div className="settings-fields">
      <label>Monthly budget (₹)<input type="number" min="0" step="0.01" max="1000000000" value={amount} onChange={e=>budget(e.target.value)}/></label>
      <label>Gold {share}% · Silver {100-share}%<input type="range" value={share} onChange={e=>allocate(Number(e.target.value))}/></label>
    </div>
    {result?.map(({metal,spend,grams})=><p key={metal}>{metal} · ₹{spend.toLocaleString('en-IN')} · {grams===null?'Current price unavailable':grams.toFixed(3)+' g'}</p>)}
    <p className="hint">Illustrative 999 metal quantities before GST, premiums and making charges. Adjust the split yourself.</p>
    {['gold','silver'].map(metal=><History key={metal} metal={metal} observations={observations} period={period} date={market?.asOfDate}/>)}
    <p className="hint">Volatility is the sample standard deviation of changes between observations. Historical simulation uses prices known through each date. BUY matches a rise and WAIT a fall at the next observation. Flat moves, insufficient history and pending outcomes are excluded. This does not measure returns or predict prices.</p>
  </details>;
}
