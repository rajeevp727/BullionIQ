import { useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, Bell, Coins, Gauge, History, LayoutDashboard, RefreshCw, Settings, ShieldCheck, TrendingUp } from 'lucide-react';

const formatINR = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);

function MetalCard({ name, purity, unit, price, change, signal, icon: Icon }) {
  const positive = change >= 0;
  return <article className="metal-card">
    <div className="metal-top"><div className="metal-icon"><Icon size={21} /></div><span className="purity">{purity}</span></div>
    <p className="eyebrow">{name} · {unit}</p>
    <div className="price">Awaiting verified feed</div>
    <div className="price-note">No market price has been loaded yet</div>
    <div className="metal-bottom"><span className="signal neutral">WAIT · DATA REQUIRED</span><span className="change muted">—</span></div>
  </article>;
}

export default function App() {
  const [period, setPeriod] = useState('30D');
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
      <header className="header"><div><div className="eyebrow">PERSONAL MARKET INTELLIGENCE</div><h1>Good evening.</h1><p className="subheading">Your gold and silver buying dashboard</p></div><button className="refresh" onClick={() => window.location.reload()}><RefreshCw size={16}/> Refresh</button></header>
      <section className="notice"><div className="notice-icon"><Gauge size={19}/></div><div><strong>Market data connection pending</strong><p>BullionIQ will only issue BUY or WAIT signals after it receives and validates real Indian market prices. No sample prices or fabricated recommendations are shown.</p></div></section>
      <section className="section-heading"><div><div className="eyebrow">TODAY'S SNAPSHOT</div><h2>Metal watchlist</h2></div><span className="asof">No verified observation yet</span></section>
      <div className="metal-grid">
        <MetalCard name="Gold" purity="24K · 999" unit="per gram" icon={Coins}/>
        <MetalCard name="Silver" purity="999" unit="per gram" icon={Activity}/>
      </div>
      <section className="analysis-panel">
        <div className="section-heading"><div><div className="eyebrow">PRICE INTELLIGENCE</div><h2>Historical analysis</h2></div><div className="periods">{['7D','30D','90D','1Y'].map(p => <button key={p} className={period === p ? 'selected' : ''} onClick={() => setPeriod(p)}>{p}</button>)}</div></div>
        <div className="empty-chart"><div className="chart-symbol"><TrendingUp size={25}/></div><strong>Waiting for the first verified price history</strong><p>Daily observations will build the trend line and rolling averages from 2 October 2026 onward.</p></div>
      </section>
      <section className="bottom-grid"><article className="mini-panel"><div className="eyebrow">BUYING PLAN</div><h3>Your monthly targets</h3><div className="target-row"><span>Gold</span><strong>2 g / month</strong></div><div className="target-row"><span>Silver</span><strong>200 g / month</strong></div><p className="hint">Targets can be adjusted in Settings.</p></article><article className="mini-panel"><div className="eyebrow">SIGNAL RULES</div><h3>Independent decisions</h3><p className="rule"><span className="dot gold"></span> Gold gets its own BUY / WAIT assessment.</p><p className="rule"><span className="dot silver"></span> Silver gets its own BUY / WAIT assessment.</p><p className="hint">Stale or missing data always suppresses a BUY signal.</p></article></section>
      <footer> BullionIQ <span>·</span> Built for informed, disciplined buying <span>·</span> India / INR</footer>
    </main>
  </div>;
}
