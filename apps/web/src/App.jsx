import { openBackup } from './account-crypto.js';
import { repositoryModeRequired, requireRepositoryMode } from './repository-mode.js';
import { isAndroidWorkspace } from './native-export.js';
import { useEffect, useRef, useState, useMemo, lazy, Suspense, Component } from 'react';
import { buildOAuthLoginUrl, exchangeAuthCode, logoutAuthSession, startOAuthCallbackAttempt, recordOAuthIntent, consumeOAuthIntent, requestEmailOtp, signInWithEmailOtp, validateAuthSession } from './auth-client.js';
import { readTheme, persistTheme, nextTheme, installDialogKeyboard, workspacePageFromHash } from './workspace-ui.js';
import { portfolioTotals } from './portfolio-view.js';
class WorkspaceBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed && this.props.inline) return <section className="mini-panel"><p role="alert">This workspace could not load. Return to Home or reload the page.</p><button className="text-button" onClick={this.props.onClose}>Return to Home</button></section>;
    if (this.state.failed) return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="Workspace unavailable" tabIndex={-1}><p role="alert">This workspace could not load. Close it or reload the page after saving any other work.</p><button onClick={this.props.onClose}>Close</button></section></div>;
    return this.props.children;
  }
}
const RepositorySyncPanel = lazy(() => import('./RepositorySyncPanel.jsx'));
const AlertPanel = lazy(() => import('./AlertPanel.jsx'));
const BackupPanel = lazy(() => import('./BackupPanel.jsx'));
const PurchaseTracker = lazy(() => import('./PurchaseTracker.jsx'));
import { watchIdle, watchSync } from './session-lifecycle.js';
const PriceHistoryChart=lazy(()=>import('./PriceHistoryChart.jsx'));
import { isIsoDate, marketReportView, sourceLabel } from './market-metadata.js';
import { applyPurchaseOperation, applyPurchaseChanges, createAccountSyncQueue, DEFAULT_USER_DATA, loadAnonymousUserData, assertAnonymousWritable, saveAnonymousUserData } from './cloud-data.js';
import { initializeAccount, transactAccount, changeLedger, restoreLedger, changeAlerts, alertView, collectLocalAlerts, indiaToday, downloadAccount, readAccountRaw, downloadRawAccount, combineImportedAccount } from './account-json.js';
import { Activity, Bell, Coins, Gauge, LayoutDashboard, RefreshCw, Settings, ShieldCheck, TrendingUp, X, CalendarDays, UserRound, Chrome, Building2, Wallet } from 'lucide-react';

const currencyFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const formatINR = value => value == null ? '—' : currencyFormatter.format(value);
const dateFormatter = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const formatDate = value => isIsoDate(value) ? dateFormatter.format(new Date(`${value}T00:00:00+05:30`)) : 'No verified observation';

function MetalCard({ name, purity, unit, data, source, icon: Icon }) {
  const isBuy = data?.signal === 'BUY';
  const freshness = data?.freshness || { status: 'unknown', label: 'Freshness unavailable' };
  return <article className="metal-card">
    <div className="metal-top"><div className="metal-icon"><Icon size={21} /></div><span className="purity">{purity}</span></div>
    <p className="eyebrow">{name} · {unit}</p>
    <div className="price">{data?.priceInrPerGram ? formatINR(data.priceInrPerGram) : 'Awaiting verified feed'}</div>
    <div className="price-note">{data?.priceInrPerGram ? `per gram · observation ${formatDate(data.asOf)}` : data?.status ?? 'No market price has been loaded yet'}</div>
    <div className="benchmark-provenance"><span>Source: {sourceLabel(data, source)}</span><span className={`freshness-label ${freshness.status}`}>{freshness.label}</span></div>
    <div className="metal-bottom"><span className={`signal ${isBuy ? 'buy' : 'neutral'}`}>{data?.signal ?? 'WAIT'} · {data?.status ?? 'DATA REQUIRED'}</span><span className="change muted">{!Number.isFinite(data?.drawdownFrom30dHighPct) ? '—' : `${data.drawdownFrom30dHighPct.toFixed(2)}% vs 30-observation high`}</span></div>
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
    if (isAndroidWorkspace()) return setNotice('Use email verification in the Android app. Google and Microsoft sign-in require a verified external-browser callback.');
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
    <Brand /><h2 id="auth-title">Sign in to BullionIQ</h2><p className="modal-copy">Verify your email with a one-time code through TriSend.</p>
    <div className="auth-divider"><span>EMAIL VERIFICATION</span></div>
    {stage === 'email' ? <form onSubmit={requestOtp}><label htmlFor="auth-email">Email address</label><input id="auth-email" type="email" autoComplete="email" maxLength={254} disabled={busy} required value={email} onChange={e=>{if(!pendingRef.current)setEmail(e.target.value);}} placeholder="you@example.com"/><button className="primary-button" disabled={!apiBase || busy}>{busy ? 'Sending…' : 'Send verification code'}</button></form> : <form onSubmit={verifyOtp}><label htmlFor="auth-otp">Six-digit verification code</label><input id="auth-otp" inputMode="numeric" autoComplete="one-time-code" disabled={busy} maxLength={6} pattern="[0-9]{6}" required value={otp} onChange={e=>{if(!pendingRef.current)setOtp(e.target.value.split('').filter(c => c >= '0' && c <= '9').join('').slice(0,6));}} placeholder="123456"/><button className="primary-button" disabled={!apiBase || busy || otp.length!==6}>{busy ? 'Verifying…' : 'Verify and sign in'}</button><button type="button" className="text-button" disabled={busy} onClick={()=>{if(pendingRef.current)return;setStage('email');setOtp('');setNotice('Enter your email to request a new code.')}}>Use a different email</button></form>}
    {stage === 'email' && isAndroidWorkspace() && <p className="privacy-note">Use email verification in the Android app. Google and Microsoft sign-in remain available on the website.</p>}
    {stage === 'email' && !isAndroidWorkspace() && <><div className="auth-divider"><span>OR CONTINUE WITH</span></div><div className="auth-provider-actions"><button type="button" className="text-button" disabled={!apiBase || busy} onClick={()=>startOAuth('google')}><Chrome size={16}/> Google</button><button type="button" className="text-button" disabled={!apiBase || busy} onClick={()=>startOAuth('microsoft')}><Building2 size={16}/> Microsoft</button></div></>}
    <p className="integration-note" role="status">{notice}</p><p className="privacy-note"><ShieldCheck size={14}/> Email codes expire after 10 minutes. Direct browser authentication is enabled; session tokens stay in memory only and are cleared when this page is reloaded.</p>
  </section></div>;
}
import { validateSettings } from './settings-validation.js';
import { downloadCacheRecovery } from './cache-recovery-export.js';
import { openAccountRepair, applyAccountRepair } from './cache-repair.js';
function SettingsPanel({ userData, onSave, syncError, onExportRecovery, onExportLocal, onExportHistorical, onOpenRepair, onApplyRepair, sharedSync }) {
  const [repair, setRepair] = useState(null);
  const [corrected, setCorrected] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [profile, setProfile] = useState(userData.profile);
  const [targets, setTargets] = useState(userData.targets);
  const settingsBaseline=useRef(userData);
  const [message, setMessage] = useState('');
  const [recoveryKey,setRecoveryKey]=useState('');
  const [busy, setBusy] = useState(false);
  const exporting=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  async function exportRecovery(action) {
    if(exporting.current||recoveryKey)return;
    exporting.current=true;setBusy(true);setMessage('');
    try {setRecoveryKey(await action(()=>mounted.current));setMessage('Encrypted recovery file exported. Save its separate key before exporting again.');}
    catch(error){setMessage(error.message);}
    finally{exporting.current=false;setBusy(false);}
  }
  async function submit(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      settingsBaseline.current=await onSave(validateSettings(profile, targets),settingsBaseline.current);
      setMessage('Preferences saved.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <section className="modal workspace-inline" aria-labelledby="settings-title">
    <div className="eyebrow">ACCOUNT PREFERENCES</div><h2 id="settings-title">Settings</h2><p className="modal-copy">Your personal details and monthly accumulation goals.</p>
    <form onSubmit={submit}>
      <div className="settings-fields">
        <label><span><UserRound size={14}/> Full name</span><input maxLength={100} value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})} placeholder="Your name"/></label>
        <label><span><CalendarDays size={14}/> Date of birth (optional)</span><input type="date" value={profile.dob || ''} onChange={e=>setProfile({...profile,dob:e.target.value})}/></label>
        <label><span>Gold target (grams / month)</span><input type="number" min="0" max="100000" step="0.1" required value={targets.gold} onChange={e=>setTargets({...targets,gold:e.target.value})}/></label>
        <label><span>Silver target (grams / month)</span><input type="number" min="0" max="100000" step="0.1" required value={targets.silver} onChange={e=>setTargets({...targets,silver:e.target.value})}/></label>
      </div>
      <p className="integration-note" role="status">{[message, syncError].filter(Boolean).join(' ') || (sharedSync ? 'Preferences and purchases are saved in your shared account.' : 'Preferences and purchases stay on this device. Sign in to keep them separated by account.')}</p>
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button>
    </form>
    <div className="integration-note"><p>Cache recovery: export a private copy of this account's local records, including unreadable records. This does not change or upload your data. Keep the file private.</p><button type="button" className="text-button" disabled={busy||Boolean(recoveryKey)} onClick={()=>exportRecovery(onExportRecovery)}>Export private recovery file</button></div>
    {recoveryKey && <label>Recovery key<input readOnly value={recoveryKey} onFocus={e=>e.target.select()}/><button type="button" className="text-button" onClick={()=>setRecoveryKey('')}>Hide key</button></label>}
    {onExportHistorical && <button type="button" className="text-button" disabled={busy||Boolean(recoveryKey)} onClick={()=>exportRecovery(onExportHistorical)}>Export historical recovery archive</button>}
    {onExportLocal && <button type="button" className="text-button" disabled={busy||Boolean(recoveryKey)} onClick={()=>exportRecovery(onExportLocal)}>Export previous device-local data</button>}
    {onOpenRepair && <div className="integration-note"><button type="button" className="text-button" disabled={busy} onClick={()=>{try { const snapshot=onOpenRepair(); setRepair(snapshot); setCorrected(snapshot.raw); setConfirmed(false); setMessage('Edit the damaged JSON only after exporting a private backup.'); } catch (error) { setMessage(error.message); }}}>Open damaged account cache for repair</button>{repair && <><label>Corrected ledger JSON<textarea rows={6} value={corrected} disabled={busy} onChange={e=>{setCorrected(e.target.value);setConfirmed(false);}}/></label><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed this corrected ledger and exported a private backup.</label><p>Repair writes only to this browser; the original is retained. Sign in again to resume normal synchronization.</p><button type="button" className="text-button" disabled={busy} onClick={()=>{setRepair(null);setCorrected('');setConfirmed(false);}}>Cancel repair</button><button type="button" className="primary-button" disabled={!confirmed || busy} onClick={async()=>{setBusy(true);try { const repaired=await onApplyRepair(repair,corrected); setProfile(repaired.profile); setTargets(repaired.targets); setRepair(null);setCorrected('');setConfirmed(false);setMessage('Local repair saved. Sign out and back in to resume synchronization.'); } catch(error){setMessage(error.message);} finally {setBusy(false);}}}>Save local repair</button></>}</div>}
    <p className="privacy-note"><ShieldCheck size={14}/> Email address is managed by your verified sign-in provider.</p>
  </section>;
}
const workspacePages = [
  ['home', 'Home', LayoutDashboard],
  ['prices', 'Prices', TrendingUp],
  ['portfolio', 'Portfolio', Wallet],
  ['alerts', 'Alerts', Bell],
  ['settings', 'Settings', Settings],
];
const sectionFromHash = () => workspacePageFromHash(window.location.hash);
const enqueueAccountSync = createAccountSyncQueue({ locks: globalThis.navigator?.locks, requireCrossTab: true });
export default function App() {
  const [theme, setTheme] = useState(() => readTheme(window));
  const [section, setSection] = useState(sectionFromHash);
  const [purchaseVisited, setPurchaseVisited] = useState(() => sectionFromHash() === 'portfolio');
  useEffect(() => {
    const navigate = () => setSection(sectionFromHash());
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    if (section === 'portfolio') setPurchaseVisited(true);
    window.scrollTo(0, 0);
  }, [section]);
  useEffect(() => { document.documentElement.dataset.theme = theme; persistTheme(window, theme); }, [theme]);
  const [period, setPeriod] = useState('30D');
  const [report, setReport] = useState(null);
  const [marketDay, setMarketDay] = useState(() => indiaToday());
  useEffect(() => {
    const update = () => setMarketDay(indiaToday());
    const timer = setInterval(update, 30000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  const marketView = useMemo(() => marketReportView(report, marketDay), [report, marketDay]);
  const [observations, setObservations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState('');
  useEffect(() => {
    if (!panel) return;
    let cleanup, current;
    const attach = () => {
      const next = document.querySelector('[role="dialog"]');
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
  const [accountReady,setAccountReady]=useState(false);
  const repositoryRef=useRef(null);
  const [sharedSync,setSharedSync]=useState(false);
  const [repositoryRequired,setRepositoryRequired]=useState(false);
  const [repositoryConnecting,setRepositoryConnecting]=useState(false);
  const connectingRef=useRef(false);
  const resetRepository=()=>{
    repositoryRef.current?.close();repositoryRef.current=null;
    connectingRef.current=false;setSharedSync(false);setRepositoryRequired(false);setRepositoryConnecting(false);
  };
  async function connectSharedRepository(credentials) {
    const session=activeSessionRef.current;
    const userId=String(session?.user?.id ?? '');
    if(!userId||connectingRef.current||repositoryRef.current)throw new Error('Verified account required.');
    connectingRef.current=true;setRepositoryConnecting(true);
    const guard=()=>activeSessionRef.current===session;
    try {
      return await enqueueAccountSync(userId,async()=>{
        if(!guard())throw new Error('Account changed.');
        if(credentials.create && (!accountReady || await repositoryModeRequired(userId)))
          throw new Error('Reconnect the existing account or explicitly switch to device-only storage first.');
        if(!guard())throw new Error('Account changed.');
        const activate=async()=>{
          if(!guard())throw new Error('Account changed.');
          await requireRepositoryMode(userId,true);
          if(!guard())throw new Error('Account changed.');
          setRepositoryRequired(true);setAccountReady(false);setUserData(DEFAULT_USER_DATA);
        };
        let client;
        try {
          const {connectRepositoryStore}=await import('./repository-store.js');
          client=await connectRepositoryStore({accountId:userId,token:credentials.token,recoveryKey:credentials.recoveryKey,guard,activate});
          credentials.token='';credentials.recoveryKey='';
          const document=credentials.create ? await client.create(()=>initializeAccount(userId,{guard})) : await client.connect();
          if(!guard())throw new Error('Account changed.');
          repositoryRef.current=client;setSharedSync(true);setUserData(document.ledger);
          setAccountReady(true);setSyncError('');
        } catch(error) {
          client?.close();
          if(guard())setSyncError(error.message);
          throw error;
        }
      });
    } finally {
      credentials.token='';credentials.recoveryKey='';
      if(guard()){connectingRef.current=false;setRepositoryConnecting(false);}
    }
  }
  async function useDeviceOnly() {
    const session=activeSessionRef.current;
    const userId=String(session?.user?.id ?? '');
    if(!userId||connectingRef.current)throw new Error('Verified account required.');
    if(!window.confirm('Switch to device-only storage? Shared changes will not be copied locally. Export your shared backup first.'))return false;
    connectingRef.current=true;setRepositoryConnecting(true);
    const guard=()=>activeSessionRef.current===session;
    try {
      await enqueueAccountSync(userId,async()=>{
        if(!guard())throw new Error('Account changed.');
        await requireRepositoryMode(userId,false);
        if(!guard())throw new Error('Account changed.');
        repositoryRef.current?.close();repositoryRef.current=null;
        setSharedSync(false);setRepositoryRequired(false);setAccountReady(false);setUserData(DEFAULT_USER_DATA);
      });
      if(guard())await syncUserData(session);
      return guard();
    } finally {if(guard()){connectingRef.current=false;setRepositoryConnecting(false);}}
  }
  async function syncUserData(session) {
    if (!session?.accessToken || !session?.user?.id) return;
    const userId=String(session.user.id);
    const guard=()=>activeSessionRef.current===session;
    const publishData = data => { if (activeSessionRef.current === session) setUserData(data); };
    return enqueueAccountSync(userId,async()=>{
      if (activeSessionRef.current !== session) return;
      try {
        const required=await repositoryModeRequired(userId);
        if(!guard())return;
        setRepositoryRequired(required);
        if(required){setAccountReady(false);setSyncError('Reconnect GitHub account storage in Settings before editing.');return;}
        const document=await initializeAccount(userId,{guard});
        publishData(document.ledger);
        let warning='';
        try {
          // The queue already holds the origin-wide legacy migration lock.
          // Shared-only accounts must not remove unclaimed/unmigrated local records.
          await (await import('./legacy-vault.js')).protectLegacy(userId,{guard});
        } catch {warning='Historical recovery protection incomplete. Review the encrypted archive and remaining source records.';}
        if(guard()){setAccountReady(true);setSyncError(warning);}
      } catch(error){if(guard()){setAccountReady(false);setSyncError(error.message+' Original records remain untouched.');}}
    });
  }
  async function updateUserData(patch, baseline=userData) {
    const session=authSession;
    const userId=session?.user?.id?String(session.user.id):null;
    const selectedRepository=repositoryRef.current;
    const publishData = data => { if (activeSessionRef.current === session) setUserData(data); };
    return enqueueAccountSync(userId || 'anonymous',async()=>{
      if (activeSessionRef.current !== session) throw new Error('Account changed. Please reopen settings or purchases.');
      if(connectingRef.current || repositoryRef.current!==selectedRepository)throw new Error('Storage mode changed. Reopen settings or purchases.');
      try {
        let local;
        if(userId){
          if(!accountReady) throw new Error('Account storage is not ready. Reconnect in Settings.');
          if(await repositoryModeRequired(userId)!==Boolean(selectedRepository))throw new Error('Storage mode changed in another tab. Sign out and reconnect.');
          const mutate=doc=>changeLedger(doc,patch,baseline);
          const guard=()=>activeSessionRef.current===session && repositoryRef.current===selectedRepository && !connectingRef.current;
          if(!guard())throw new Error('Account changed.');
          const document=selectedRepository ? await selectedRepository.transact(mutate) : await transactAccount(userId,mutate,{guard});
          local=document.ledger;
        } else {
          assertAnonymousWritable();
          const current=loadAnonymousUserData();
          const next={...current,...patch};
          if(patch.purchaseOperation) {next.purchases=applyPurchaseOperation(current.purchases,patch.purchaseOperation);delete next.purchaseOperation;}
          else if(patch.purchases) next.purchases=applyPurchaseChanges(baseline.purchases,patch.purchases,current.purchases);
          local=saveAnonymousUserData(next);
        }
        publishData(local);
        if(activeSessionRef.current===session)setSyncError('');
        return local;
      } catch(error){if(activeSessionRef.current===session)setSyncError(error.message);throw error;}
    });
  }
  function accountOperation(session,mutate) {
    const userId=String(session?.user?.id ?? '');
    const selectedRepository=repositoryRef.current;
    const guard=()=>Boolean(accountReady && userId && session?.accessToken && activeSessionRef.current===session && !connectingRef.current && repositoryRef.current===selectedRepository);
    if(!guard())return Promise.reject(new Error('Verified account storage is not ready.'));
    return enqueueAccountSync(userId,async()=>{
      if(!guard() || await repositoryModeRequired(userId)!==Boolean(selectedRepository) || !guard())throw new Error('Account or storage mode changed. Reconnect in Settings.');
      return selectedRepository ? selectedRepository.transact(mutate) : transactAccount(userId,mutate,{guard});
    }).then(document=>{
      if(!guard() || !document)throw new Error('Account changed. Reopen this workspace.');
      return document;
    });
  }
  async function runBackupAction(preview) {
    const session=authSession;
    const document=await accountOperation(session,preview?doc=>restoreLedger(doc,preview):null);
    if(preview){setUserData(document.ledger);setSyncError('');return document.ledger;}
    return {current:document.ledger,backup:document.backup};
  }
  async function runImport(raw,recoveryKey) {
    const session=authSession;
    const plain=await openBackup(raw,String(session?.user?.id),recoveryKey);
    const document=await accountOperation(session,doc=>{
      if(doc.ledger.revision!==userData.revision)throw new Error('Ledger changed. Reopen backups before restoring.');
      return combineImportedAccount(doc,plain);
    });
    setUserData(document.ledger);setSyncError('');
  }
  async function localAlertRequest(resource,payload) {
    const document=await accountOperation(authSession,payload?doc=>changeAlerts(doc,payload):doc=>collectLocalAlerts(doc,report,indiaToday()));
    return resource==='history'?document.alerts.history:alertView(document);
  }
  const [refreshError,setRefreshError]=useState('');
  const [expired,setExpired]=useState(false);
  useEffect(()=>{
    if(!authSession)return;
    return watchIdle(window,()=>{
      if(activeSessionRef.current!==authSession)return;
      setExpired(true);
      void signOut();
    });
  },[authSession]);
  useEffect(()=>{
    setRefreshError('');
    if(!accountReady || !authSession || repositoryConnecting)return;
    let current=true;
    const stop=watchSync(window,async()=>{
      const result=await accountOperation(authSession,doc=>collectLocalAlerts(doc,report,indiaToday()));
      if(current && activeSessionRef.current===authSession)
        setUserData(old=>old.revision===result.ledger.revision?old:result.ledger);
    },setRefreshError,sharedSync);
    return ()=>{current=false;stop();};
  },[authSession,accountReady,report,sharedSync,repositoryConnecting]);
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
      setUserData(DEFAULT_USER_DATA); setAccountReady(false); setSyncError(''); setPanel('');
      resetRepository();
      activeSessionRef.current = activeSession;
      setExpired(false);setAuthSession(activeSession); setAuthUser(user);
      await syncUserData(activeSession);
    } catch (error) {
      if (!isCurrent()) return;
      if (attempt !== authAttemptRef.current) return;
      setUserData(DEFAULT_USER_DATA);
      activeSessionRef.current = null;
      resetRepository();
      setAuthUser(null); setAuthSession(null);
      throw error;
    }
  }
  async function signOut() {
    ++authAttemptRef.current;
    const session = authSession;
    activeSessionRef.current = null;
    resetRepository();
    setAuthUser(null); setAuthSession(null); setUserData(DEFAULT_USER_DATA); setAccountReady(false);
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
  const lastUpdated = Number.isFinite(Date.parse(report?.generatedAt)) ? new Date(report.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : null;
  const pageHeading = { home: 'Home', prices: 'Prices', portfolio: 'Portfolio', alerts: 'Alerts', settings: 'Settings' };
  const pageDescription = { home: 'Your gold and silver buying dashboard', prices: 'Verified benchmarks and price history', portfolio: 'Your gold and silver purchase ledger', alerts: 'Manage buying notifications', settings: 'Account and preferences' };
  return <div className={`shell ${isAndroidWorkspace() ? 'android-workspace' : ''}`}>
    <a className="skip-link" href="#workspace-content" onClick={event=>{event.preventDefault();document.getElementById('workspace-content')?.focus();}}>Skip to dashboard</a>
    <aside className="sidebar">
      <Brand />
      <div className="nav-label">WORKSPACE</div>
      <nav className="workspace-nav" aria-label="Workspace navigation">{workspacePages.map(([id, label, Icon]) =>
        <a key={id} href={`#${id}`} aria-label={label} aria-current={section === id ? 'page' : undefined} className={`nav-item ${section === id ? 'active' : ''}`} onClick={()=>setSection(id)}><Icon size={21} aria-hidden="true"/><span>{label}</span></a>
      )}</nav>
      <div className="sidebar-bottom"><div className="secure"><ShieldCheck size={16}/><span>Private workspace<br/><small>Your buying data stays yours</small></span></div></div>
    </aside>
    <main className="main" id="workspace-content" tabIndex={-1}>
      <header className="header"><div><div className="market-heading"><Brand /><span className="eyebrow">INDIA / INR</span></div><h1>{pageHeading[section]}</h1><p className="subheading">{pageDescription[section]}</p></div><div className="header-actions"><button className="icon-button theme-toggle" aria-label={`Switch to ${nextTheme(theme)} theme`} onClick={()=>setTheme(nextTheme(theme))}>{theme === 'dark' ? '☀' : '☾'}</button><button className="icon-button" onClick={()=>{window.location.hash="settings";setSection("settings");}} aria-label="Open settings"><Settings size={17}/></button>{['home','prices'].includes(section) && <button className="refresh" onClick={loadData} disabled={loading}><RefreshCw size={16}/> {loading ? 'Loading…' : 'Refresh'}</button>}</div></header>
      {expired && !authSession && <p role="status" className="notice">Signed out after 10 minutes of inactivity. Sign in again in Settings.</p>}
      {authSession && refreshError && <p role="status" className="notice">{refreshError}</p>}
      {section === 'home' && <section aria-label="Home page">
        <section className="mini-panel overview-summary"><div className="eyebrow">LATEST SNAPSHOT</div><div className="overview-prices">{['gold','silver'].map(metal=><article key={metal}><span>{metal === 'gold' ? 'Gold · 24K' : 'Silver · 999'}</span><strong>{loading ? 'Loading…' : formatINR(marketView?.[metal]?.priceInrPerGram)}</strong><small>per gram · {marketView?.[metal]?.asOf ? formatDate(marketView[metal].asOf) : 'No verified observation'}</small>{marketView && <small className={`freshness-label ${marketView[metal].freshness.status}`}>{marketView[metal].freshness.label}</small>}</article>)}</div>{marketView && marketView.reportStatus !== 'CURRENT_REPORT' && <p className="hint market-historical" role="status">Historical report only — current buying signals and invoice benchmarks are withheld.</p>}{error && <p className="hint" role="status">Market data unavailable. Open Prices to retry.</p>}<a className="page-link" href="#prices" onClick={()=>setSection('prices')}>View prices and history</a></section>
      <section className="mini-panel" aria-label="Recorded portfolio"><div className="eyebrow">YOUR RECORDED PORTFOLIO</div><div className="history-stats"><div><span>Total invoice spend</span><strong>{formatINR(holdings.spend)}</strong></div><div><span>Gold weight</span><strong>{holdings.gold.toFixed(3)} g</strong></div><div><span>Silver weight</span><strong>{holdings.silver.toFixed(3)} g</strong></div><div><span>Records</span><strong>{userData.purchases?.length || 0}</strong></div></div><p className="hint">Recorded gross weights and invoice costs, not current market valuation.</p></section>
        <div className="overview-targets"><article className="mini-panel"><div className="eyebrow">BUYING PLAN</div><h3>Your monthly targets</h3><div className="target-row"><span>Gold</span><strong>{userData.targets.gold} g / month</strong></div><div className="target-row"><span>Silver</span><strong>{userData.targets.silver} g / month</strong></div><p className="hint">Targets can be adjusted in Settings.</p></article></div>
      </section>}
      {section === 'prices' && <section aria-label="Prices page">
      <section className="notice" role="status"><div className="notice-icon"><Gauge size={19}/></div><div><strong>{loading ? 'Loading verified market data' : error ? 'Market data not available' : report ? (report.source || 'Verified benchmark data') : 'Market data connection pending'}</strong><p>{error || (report ? `Latest published analysis for ${formatDate(marketView?.asOfDate)}. Rates are benchmark values excluding GST and making charges. Report generated: ${lastUpdated || 'unknown'}.` : 'BullionIQ only issues BUY or WAIT signals after receiving and validating market prices. No sample prices or fabricated recommendations are shown.')}</p></div></section>
      {marketView && marketView.reportStatus !== 'CURRENT_REPORT' && <p className="mini-panel market-historical" role="status">Historical report only. Today's report is unavailable; no current BUY signal or invoice comparison is shown.</p>}
      <section id="market-details" className="section-heading"><div><div className="eyebrow">LATEST SNAPSHOT</div><h2>Metal watchlist</h2></div><span className="asof">{report ? `As of ${formatDate(report.asOfDate)}` : 'No verified observation yet'}</span></section>
      {loading ? <div className="dashboard-state" role="status">Loading benchmark prices…</div> : error ? <div className="dashboard-state" role="alert"><p>Market data could not be loaded. No buying signal is available.</p><button className="refresh" onClick={loadData}>Retry market data</button></div> : <div className="metal-grid"><MetalCard name="Gold" purity="24K · 999" unit="INR / gram" data={marketView?.gold} source={report?.source} icon={Coins}/><MetalCard name="Silver" purity="999" unit="INR / gram" data={marketView?.silver} source={report?.source} icon={Activity}/></div>}
<article className="mini-panel"><div className="eyebrow">SIGNAL RULES</div><h3>Independent decisions</h3><p className="rule"><span className="dot gold"></span> Gold gets its own BUY / WAIT assessment.</p><p className="rule"><span className="dot silver"></span> Silver gets its own BUY / WAIT assessment.</p><p className="hint">Stale or missing data always suppresses a BUY signal. Benchmark prices exclude GST and jeweller charges.</p></article>
      <section id="history-details" className="analysis-panel"><div className="section-heading"><div><div className="eyebrow">PRICE INTELLIGENCE</div><h2>Historical analysis</h2></div><div className="periods">{['7D','30D','90D','1Y'].map(p=><button key={p} aria-pressed={period===p} className={period===p?'selected':''} onClick={()=>setPeriod(p)}>{p}</button>)}</div></div>
        <div className="history-stats"><div><span>Gold observations</span><strong>{goldCount}</strong></div><div><span>Silver observations</span><strong>{silverCount}</strong></div><div><span>Gold 30-day avg.</span><strong>{formatINR(report?.gold?.average30d)}</strong></div><div><span>Silver 30-day avg.</span><strong>{formatINR(report?.silver?.average30d)}</strong></div></div>
        {loading ? <div className="dashboard-state" role="status">Loading price history…</div> : error ? <div className="dashboard-state">Price history unavailable.</div> : <Suspense fallback={<p role="status">Loading charts…</p>}><div className="price-chart-grid">
          <PriceHistoryChart metal="gold" observations={observations} period={period} asOfDate={marketView?.asOfDate}/>
          <PriceHistoryChart metal="silver" observations={observations} period={period} asOfDate={marketView?.asOfDate}/>
        </div></Suspense>}
      </section>

      </section>}
      {(purchaseVisited || section === 'portfolio') && <div hidden={section !== 'portfolio'} aria-label="Portfolio page">
        <WorkspaceBoundary inline key={String(authUser?.id || 'anonymous')+':'+sharedSync} onClose={()=>{window.location.hash='home';setSection('home');}}><Suspense fallback={<div className="dashboard-state" role="status">Loading purchase tracker…</div>}>
          <PurchaseTracker userData={userData} onUserDataChange={updateUserData} syncError={syncError} isSignedIn={Boolean(authSession?.accessToken)} sharedSync={sharedSync} marketReport={marketView}/>
        </Suspense></WorkspaceBoundary>
      </div>}
      {section === 'alerts' && <section className="more-page" aria-label="Alerts page">
        {!authSession?.accessToken ? <article className="mini-panel"><h2>Price alerts</h2><p className="modal-copy">Sign in to configure your private gold and silver alerts and see notification history.</p><button className="primary-button" onClick={()=>setPanel('auth')}>Sign in / account</button></article> :
          !accountReady ? <article className="mini-panel" role="status">{syncError || 'Loading account storage…'}</article> :
          <WorkspaceBoundary inline key={authUser?.id} onClose={()=>{window.location.hash='home';setSection('home');}}><Suspense fallback={<div className="dashboard-state" role="status">Loading alerts…</div>}>
            <AlertPanel request={localAlertRequest} sharedSync={sharedSync} accountReady={accountReady}/>
          </Suspense></WorkspaceBoundary>}
      </section>}
      {section === 'settings' && <section className="more-page" aria-label="Settings page">
        <button className="more-action" onClick={()=>authUser ? signOut() : setPanel('auth')}><UserRound size={22}/><span><strong>{authUser ? 'Sign out' : 'Sign in / account'}</strong><small>Manage your private account</small></span></button>
        <button className="more-action" onClick={()=>setPanel(authSession?.accessToken ? 'backups' : 'auth')}><ShieldCheck size={22}/><span><strong>Backups</strong><small>Export or restore private records</small></span></button>
        {authSession?.accessToken && <WorkspaceBoundary inline key={authUser?.id} onClose={()=>setSection('home')}><Suspense fallback={<p role="status">Loading repository settings…</p>}><RepositorySyncPanel connected={sharedSync} required={repositoryRequired} connecting={repositoryConnecting} onConnect={connectSharedRepository} onDeviceOnly={useDeviceOnly}/></Suspense></WorkspaceBoundary>}
        <SettingsPanel key={String(authUser?.id || 'anonymous') + ':' + accountReady + ':' + sharedSync} userData={userData} syncError={syncError} onSave={updateUserData} sharedSync={sharedSync} onExportHistorical={authSession?.user?.id ? viewGuard=>downloadCacheRecovery(String(authSession.user.id),undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===authSession) : undefined} onExportLocal={repositoryRequired && authSession?.user?.id ? async(viewGuard)=>{const session=authSession;const id=String(session.user.id);const raw=await readAccountRaw(id,{guard:()=>viewGuard()&&activeSessionRef.current===session});if(raw!==undefined)return downloadRawAccount(raw,id,()=>viewGuard()&&activeSessionRef.current===session);return downloadCacheRecovery(id,undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===session);} : undefined} onExportRecovery={async(viewGuard)=>{if (activeSessionRef.current !== authSession) throw new Error('Account changed. Reopen settings.'); if(accountReady) return downloadAccount(await accountOperation(authSession,null),()=>viewGuard()&&activeSessionRef.current===authSession); else if(authSession?.user?.id){const raw=await readAccountRaw(String(authSession.user.id),{guard:()=>viewGuard()&&activeSessionRef.current===authSession}); if(raw!==undefined)return downloadRawAccount(raw,String(authSession.user.id),()=>viewGuard()&&activeSessionRef.current===authSession);return downloadCacheRecovery(authSession.user.id,undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===authSession);}else return downloadCacheRecovery(null,undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===authSession);}} onOpenRepair={!repositoryRequired && authSession?.user?.id && !accountReady ? ()=>{if(activeSessionRef.current!==authSession) throw new Error('Account changed.');return openAccountRepair(String(authSession.user.id));} : undefined} onApplyRepair={async(snapshot, corrected)=>{const session=authSession;const id=String(session?.user?.id ?? '');return enqueueAccountSync(id,()=>{if(!id || activeSessionRef.current!==session) throw new Error('Account changed.');const next=applyAccountRepair(id,snapshot,corrected);setUserData(next);setSyncError('Local cache repaired. Sign out and sign back in to resume synchronization.');return next;});}}/>
      </section>}
      <footer>BullionIQ <span>·</span> IBJA benchmark via India API <span>·</span> India / INR</footer>
    </main>
    {panel==='auth' && <AuthPanel initialNotice={authNotice} onClose={()=>{setPanel('');setAuthNotice('');}} onAuthenticated={loadAuthSession}/>}

    <WorkspaceBoundary key={panel} onClose={()=>setPanel('')}><Suspense fallback={<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="Loading workspace" tabIndex={-1}><p role="status">Loading workspace…</p><button onClick={()=>setPanel('')}>Cancel</button></section></div>}>
    {panel==='backups' && authSession?.accessToken && <BackupPanel key={authUser?.id} accountId={String(authUser?.id)} configured={accountReady} sharedSync={sharedSync} onClose={()=>setPanel('')} onPreview={()=>runBackupAction()} onRestore={runBackupAction} onExport={async(viewGuard)=>downloadAccount(await accountOperation(authSession,null),()=>viewGuard()&&activeSessionRef.current===authSession)} onImport={runImport}/>}
    </Suspense></WorkspaceBoundary>
  </div>;
}

function Brand() {
  return <div className="brand">
    <img className="brand-mark" src="/icons/bullion-192.png" width="36" height="36" alt="" />
    <span>Bullion<span className="brand-accent">IQ</span></span>
  </div>;
}
