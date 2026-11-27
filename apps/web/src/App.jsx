import { useEffect, useState } from 'react';
import { Activity, Bell, Coins, Gauge, History, LayoutDashboard, RefreshCw, Settings, ShieldCheck, TrendingUp } from 'lucide-react';

const formatINR = value => value == null ? '—' : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value);
const formatDate = value => value ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(`${value}T00:00:00+05:30`)) : 'No verified observation';

function MetalCard({ name, purity, unit, data, icon: Icon }) {
  const isBuy = data?.signal === 'BUY';
  return <article className="metal-card">
    <div className="metal-top"><div className="metal-icon"><Icon size={21} /></div><span className="purity">{purity}</span></div>
    <p className="eyebrow">{name} · {unit}</p>
    <div className="price">{data?.priceInrPerGram ? formatINR(data.priceInrPerGram) : 'Awaiting verified feed'}</div>
    <div className="price-note">{data?.priceInrPerGram ? `per gram · observation ${formatDate(data.asOf)}` : data?.status ?? 'No market price has been loaded yet'}</div>
    <div className="metal-bottom"><span className={`signal ${isBuy ? 'buy' : 'neutral'}`}>{data?.signal ?? 'WAIT'} · {data?.status ?? 'DATA REQUIRED'}</span><span className="change muted">{data?.drawdownFrom30dHighPct == null ? '—' : `${data.drawdownFrom30dHighPct.toFixed(2)}% vs 30-observation high`}</span></div>
    {data?.reasons?.length > 0 && <ul className="signal-reasons">{data.reasons.slice(0, 3).map((reason, i) => <li key={i}>{reason}</li>)}</ul>}
  </article>;
}

export default function App() {
  const [period, setPeriod] = useState('30D');
  const [report, setReport] = useState(null);
  const [observations, setObservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [reportResponse, historyResponse] = await Promise.all([
        fetch('./data/report.json', { cache: 'no-store' }),
        fetch('./data/observations.json', { cache: 'no-store' })
      ]);
      if (!reportResponse.ok || !historyResponse.ok) throw new Error('Daily market data has not been published yet.');
      const [nextReport, nextHistory] = await Promise.all([reportResponse.json(), historyResponse.json()]);
      setReport(nextReport);
      setObservations(Array.isArray(nextHistory) ? nextHistory : []);
    } catch (e) {
      setError(e.message);
      setReport(null);
      setObservations([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, []);

  const goldCount = observations.filter(x => x.metal === 'gold').length;
  const silverCount = observations.filter(x => x.metal === 'silver').length;
  const lastUpdated = report?.generatedAt ? new Date(report.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : null;

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Coins size={22}/></div><span>Bullion<span className="brand-accent">IQ</span></span></div>
      <div className="nav-label">WORKSPACE</div>
      <a className="nav-item active"><LayoutDashboard size={18}/> Overview</a>
      <a className="nav-item"><TrendingUp size={18}/> Market analysis</a>
      <a className="nav-item"><History size={18}/> Price history</a>
      <a className="nav-item"><Activity size={18}/> Purchase tracker</a>
      <div className="sidebar-bottom"><a className="nav-item"><Bell size={18}/> Alerts</a><a className="nav-item"><Settings size={18}/> Settings</a><div className="secure"><ShieldCheck size={16}/><span>Private workspace<br/><small>Your buying data stays yours</small></span></div></div>
    </aside>
    <main className="main">
      <header className="header"><div><div className="eyebrow">PERSONAL MARKET INTELLIGENCE</div><h1>Good evening.</h1><p className="subheading">Your gold and silver buying dashboard</p></div><button className="refresh" onClick={loadData} disabled={loading}><RefreshCw size={16}/> {loading ? 'Loading…' : 'Refresh'}</button></header>
      <section className="notice"><div className="notice-icon"><Gauge size={19}/></div><div><strong>{error ? 'Market data not available' : report ? 'IBJA benchmark data' : 'Market data connection pending'}</strong><p>{error || (report ? `Latest analysis for ${formatDate(report.asOfDate)}. Rates are benchmark values excluding GST and making charges. Last dashboard update: ${lastUpdated}.` : 'BullionIQ only issues BUY or WAIT signals after receiving and validating market prices. No sample prices or fabricated recommendations are shown.')}</p></div></section>
      <section className="section-heading"><div><div className="eyebrow">TODAY'S SNAPSHOT</div><h2>Metal watchlist</h2></div><span className="asof">{report ? `As of ${formatDate(report.asOfDate)}` : 'No verified observation yet'}</span></section>
      <div className="metal-grid">
        <MetalCard name="Gold" purity="24K · 999" unit="INR / gram" data={report?.gold} icon={Coins}/>
        <MetalCard name="Silver" purity="999" unit="INR / gram" data={report?.silver} icon={Activity}/>
      </div>
      <section className="analysis-panel">
        <div className="section-heading"><div><div className="eyebrow">PRICE INTELLIGENCE</div><h2>Historical analysis</h2></div><div className="periods">{['7D','30D','90D','1Y'].map(p => <button key={p} className={period === p ? 'selected' : ''} onClick={() => setPeriod(p)}>{p}</button>)}</div></div>
        <div className="history-stats">
          <div><span>Gold observations</span><strong>{goldCount}</strong></div><div><span>Silver observations</span><strong>{silverCount}</strong></div>
          <div><span>Gold 30-day avg.</span><strong>{formatINR(report?.gold?.average30d)}</strong></div><div><span>Silver 30-day avg.</span><strong>{formatINR(report?.silver?.average30d)}</strong></div>
        </div>
        <div className="empty-chart"><div className="chart-symbol"><TrendingUp size={25}/></div><strong>{observations.length ? 'Historical observations are being collected' : 'Waiting for the first verified price history'}</strong><p>Daily benchmark observations are intended to build the trend analysis from 2 October 2026 onward. The selected range is {period}.</p></div>
      </section>
      <section className="bottom-grid"><article className="mini-panel"><div className="eyebrow">BUYING PLAN</div><h3>Your monthly targets</h3><div className="target-row"><span>Gold</span><strong>2 g / month</strong></div><div className="target-row"><span>Silver</span><strong>200 g / month</strong></div><p className="hint">Targets can be adjusted in Settings.</p></article><article className="mini-panel"><div className="eyebrow">SIGNAL RULES</div><h3>Independent decisions</h3><p className="rule"><span className="dot gold"></span> Gold gets its own BUY / WAIT assessment.</p><p className="rule"><span className="dot silver"></span> Silver gets its own BUY / WAIT assessment.</p><p className="hint">Stale or missing data always suppresses a BUY signal. Benchmark prices exclude GST and jeweller charges.</p></article></section>
      <footer>BullionIQ <span>·</span> IBJA benchmark via India API <span>·</span> India / INR</footer>
    </main>
  </div>;
}
