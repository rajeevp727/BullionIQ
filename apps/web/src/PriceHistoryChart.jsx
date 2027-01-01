import { useMemo, useRef, useState } from 'react';
import { buildChartPath, buildChartPoints, selectHistory, nearestChartPoint, historyRupeeChange } from './history-chart.js';

const formatter = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2
});
const formatINR = value => formatter.format(value);
const dateFormatter = new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeZone:'UTC'});
const formatDate = date => dateFormatter.format(new Date(date+'T00:00:00Z'));

export default function PriceHistoryChart({ metal, observations, period, asOfDate }) {
  const {rows,points,path,change} = useMemo(()=>{
    const rows=selectHistory(observations,metal,period,asOfDate);
    const points=buildChartPoints(rows);
    return {rows,points,path:buildChartPath(points),change:historyRupeeChange(observations,metal,period,asOfDate,rows)};
  },[observations,metal,period,asOfDate]);
  const [activeIndex,setActiveIndex] = useState(null);
  const drag=useRef(null);
  const active=activeIndex===null?null:points[activeIndex]??null;
  function selectAt(event) {
    const r=event.currentTarget.getBoundingClientRect();
    if(r.width<=0)return;
    const selected=nearestChartPoint(points,(event.clientX-r.left)*640/r.width);
    if(selected>=0)setActiveIndex(selected);
  }
  function pointerDown(event) {
    if(!event.isPrimary || (event.pointerType==='mouse' && event.button!==0) || (event.pointerType==='touch'&&(window.visualViewport?.scale??1)>1.01))return;
    drag.current=event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    selectAt(event);
  }
  function pointerMove(event) {
    if(event.pointerType==='mouse' || drag.current===event.pointerId)selectAt(event);
  }
  function finishPointer(event) {
    if(drag.current===event.pointerId)drag.current=null;
  }
  function exploreByKey(event) {
    const current=activeIndex??points.length-1;
    const next={ArrowLeft:current-1,ArrowDown:current-1,ArrowRight:current+1,ArrowUp:current+1,Home:0,End:points.length-1}[event.key];
    if(event.key==='Escape'){setActiveIndex(null);return;}
    if(next===undefined)return;
    event.preventDefault();setActiveIndex(Math.max(0,Math.min(points.length-1,next)));
  }
  const isGold = metal === 'gold';
  const label = isGold ? 'Gold · 24K / 999' : 'Silver · 999';

  return <article className={`price-chart-card ${isGold ? 'gold-chart' : 'silver-chart'}`}>
    <div className="price-chart-heading">
      <div><div className="eyebrow">{label}</div><strong>{rows.length ? formatINR(rows.at(-1).priceInrPerGram) : '—'}</strong></div>
      <span>{rows.length} {rows.length===1?'observation':'observations'}</span>
    </div>
    <div className="chart-range-summary"><span>{period} change / g</span><span className={'daily-movement history-change '+(!change?'unavailable':change.difference>0?'rate-up':change.difference<0?'rate-down':'')} title={change?`${change.from} to ${change.to}`:'Not enough verified observations to compare'} aria-label={change?`${period} change from ${change.from} to ${change.to}: ${change.difference<0?'decrease':change.difference>0?'increase':'unchanged'} ${formatINR(Math.abs(change.difference))} per gram`:`${period} change unavailable`}>{change? <>{change.difference>0?'▲ ':change.difference<0?'▼ ':<><span className="rate-up">▲</span><span className="rate-down">▼</span>{' '}</>}{formatINR(Math.abs(change.difference))}</>:'N/A'}</span></div>
    {rows.length > 0 && <div className="chart-range-summary"><span>{period} low: {formatINR(rows.reduce((min,row)=>Math.min(min,row.priceInrPerGram),Infinity))}</span><span>{period} high: {formatINR(rows.reduce((max,row)=>Math.max(max,row.priceInrPerGram),0))}</span><span>INR / gram</span></div>}
    {points.length ? <>
      <div className="chart-explorer" role="slider" tabIndex={0} aria-label={`${label} price history for ${period}. Use arrow keys to explore observations.`}
        aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={active ? activeIndex+1 : points.length}
        aria-valuetext={`${formatDate((active??points.at(-1)).date)}, ${formatINR((active??points.at(-1)).priceInrPerGram)} per gram`}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={finishPointer} onPointerCancel={finishPointer} onLostPointerCapture={finishPointer}
        onPointerLeave={e=>{if(e.pointerType==='mouse'&&drag.current===null)setActiveIndex(null)}} onKeyDown={exploreByKey} onFocus={()=>setActiveIndex(i=>i??points.length-1)} onBlur={()=>setActiveIndex(null)}>
      <svg className="price-chart-svg" viewBox="0 0 640 180" aria-hidden="true">
        <line x1="18" y1="18" x2="622" y2="18" className="chart-gridline"/>
        <line x1="18" y1="90" x2="622" y2="90" className="chart-gridline"/>
        <line x1="18" y1="162" x2="622" y2="162" className="chart-gridline"/>
        {path && <path d={path} className="price-chart-line"/>}
        {points.map(point => <circle key={point.date} cx={point.x} cy={point.y} r="3" className="price-chart-point"/>)}
        {active && <g className="chart-selection"><line x1={active.x} y1="8" x2={active.x} y2="172"/><circle cx={active.x} cy={active.y} r="7"/></g>}
      </svg>
      {active && <div className="chart-tooltip" role="tooltip" style={{'--tooltip-position':`${active.x/640*100}%`}}><span>{formatDate(active.date)}</span><strong>{formatINR(active.priceInrPerGram)} / g</strong></div>}
      </div>
      <div className="price-chart-dates"><span>{rows[0].date}</span>{rows.length>1 && <span>{rows.at(-1).date}</span>}</div>
      {period==='1D' && <p className="hint">Daily observation only; change compared with yesterday when available.</p>}
    </> : <div className="chart-empty-state">
      <strong>{rows.length ? 'Not enough observations to draw a trend' : 'No verified observations in this range'}</strong>
      <span>Only validated benchmark records are plotted.</span>
    </div>}
  </article>;
}
