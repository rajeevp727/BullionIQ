import { useEffect, useRef, useState, useMemo, lazy, Suspense, Component } from 'react';
import { buildOAuthLoginUrl, exchangeAuthCode, logoutAuthSession, startOAuthCallbackAttempt, recordOAuthIntent, consumeOAuthIntent, requestEmailOtp, signInWithEmailOtp, validateAuthSession } from './auth-client.js';
import { readTheme, persistTheme, nextTheme, installDialogKeyboard } from './workspace-ui.js';
import { portfolioTotals } from './portfolio-view.js';
class WorkspaceBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="Workspace unavailable" tabIndex={-1}><p role="alert">This workspace could not load. Close it or reload the page after saving any other work.</p><button onClick={this.props.onClose}>Close</button></section></div>;
    return this.props.children;
  }
}
const AlertPanel = lazy(() => import('./AlertPanel.jsx'));
const BackupPanel = lazy(() => import('./BackupPanel.jsx'));
import { fetchCurrentAccount, previewAccountBackup, restoreAccountBackup, assertRestoreReady } from './backup-client.js';
const PurchaseTracker = lazy(() => import('./PurchaseTracker.jsx'));
import PriceHistoryChart from './PriceHistoryChart.jsx';
import { describeFreshness, sourceLabel } from './market-metadata.js';
import { commitSyncAcknowledgement, commitAccountMutation, hasUncertainRestore, markUncertainRestore, clearUncertainRestore, applyPurchaseOperation, reconcileAndSave, syncAccountOnSignIn, loadPendingPurchaseIds, recordPendingPurchases, acknowledgePendingPurchases, applyPurchaseChanges, createAccountSyncQueue, loadAccountUserData, loadDeletedPurchaseIds, recordPurchaseDeletions, acknowledgePurchaseDeletions, DEFAULT_USER_DATA, hasPendingTargets, setPendingTargets, hasPendingProfile, setPendingProfile, fetchUserData, loadAnonymousUserData, assertAnonymousWritable, mergeUserData, migrateLegacyUserDataOnce, saveAccountUserData, saveAnonymousUserData, saveUserData } from './cloud-data.js';
import { Activity, Bell, Coins, Gauge, History, LayoutDashboard, RefreshCw, Settings, ShieldCheck, TrendingUp, X, Mail, CalendarDays, UserRound, Chrome, Building2 } from 'lucide-react';

const currencyFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const formatINR = value => value == null ? '—' : currencyFormatter.format(value);
const dateFormatter = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const formatDate = value => value ? dateFormatter.format(new Date(`${value}T00:00:00+05:30`)) : 'No verified observation';

function MetalCard({ name, purity, unit, data, source, asOfDate, icon: Icon }) {
  const isBuy = data?.signal === 'BUY';
  const freshness = describeFreshness(data?.asOf, asOfDate);
  return <article className="metal-card">
    <div className="metal-top"><div className="metal-icon"><Icon size={21} /></div><span className="purity">{purity}</span></div>
    <p className="eyebrow">{name} · {unit}</p>
    <div className="price">{data?.priceInrPerGram ? formatINR(data.priceInrPerGram) : 'Awaiting verified feed'}</div>
    <div className="price-note">{data?.priceInrPerGram ? `per gram · observation ${formatDate(data.asOf)}` : data?.status ?? 'No market price has been loaded yet'}</div>
    <div className="benchmark-provenance"><span>Source: {sourceLabel(data, source)}</span><span className={`freshness-label ${freshness.status}`}>{freshness.label}</span></div>
    <div className="metal-bottom"><span className={`signal ${isBuy ? 'buy' : 'neutral'}`}>{data?.signal ?? 'WAIT'} · {data?.status ?? 'DATA REQUIRED'}</span><span className="change muted">{data?.drawdownFrom30dHighPct == null ? '—' : `${data.drawdownFrom30dHighPct.toFixed(2)}% vs 30-observation high`}</span></div>
    {data?.reasons?.length > 0 && <ul className="signal-reasons">{data.reasons.slice(0, 3).map((reason, i) => <li key={i}>{reason}</li>)}</ul>}
  </article>;
}

function AuthPanel({ onClose, onAuthenticated, initialNotice }) {
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [stage, setStage] = useState('email');
  const [notice, setNotice] = useState(initialNotice || 'Enter your email and we will send a one-time verification code.');
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef(false);
  const activeRef = useRef(true);
  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);
  const rawApiBase = import.meta.env.VITE_TRISEND_API_URL || '';
  const apiBase = rawApiBase.endsWith('/') ? rawApiBase.slice(0, -1) : rawApiBase;
  const appId = import.meta.env.VITE_TRISEND_APP_ID || 'bullioniq';
  function startOAuth(provider) {
    if (pendingRef.current) return;
    if (!apiBase) return setNotice('TriSend API is not configured.');
    const redirectUri = window.location.origin + window.location.pathname;
    try {
      const loginUrl = buildOAuthLoginUrl(apiBase, provider, appId, redirectUri);
      recordOAuthIntent(window.sessionStorage, redirectUri);
      window.location.assign(loginUrl);
    } catch (error) {
      try { consumeOAuthIntent(window.sessionStorage, redirectUri); } catch { /* unavailable storage */ }
      setNotice(error.message || 'Unable to start provider sign-in.');
    }
  }
  async function requestOtp(e) {
    e.preventDefault();
    if (pendingRef.current) return;
    if (!apiBase) return setNotice('TriSend API is not configured. Set VITE_TRISEND_API_URL.');
    pendingRef.current = true;
    const requestedEmail = email.trim();
    setBusy(true); setNotice('');
    try {
      const body = await requestEmailOtp(apiBase, requestedEmail, appId);
      if (!activeRef.current) return;
      setEmail(requestedEmail);
      setOtp('');
      setStage('otp'); setNotice(body.message || 'If the address is eligible, a verification code has been sent.');
    } catch (error) { if (activeRef.current) setNotice(error.message); }
    finally { pendingRef.current = false; if (activeRef.current) setBusy(false); }
  }
  async function verifyOtp(e) {
    e.preventDefault(); if (!apiBase || pendingRef.current) return;
    pendingRef.current = true;
    setBusy(true); setNotice('');
    try {
      const session = await signInWithEmailOtp(apiBase, { email, appId, otp });
      if (!activeRef.current) return;
      await onAuthenticated(session, () => activeRef.current);
    } catch (error) { if (activeRef.current) setNotice(error.message); }
    finally { pendingRef.current = false; if (activeRef.current) setBusy(false); }
  }
  return <div className="modal-backdrop" role="presentation"><section className="modal auth-modal" role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="auth-title">
    <button className="modal-close" onClick={()=>{activeRef.current=false;onClose();}} aria-label="Close"><X size={18}/></button>
    <div className="eyebrow">PRIVATE ACCOUNT</div><h2 id="auth-title">Sign in to BullionIQ</h2><p className="modal-copy">Verify your email with a one-time code through TriSend.</p>
    <div className="auth-divider"><span>EMAIL VERIFICATION</span></div>
    {stage === 'email' ? <form onSubmit={requestOtp}><label htmlFor="auth-email">Email address</label><input id="auth-email" type="email" autoComplete="email" maxLength={254} disabled={busy} required value={email} onChange={e=>{if(!pendingRef.current)setEmail(e.target.value);}} placeholder="you@example.com"/><button className="primary-button" disabled={!apiBase || busy}>{busy ? 'Sending…' : 'Send verification code'}</button></form> : <form onSubmit={verifyOtp}><label htmlFor="auth-otp">Six-digit verification code</label><input id="auth-otp" inputMode="numeric" autoComplete="one-time-code" disabled={busy} maxLength={6} pattern="[0-9]{6}" required value={otp} onChange={e=>{if(!pendingRef.current)setOtp(e.target.value.split('').filter(c => c >= '0' && c <= '9').join('').slice(0,6));}} placeholder="123456"/><button className="primary-button" disabled={!apiBase || busy || otp.length!==6}>{busy ? 'Verifying…' : 'Verify and sign in'}</button><button type="button" className="text-button" disabled={busy} onClick={()=>{if(pendingRef.current)return;setStage('email');setOtp('');setNotice('Enter your email to request a new code.')}}>Use a different email</button></form>}
    {stage === 'email' && <><div className="auth-divider"><span>OR CONTINUE WITH</span></div><div className="auth-provider-actions"><button type="button" className="text-button" disabled={!apiBase || busy} onClick={()=>startOAuth('google')}><Chrome size={16}/> Google</button><button type="button" className="text-button" disabled={!apiBase || busy} onClick={()=>startOAuth('microsoft')}><Building2 size={16}/> Microsoft</button></div></>}
    <p className="integration-note" role="status">{notice}</p><p className="privacy-note"><ShieldCheck size={14}/> Email codes expire after 10 minutes. Direct browser authentication is enabled; session tokens stay in memory only and are cleared when this page is reloaded.</p>
  </section></div>;
}
import { validateSettings } from './settings-validation.js';
import { downloadCacheRecovery } from './cache-recovery-export.js';
import { openAccountRepair, applyAccountRepair } from './cache-repair.js';
function SettingsPanel({ onClose, userData, onSave, syncError, onExportRecovery, onOpenRepair, onApplyRepair }) {
  const [repair, setRepair] = useState(null);
  const [corrected, setCorrected] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [profile, setProfile] = useState(userData.profile);
  const [targets, setTargets] = useState(userData.targets);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await onSave(validateSettings(profile, targets));
      setMessage('Preferences saved.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <div className="modal-backdrop"><section className="modal" role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="settings-title">
    <button className="modal-close" onClick={onClose} aria-label="Close"><X size={18}/></button>
    <div className="eyebrow">ACCOUNT PREFERENCES</div><h2 id="settings-title">Settings</h2><p className="modal-copy">Your personal details and monthly accumulation goals.</p>
    <form onSubmit={submit}>
      <div className="settings-fields">
        <label><span><UserRound size={14}/> Full name</span><input maxLength={100} value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})} placeholder="Your name"/></label>
        <label><span><CalendarDays size={14}/> Date of birth (optional)</span><input type="date" value={profile.dob || ''} onChange={e=>setProfile({...profile,dob:e.target.value})}/></label>
        <label><span>Gold target (grams / month)</span><input type="number" min="0" max="100000" step="0.1" required value={targets.gold} onChange={e=>setTargets({...targets,gold:e.target.value})}/></label>
        <label><span>Silver target (grams / month)</span><input type="number" min="0" max="100000" step="0.1" required value={targets.silver} onChange={e=>setTargets({...targets,silver:e.target.value})}/></label>
      </div>
      <p className="integration-note" role="status">{[message, syncError].filter(Boolean).join(' ') || 'Sign in to sync these preferences and purchases to your private account. Without sign-in, they remain on this device.'}</p>
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button>
    </form>
    <div className="integration-note"><p>Cache recovery: export a private copy of this account's local records, including unreadable records. This does not change or upload your data. Keep the file private.</p><button type="button" className="text-button" onClick={()=>{try { onExportRecovery(); setMessage('Recovery export requested. Keep the file private.'); } catch (error) { setMessage(error.message); }}}>Export private recovery file</button></div>
    {onOpenRepair && <div className="integration-note"><button type="button" className="text-button" disabled={busy} onClick={()=>{try { const snapshot=onOpenRepair(); setRepair(snapshot); setCorrected(snapshot.raw); setConfirmed(false); setMessage('Edit the damaged JSON only after exporting a private backup.'); } catch (error) { setMessage(error.message); }}}>Open damaged account cache for repair</button>{repair && <><label>Corrected ledger JSON<textarea rows={6} value={corrected} disabled={busy} onChange={e=>{setCorrected(e.target.value);setConfirmed(false);}}/></label><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed this corrected ledger and exported a private backup.</label><p>Repair writes only to this browser; the original is retained. Sign in again to resume normal synchronization.</p><button type="button" className="text-button" disabled={busy} onClick={()=>{setRepair(null);setCorrected('');setConfirmed(false);}}>Cancel repair</button><button type="button" className="primary-button" disabled={!confirmed || busy} onClick={async()=>{setBusy(true);try { const repaired=await onApplyRepair(repair,corrected); setProfile(repaired.profile); setTargets(repaired.targets); setRepair(null);setCorrected('');setConfirmed(false);setMessage('Local repair saved. Sign out and back in to resume synchronization.'); } catch(error){setMessage(error.message);} finally {setBusy(false);}}}>Save local repair</button></>}</div>}
    <p className="privacy-note"><ShieldCheck size={14}/> Email address is managed by your verified sign-in provider.</p>
  </section></div>;
}
const enqueueAccountSync = createAccountSyncQueue({ locks: globalThis.navigator?.locks, requireCrossTab: true });
export default function App() {
  const [theme, setTheme] = useState(() => readTheme(window));
  const [section, setSection] = useState('overview');
  useEffect(() => { document.documentElement.dataset.theme = theme; persistTheme(window, theme); }, [theme]);
  const [period, setPeriod] = useState('30D');
  const [report, setReport] = useState(null);
  const [observations, setObservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState('');
  useEffect(() => {
    if (!panel) return;
    let cleanup, current;
    const attach = () => {
      const next = document.querySelector('[role="dialog"], .purchase-overlay');
      if (next === current) return;
      cleanup?.(); current = next;
      cleanup = next ? installDialogKeyboard(document, () => setPanel('')) : undefined;
    };
    attach();
    const observer = new MutationObserver(attach);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => { observer.disconnect(); cleanup?.(); };
  }, [panel]);
  const [authUser, setAuthUser] = useState(null);
  const [authSession, setAuthSession] = useState(null);
  const [authNotice, setAuthNotice] = useState('');
  const [initialCache] = useState(() => {
    try { return { data: loadAnonymousUserData(), error: '' }; }
    catch (error) { return { data: DEFAULT_USER_DATA, error: error.message }; }
  });
  const [userData, setUserData] = useState(initialCache.data);
  const [syncError, setSyncError] = useState(initialCache.error);
  const activeSessionRef = useRef(null);
  const authAttemptRef = useRef(0);
  const oauthCallbackRef = useRef(null);
  const dataApiUrl = (import.meta.env.VITE_BULLIONIQ_DATA_API_URL || '').replace(/\/$/, '');
  async function syncUserData(session) {
    if (!session?.accessToken || !session?.user?.id) return;
    const userId = String(session.user.id);
    // Never merge the old, unscoped browser ledger into every account. Migrate
    // it once to the first account, then keep each account in its own local key.
    const publishData = data => { if (activeSessionRef.current === session) setUserData(data); };
    const publishError = error => { if (activeSessionRef.current === session) setSyncError(error); };
    return enqueueAccountSync(userId, async () => {
    if (activeSessionRef.current !== session) return;
    let accountLocal;
    try {
      if(hasUncertainRestore(userId)){
        if(!dataApiUrl)throw new Error('Restore recovery requires the configured data API.');
        const authoritative=await fetchCurrentAccount(dataApiUrl,session.accessToken,userId);
        const persisted=saveAccountUserData(userId,authoritative);
        acknowledgePendingPurchases(userId,loadPendingPurchaseIds(userId));
        acknowledgePurchaseDeletions(userId,loadDeletedPurchaseIds(userId));
        setPendingTargets(userId,false);setPendingProfile(userId,false);
        clearUncertainRestore(userId);
        publishData(persisted);publishError('');return;
      }
      accountLocal = migrateLegacyUserDataOnce(userId);
    }
    catch (error) { publishError(error.message); return; }
    publishData(accountLocal);
    if (!dataApiUrl) {
      publishError('Cloud sync API is not configured. This account remains on this device.');
      return;
    }
    try {

      const deletedPurchaseIds = loadDeletedPurchaseIds(userId);
      const pendingPurchaseIds = loadPendingPurchaseIds(userId);
      const saved = await syncAccountOnSignIn(dataApiUrl, session.accessToken, accountLocal, { userId, pendingTargets: hasPendingTargets(userId), pendingProfile: hasPendingProfile(userId), deletedPurchaseIds, pendingPurchaseIds });
      const persisted = commitSyncAcknowledgement(userId, saved, { deletedPurchaseIds, pendingPurchaseIds, profile:true, targets:true });
      publishData(persisted); publishError('');
    } catch (error) { publishError(error.message + ' This account\'s local records are preserved on this device.'); }
    });
  }
  async function updateUserData(patch) {
    const userId = authSession?.user?.id ? String(authSession.user.id) : null;
    const session = authSession;
    const baselinePurchases = userData.purchases;
    const publishData = data => { if (activeSessionRef.current === session) setUserData(data); };
    const publishError = error => { if (activeSessionRef.current === session) setSyncError(error); };
    const operation = async () => {
    if (activeSessionRef.current !== session) throw new Error('Account changed. Please reopen settings or purchases.');
    let current;
    try { if (!userId) assertAnonymousWritable(); current = userId ? loadAccountUserData(userId) : loadAnonymousUserData(); }
    catch (error) { publishError(error.message); throw error; }
    if (patch.purchaseOperation) {
      const { purchaseOperation, ...rest } = patch;
      patch = { ...rest, purchases: applyPurchaseOperation(current.purchases, purchaseOperation) };
    } else if (patch.purchases) {
      patch = { ...patch, purchases: applyPurchaseChanges(baselinePurchases, patch.purchases, current.purchases) };
    }
    const next = { ...current, ...patch };
    let local;
    try { local=userId ? commitAccountMutation(userId,current,patch) : saveAnonymousUserData(next); }
    catch(error){publishError(error.message);throw error;}
    publishData(local);
    if (authSession?.accessToken && dataApiUrl && userId) {
      try {
        const deletedPurchaseIds = loadDeletedPurchaseIds(userId);
        const pendingPurchaseIds = loadPendingPurchaseIds(userId);

        const saved = await reconcileAndSave(dataApiUrl, authSession.accessToken, local, { userId, pendingTargets: hasPendingTargets(userId), pendingProfile: hasPendingProfile(userId), deletedPurchaseIds, pendingPurchaseIds });
        const normalized = commitSyncAcknowledgement(userId, saved, { deletedPurchaseIds, pendingPurchaseIds, profile:true, targets:true });
        publishData(normalized); publishError('');
      } catch (error) {
        publishError(error.message + ' This account\'s local records are preserved on this device.');
        // Purchase form must not retry a committed local mutation as a new invoice.
        if (patch.purchases) return local;
        throw error;
      }
    }
    return local;
    };
    return enqueueAccountSync(userId || 'anonymous', operation);
  }
  async function runBackupAction(preview) {
    const session=authSession;
    const id=String(session?.user?.id ?? '');
    const guard=()=>{if(!id || !session?.accessToken || activeSessionRef.current!==session) throw new Error('Account changed. Reopen backups.');};
    return enqueueAccountSync(id,async()=>{
      guard();
      if(hasUncertainRestore(id))throw new Error('Restore outcome is uncertain. Sign out and sign in before using backups.');
      if (!preview) { const result=await previewAccountBackup(dataApiUrl,session.accessToken,id);guard();return result; }
      assertRestoreReady(id,preview.current);
      // Persist an explicit empty pending marker before the restore, preventing stale local fallback on the next sign-in.
      acknowledgePendingPurchases(id,[]);
      guard();
      markUncertainRestore(id);
      try {
        const restored=await restoreAccountBackup(dataApiUrl,session.accessToken,id,preview);
        const normalized=saveAccountUserData(id,restored);
        clearUncertainRestore(id);
        if(activeSessionRef.current===session){setUserData(normalized);setSyncError('');}
        return normalized;
      } catch(error) {
        if(activeSessionRef.current===session) setSyncError('Restore not confirmed on this device. Sign out and sign in to refresh the server ledger before retrying.');
        throw new Error(error.message+' Check the current server ledger before retrying.');
      }
    });
  }
  const rawTrisendBase = import.meta.env.VITE_TRISEND_API_URL || '';
  const trisendBase = rawTrisendBase.endsWith('/') ? rawTrisendBase.slice(0, -1) : rawTrisendBase;
  async function loadAuthSession(session, isCurrent = () => true) {
    if (!isCurrent()) return;
    const attempt = ++authAttemptRef.current;
    if (!trisendBase || !session?.accessToken) { setAuthUser(null); return; }
    try {
      const { session: activeSession, user } = await validateAuthSession(trisendBase, session);
      if (!isCurrent()) return;
      if (attempt !== authAttemptRef.current) return;
      setUserData(DEFAULT_USER_DATA); setSyncError(''); setPanel('');
      activeSessionRef.current = activeSession;
      setAuthSession(activeSession); setAuthUser(user);
      await syncUserData(activeSession);
    } catch (error) {
      if (!isCurrent()) return;
      if (attempt !== authAttemptRef.current) return;
      setUserData(DEFAULT_USER_DATA);
      activeSessionRef.current = null;
      setAuthUser(null); setAuthSession(null);
      throw error;
    }
  }
  async function signOut() {
    ++authAttemptRef.current;
    const session = authSession;
    activeSessionRef.current = null;
    setAuthUser(null); setAuthSession(null); setUserData(DEFAULT_USER_DATA);
    setSyncError(''); setPanel('');
    try {
      if (trisendBase && session?.accessToken) await logoutAuthSession(trisendBase, session);
    } catch (error) {
      if (activeSessionRef.current === null) setSyncError(error.message + ' This device has still been signed out locally.');
    }
  }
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
  useEffect(() => {
    const attempt = startOAuthCallbackAttempt(
      oauthCallbackRef.current,
      window.location.search,
      () => window.history.replaceState({}, document.title, window.location.pathname + window.location.hash),
      code => exchangeAuthCode(trisendBase, code),
      () => consumeOAuthIntent(window.sessionStorage, window.location.origin + window.location.pathname)
    );
    if (!attempt) return;
    oauthCallbackRef.current = attempt;
    if (attempt.authError) { setAuthNotice('Provider sign-in was not completed. Please try again.'); setPanel('auth'); return; }
    let cancelled = false;
    let generation = authAttemptRef.current;
    (async () => {
      try {
        const session = await attempt.sessionPromise;
        if (!cancelled && generation === authAttemptRef.current) {
          if (oauthCallbackRef.current === attempt) oauthCallbackRef.current = null;
          const validation = loadAuthSession(session, () => !cancelled);
          generation = authAttemptRef.current;
          await validation;
        }
      } catch (error) {
        if (!cancelled && generation === authAttemptRef.current) {
          setAuthNotice(error.message || 'Provider sign-in failed. Please try again.'); setPanel('auth');
        }
      } finally {
        // Do not retain a settled promise containing session tokens after use.
        if (!cancelled && oauthCallbackRef.current === attempt) oauthCallbackRef.current = null;
      }
    })();
    return () => { cancelled = true; };
  }, []);
  const holdings = useMemo(() => portfolioTotals(userData.purchases || []), [userData.purchases]);
  const { goldCount, silverCount } = useMemo(() => {
    let goldCount = 0, silverCount = 0;
    for (const item of observations) { if (item.metal === 'gold') goldCount++; else if (item.metal === 'silver') silverCount++; }
    return { goldCount, silverCount };
  }, [observations]);
  const lastUpdated = report?.generatedAt ? new Date(report.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : null;
  return <div className="shell">
    <a className="skip-link" href="#overview">Skip to dashboard</a>
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Coins size={22}/></div><span>Bullion<span className="brand-accent">IQ</span></span></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Workspace navigation">{[['overview', 'Overview', LayoutDashboard], ['market', 'Market analysis', TrendingUp], ['history', 'Price history', History]].map(([id, label, Icon]) => <a key={id} href={`#${id}`} aria-label={label} aria-current={section === id ? 'location' : undefined} className={`nav-item ${section === id ? 'active' : ''}`} onClick={()=>setSection(id)}><Icon size={18} aria-hidden="true"/> {label}</a>)}</nav><button className="nav-item nav-button" onClick={()=>setPanel("purchases")}><Activity size={18}/> Purchase tracker</button>
      <div className="sidebar-bottom"><button className="nav-item nav-button" onClick={()=>setPanel(authSession?.accessToken ? "alerts" : "auth")}><Bell size={18}/> Price alerts</button><button className="nav-item nav-button" onClick={()=>authUser ? signOut() : setPanel('auth')}><Bell size={18}/> {authUser ? 'Sign out' : 'Sign in / account'}</button><button className="nav-item nav-button" onClick={()=>setPanel(authSession?.accessToken ? 'backups' : 'auth')}><ShieldCheck size={18}/> Backups</button><button className="nav-item nav-button" onClick={()=>setPanel('settings')}><Settings size={18}/> Settings</button><div className="secure"><ShieldCheck size={16}/><span>Private workspace<br/><small>Your buying data stays yours</small></span></div></div>
    </aside>
    <main className="main" id="overview" tabIndex={-1}>
      <header className="header"><div><div className="eyebrow">PERSONAL MARKET INTELLIGENCE</div><h1>Good evening.</h1><p className="subheading">Your gold and silver buying dashboard</p></div><div className="header-actions"><button className="icon-button theme-toggle" aria-label={`Switch to ${nextTheme(theme)} theme`} onClick={()=>setTheme(nextTheme(theme))}>{theme === 'dark' ? '☀' : '☾'}</button><button className="icon-button" onClick={()=>setPanel('settings')} aria-label="Open settings"><Settings size={17}/></button><button className="refresh" onClick={loadData} disabled={loading}><RefreshCw size={16}/> {loading ? 'Loading…' : 'Refresh'}</button></div></header>
      <section className="notice" role="status"><div className="notice-icon"><Gauge size={19}/></div><div><strong>{loading ? 'Loading verified market data' : error ? 'Market data not available' : report ? (report.source || 'Verified benchmark data') : 'Market data connection pending'}</strong><p>{error || (report ? `Latest analysis for ${formatDate(report.asOfDate)}. Rates are benchmark values excluding GST and making charges. Last dashboard update: ${lastUpdated}.` : 'BullionIQ only issues BUY or WAIT signals after receiving and validating market prices. No sample prices or fabricated recommendations are shown.')}</p></div></section>
      <section id="market" tabIndex={-1} className="section-heading"><div><div className="eyebrow">TODAY'S SNAPSHOT</div><h2>Metal watchlist</h2></div><span className="asof">{report ? `As of ${formatDate(report.asOfDate)}` : 'No verified observation yet'}</span></section>
      {loading ? <div className="dashboard-state" role="status">Loading benchmark prices…</div> : error ? <div className="dashboard-state" role="alert"><p>Market data could not be loaded. No buying signal is available.</p><button className="refresh" onClick={loadData}>Retry market data</button></div> : <div className="metal-grid"><MetalCard name="Gold" purity="24K · 999" unit="INR / gram" data={report?.gold} source={report?.source} asOfDate={report?.asOfDate} icon={Coins}/><MetalCard name="Silver" purity="999" unit="INR / gram" data={report?.silver} source={report?.source} asOfDate={report?.asOfDate} icon={Activity}/></div>}
      <section className="mini-panel" aria-label="Recorded portfolio"><div className="eyebrow">YOUR RECORDED PORTFOLIO</div><div className="history-stats"><div><span>Total invoice spend</span><strong>{formatINR(holdings.spend)}</strong></div><div><span>Gold weight</span><strong>{holdings.gold.toFixed(3)} g</strong></div><div><span>Silver weight</span><strong>{holdings.silver.toFixed(3)} g</strong></div><div><span>Records</span><strong>{userData.purchases?.length || 0}</strong></div></div><p className="hint">Recorded gross weights and invoice costs, not current market valuation.</p></section>
      <section id="history" tabIndex={-1} className="analysis-panel"><div className="section-heading"><div><div className="eyebrow">PRICE INTELLIGENCE</div><h2>Historical analysis</h2></div><div className="periods">{['7D','30D','90D','1Y'].map(p=><button key={p} aria-pressed={period===p} className={period===p?'selected':''} onClick={()=>setPeriod(p)}>{p}</button>)}</div></div>
        <div className="history-stats"><div><span>Gold observations</span><strong>{goldCount}</strong></div><div><span>Silver observations</span><strong>{silverCount}</strong></div><div><span>Gold 30-day avg.</span><strong>{formatINR(report?.gold?.average30d)}</strong></div><div><span>Silver 30-day avg.</span><strong>{formatINR(report?.silver?.average30d)}</strong></div></div>
        {loading ? <div className="dashboard-state" role="status">Loading price history…</div> : error ? <div className="dashboard-state">Price history unavailable.</div> : <div className="price-chart-grid">
          <PriceHistoryChart metal="gold" observations={observations} period={period} asOfDate={report?.asOfDate}/>
          <PriceHistoryChart metal="silver" observations={observations} period={period} asOfDate={report?.asOfDate}/>
        </div>}
      </section>
      <section className="bottom-grid"><article className="mini-panel"><div className="eyebrow">BUYING PLAN</div><h3>Your monthly targets</h3><div className="target-row"><span>Gold</span><strong>{userData.targets.gold} g / month</strong></div><div className="target-row"><span>Silver</span><strong>{userData.targets.silver} g / month</strong></div><p className="hint">Targets can be adjusted in Settings.</p></article><article className="mini-panel"><div className="eyebrow">SIGNAL RULES</div><h3>Independent decisions</h3><p className="rule"><span className="dot gold"></span> Gold gets its own BUY / WAIT assessment.</p><p className="rule"><span className="dot silver"></span> Silver gets its own BUY / WAIT assessment.</p><p className="hint">Stale or missing data always suppresses a BUY signal. Benchmark prices exclude GST and jeweller charges.</p></article></section>
      <footer>BullionIQ <span>·</span> IBJA benchmark via India API <span>·</span> India / INR</footer>
    </main>
    {panel==='auth' && <AuthPanel initialNotice={authNotice} onClose={()=>{setPanel('');setAuthNotice('');}} onAuthenticated={loadAuthSession}/>}
    {panel==='settings' && <SettingsPanel onClose={()=>setPanel('')} userData={userData} syncError={syncError || (!dataApiUrl ? 'Cloud sync API is not configured yet. Preferences are saved locally until it is deployed.' : '')} onSave={patch=>updateUserData(patch)} onExportRecovery={()=>{if (activeSessionRef.current !== authSession) throw new Error('Account changed. Reopen settings.'); downloadCacheRecovery(authSession?.user?.id ?? null);}} onOpenRepair={authSession?.user?.id ? ()=>{if(activeSessionRef.current!==authSession) throw new Error('Account changed.');return openAccountRepair(String(authSession.user.id));} : undefined} onApplyRepair={async(snapshot, corrected)=>{const session=authSession;const id=String(session?.user?.id ?? '');return enqueueAccountSync(id,()=>{if(!id || activeSessionRef.current!==session) throw new Error('Account changed.');const next=applyAccountRepair(id,snapshot,corrected);setUserData(next);setSyncError('Local cache repaired. Sign out and sign back in to resume synchronization.');return next;});}}/>}
    <WorkspaceBoundary key={panel} onClose={()=>setPanel('')}><Suspense fallback={<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="Loading workspace" tabIndex={-1}><p role="status">Loading workspace…</p><button onClick={()=>setPanel('')}>Cancel</button></section></div>}>
    {panel==='backups' && authSession?.accessToken && <BackupPanel key={authUser?.id} configured={Boolean(dataApiUrl)} onClose={()=>setPanel('')} onPreview={()=>runBackupAction()} onRestore={runBackupAction}/>}
    {panel==='alerts' && authSession?.accessToken && <AlertPanel key={authUser?.id} apiBase={dataApiUrl} token={authSession.accessToken} onClose={()=>setPanel('')}/>}
    {panel==='purchases' && <PurchaseTracker onClose={()=>setPanel('')} userData={userData} onUserDataChange={updateUserData} syncError={syncError} isSignedIn={Boolean(authSession?.accessToken)} cloudSyncEnabled={Boolean(authSession?.accessToken && dataApiUrl)} marketReport={report}/>}
    </Suspense></WorkspaceBoundary>
  </div>;
}
