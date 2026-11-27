import { useEffect, useState } from 'react';
import { Activity, Bell, Coins, Gauge, History, LayoutDashboard, RefreshCw, Settings, ShieldCheck, TrendingUp, X, Mail, CalendarDays, UserRound, Chrome, Building2 } from 'lucide-react';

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

function AuthPanel({ onClose }) {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [stage, setStage] = useState('email');
  const [notice, setNotice] = useState('Authentication is not connected yet. Configure the secure BullionIQ backend before enabling sign-in.');
  const [busy, setBusy] = useState(false);
  const apiConfigured = Boolean(import.meta.env.VITE_BULLIONIQ_AUTH_BFF_URL);
  async function requestOtp(e) {
    e.preventDefault();
    if (!apiConfigured) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`${import.meta.env.VITE_BULLIONIQ_AUTH_BFF_URL}/auth/email-otp/request`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email }) });
      if (!response.ok) throw new Error('OTP could not be requested. Please try again later.');
      setStage('otp'); setNotice('If the address is eligible, an OTP has been sent.');
    } catch (error) { setNotice(error.message); } finally { setBusy(false); }
  }
  async function verifyOtp(e) {
    e.preventDefault();
    if (!apiConfigured) return;
    setBusy(true); setNotice('');
    try {
      const response = await fetch(`${import.meta.env.VITE_BULLIONIQ_AUTH_BFF_URL}/auth/email-otp/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email, otp }) });
      if (!response.ok) throw new Error('OTP verification failed. Check the code or request a new one.');
      setNotice('Verification accepted by the configured backend. Refresh the page to load your account.');
    } catch (error) { setNotice(error.message); } finally { setBusy(false); }
  }
  return <div className="modal-backdrop" role="presentation"><section className="modal auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
    <button className="modal-close" onClick={onClose} aria-label="Close"><X size={18}/></button>
    <div className="eyebrow">PRIVATE ACCOUNT</div><h2 id="auth-title">Sign in to BullionIQ</h2><p className="modal-copy">Use your preferred identity provider or verify your email with a one-time code.</p>
    <button className="provider-button" disabled><Chrome size={17}/> Continue with Google <span>Not connected</span></button>
    <button className="provider-button" disabled><Building2 size={17}/> Continue with Microsoft <span>Not connected</span></button>
    <div className="auth-divider"><span>OR USE EMAIL</span></div>
    {stage === 'email' ? <form onSubmit={requestOtp}><label htmlFor="auth-email">Email address</label><input id="auth-email" type="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/><button className="primary-button" disabled={!apiConfigured || busy}>{busy ? 'Sending…' : 'Send verification code'}</button></form> : <form onSubmit={verifyOtp}><label htmlFor="auth-otp">Verification code</label><input id="auth-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} required value={otp} onChange={e=>setOtp(e.target.value)} placeholder="Enter the code"/><button className="primary-button" disabled={!apiConfigured || busy}>{busy ? 'Verifying…' : 'Verify and activate account'}</button><button type="button" className="text-button" onClick={()=>setStage('email')}>Use a different email</button></form>}
    <p className="integration-note">{notice}</p><p className="privacy-note"><ShieldCheck size={14}/> OTP verification and sessions must be handled server-side. No credentials are stored in this browser.</p>
  </section></div>;
}

function SettingsPanel({ onClose }) {
  const [profile, setProfile] = useState({ name: '', email: '', dob: '' });
  const [message, setMessage] = useState('Profile editing will be enabled after the authenticated profile API is configured.');
  const configured = Boolean(import.meta.env.VITE_BULLIONIQ_PROFILE_API_URL);
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title">
    <button className="modal-close" onClick={onClose} aria-label="Close"><X size={18}/></button>
    <div className="eyebrow">ACCOUNT PREFERENCES</div><h2 id="settings-title">Settings</h2><p className="modal-copy">Your personal details and accumulation preferences.</p>
    <div className="settings-fields">
      <label><span><UserRound size={14}/> Full name</span><input value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})} placeholder="Your name"/></label>
      <label><span><Mail size={14}/> Email address</span><input type="email" value={profile.email} onChange={e=>setProfile({...profile,email:e.target.value})} placeholder="you@example.com"/></label>
      <label><span><CalendarDays size={14}/> Date of birth (optional)</span><input type="date" value={profile.dob} onChange={e=>setProfile({...profile,dob:e.target.value})}/></label>
    </div>
    <p className="integration-note">{message}</p><button className="primary-button" disabled={!configured} onClick={()=>setMessage('Profile API is configured but save handling must be completed by the secure backend.')}>Save profile</button>
    <p className="privacy-note"><ShieldCheck size={14}/> Email changes require re-verification. Date of birth is optional.</p>
  </section></div>;
}

export default function App() {
  const [period, setPeriod] = useState('30D');
  const [report, setReport] = useState(null);
  const [observations, setObservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState('');
  async function loadData() {
    setLoading(true); setError('');
    try {
      const [reportResponse, historyResponse] = await Promise.all([fetch('./data/report.json', { cache: 'no-store' }), fetch('./data/observations.json', { cache: 'no-store' })]);
      if (!reportResponse.ok || !historyResponse.ok) throw new Error('Daily market data has not been published yet.');
      const [nextReport, nextHistory] = await Promise.all([reportResponse.json(), historyResponse.json()]);
      setReport(nextReport); setObservations(Array.isArray(nextHistory) ? nextHistory : []);
    } catch (e) { setError(e.message); setReport(null); setObservations([]); }
    finally { setLoading(false); }
  }
  useEffect(() => { loadData(); }, []);
  const goldCount = observations.filter(x => x.metal === 'gold').length;
  const silverCount = observations.filter(x => x.metal === 'silver').length;
  const lastUpdated = report?.generatedAt ? new Date(report.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : null;
  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Coins size={22}/></div><span>Bullion<span className="brand-accent">IQ</span></span></div>
      <div className="nav-label">WORKSPACE</div>
      <a className="nav-item active"><LayoutDashboard size={18}/> Overview</a><a className="nav-item"><TrendingUp size={18}/> Market analysis</a><a className="nav-item"><History size={18}/> Price history</a><a className="nav-item"><Activity size={18}/> Purchase tracker</a>
      <div className="sidebar-bottom"><button className="nav-item nav-button" onClick={()=>setPanel('auth')}><Bell size={18}/> Sign in / account</button><button className="nav-item nav-button" onClick={()=>setPanel('settings')}><Settings size={18}/> Settings</button><div className="secure"><ShieldCheck size={16}/><span>Private workspace<br/><small>Your buying data stays yours</small></span></div></div>
    </aside>
    <main className="main">
      <header className="header"><div><div className="eyebrow">PERSONAL MARKET INTELLIGENCE</div><h1>Good evening.</h1><p className="subheading">Your gold and silver buying dashboard</p></div><div className="header-actions"><button className="icon-button" onClick={()=>setPanel('settings')} aria-label="Open settings"><Settings size={17}/></button><button className="refresh" onClick={loadData} disabled={loading}><RefreshCw size={16}/> {loading ? 'Loading…' : 'Refresh'}</button></div></header>
      <section className="notice"><div className="notice-icon"><Gauge size={19}/></div><div><strong>{error ? 'Market data not available' : report ? 'IBJA benchmark data' : 'Market data connection pending'}</strong><p>{error || (report ? `Latest analysis for ${formatDate(report.asOfDate)}. Rates are benchmark values excluding GST and making charges. Last dashboard update: ${lastUpdated}.` : 'BullionIQ only issues BUY or WAIT signals after receiving and validating market prices. No sample prices or fabricated recommendations are shown.')}</p></div></section>
      <section className="section-heading"><div><div className="eyebrow">TODAY'S SNAPSHOT</div><h2>Metal watchlist</h2></div><span className="asof">{report ? `As of ${formatDate(report.asOfDate)}` : 'No verified observation yet'}</span></section>
      <div className="metal-grid"><MetalCard name="Gold" purity="24K · 999" unit="INR / gram" data={report?.gold} icon={Coins}/><MetalCard name="Silver" purity="999" unit="INR / gram" data={report?.silver} icon={Activity}/></div>
      <section className="analysis-panel"><div className="section-heading"><div><div className="eyebrow">PRICE INTELLIGENCE</div><h2>Historical analysis</h2></div><div className="periods">{['7D','30D','90D','1Y'].map(p=><button key={p} className={period===p?'selected':''} onClick={()=>setPeriod(p)}>{p}</button>)}</div></div>
        <div className="history-stats"><div><span>Gold observations</span><strong>{goldCount}</strong></div><div><span>Silver observations</span><strong>{silverCount}</strong></div><div><span>Gold 30-day avg.</span><strong>{formatINR(report?.gold?.average30d)}</strong></div><div><span>Silver 30-day avg.</span><strong>{formatINR(report?.silver?.average30d)}</strong></div></div>
        <div className="empty-chart"><div className="chart-symbol"><TrendingUp size={25}/></div><strong>{observations.length?'Historical observations are being collected':'Waiting for the first verified price history'}</strong><p>Daily benchmark observations are intended to build the trend analysis from 2 October 2026 onward. The selected range is {period}.</p></div>
      </section>
      <section className="bottom-grid"><article className="mini-panel"><div className="eyebrow">BUYING PLAN</div><h3>Your monthly targets</h3><div className="target-row"><span>Gold</span><strong>2 g / month</strong></div><div className="target-row"><span>Silver</span><strong>200 g / month</strong></div><p className="hint">Targets can be adjusted in Settings.</p></article><article className="mini-panel"><div className="eyebrow">SIGNAL RULES</div><h3>Independent decisions</h3><p className="rule"><span className="dot gold"></span> Gold gets its own BUY / WAIT assessment.</p><p className="rule"><span className="dot silver"></span> Silver gets its own BUY / WAIT assessment.</p><p className="hint">Stale or missing data always suppresses a BUY signal. Benchmark prices exclude GST and jeweller charges.</p></article></section>
      <footer>BullionIQ <span>·</span> IBJA benchmark via India API <span>·</span> India / INR</footer>
    </main>
    {panel==='auth' && <AuthPanel onClose={()=>setPanel('')}/>}
    {panel==='settings' && <SettingsPanel onClose={()=>setPanel('')}/>}
  </div>;
}
