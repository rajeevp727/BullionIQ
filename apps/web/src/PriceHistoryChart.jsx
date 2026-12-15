import { useMemo } from 'react';
import { buildChartPath, buildChartPoints, selectHistory } from './history-chart.js';

const formatter = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2
});
const formatINR = value => formatter.format(value);

export default function PriceHistoryChart({ metal, observations, period, asOfDate }) {
  const {rows,points,path} = useMemo(()=>{
    const rows=selectHistory(observations,metal,period,asOfDate);
    const points=buildChartPoints(rows);
    return {rows,points,path:buildChartPath(points)};
  },[observations,metal,period,asOfDate]);
  const isGold = metal === 'gold';
  const label = isGold ? 'Gold · 24K / 999' : 'Silver · 999';

  return <article className={`price-chart-card ${isGold ? 'gold-chart' : 'silver-chart'}`}>
    <div className="price-chart-heading">
      <div><div className="eyebrow">{label}</div><strong>{rows.length ? formatINR(rows.at(-1).priceInrPerGram) : '—'}</strong></div>
      <span>{rows.length} observations</span>
    </div>
    {rows.length > 0 && <div className="chart-range-summary"><span>{period} low: {formatINR(rows.reduce((min,row)=>Math.min(min,row.priceInrPerGram),Infinity))}</span><span>{period} high: {formatINR(rows.reduce((max,row)=>Math.max(max,row.priceInrPerGram),0))}</span><span>INR / gram</span></div>}
    {points.length >= 2 ? <>
      <svg className="price-chart-svg" viewBox="0 0 640 180" role="img" aria-label={`${label} price history for ${period}`}>
        <line x1="18" y1="18" x2="622" y2="18" className="chart-gridline"/>
        <line x1="18" y1="90" x2="622" y2="90" className="chart-gridline"/>
        <line x1="18" y1="162" x2="622" y2="162" className="chart-gridline"/>
        <path d={path} className="price-chart-line"/>
        {points.map(point => <circle key={point.date} cx={point.x} cy={point.y} r="3" className="price-chart-point"/>)}
      </svg>
      <div className="price-chart-dates"><span>{rows[0].date}</span><span>{rows.at(-1).date}</span></div>
    </> : <div className="chart-empty-state">
      <strong>{rows.length ? 'Not enough observations to draw a trend' : 'No verified observations in this range'}</strong>
      <span>Only validated benchmark records are plotted.</span>
    </div>}
  </article>;
}
