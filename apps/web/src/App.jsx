import {rateExtremes} from './lower-rates.js';
import {defaultCity, storedCity, rememberCity} from './market-city.js';
import {displayedCityComparison} from '../../worker/src/city-history.js';
import {cities,groups,validRate} from '../../worker/src/cities.js';
import { openBackup } from './account-crypto.js';
import { repositoryModeRequired, requireRepositoryMode } from './repository-mode.js';
import { useCapturePolicy } from './capture-policy.js';
import { isAndroidWorkspace } from './native-export.js';
import { useEffect, useRef, useState, useMemo, useCallback, lazy, Suspense, Component } from 'react';
import { buildOAuthLoginUrl, exchangeAuthCode, logoutAuthSession, startOAuthCallbackAttempt, recordOAuthIntent, consumeOAuthIntent, requestEmailOtp, signInWithEmailOtp, validateAuthSession } from './auth-client.js';
import { readTheme, persistTheme, nextTheme, installDialogKeyboard, workspacePageFromHash, installTabSwipe } from './workspace-ui.js';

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
const HomePriceOutlook=lazy(()=>import('./HomePriceOutlook.jsx'));
const MarketInsights=lazy(()=>import("./MarketInsights.jsx"));
import { isIsoDate, marketReportView, sourceLabel, isNewerMarketReport } from './market-metadata.js';
import { applyPurchaseOperation, applyPurchaseChanges, createAccountSyncQueue, DEFAULT_USER_DATA, loadAnonymousUserData, assertAnonymousWritable, saveAnonymousUserData } from './cloud-data.js';
import { initializeAccount, transactAccount, changeLedger, restoreLedger, changeAlerts, alertView, collectLocalAlerts, indiaToday, downloadAccount, readAccountRaw, downloadRawAccount, combineImportedAccount } from './account-json.js';
import { Activity, Bell, BellOff, Coins, LayoutDashboard, RefreshCw, Settings, ShieldCheck, TrendingUp, X, UserRound, Chrome, Building2, Wallet } from 'lucide-react';

const currencyFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const formatINR = value => value == null ? '—' : currencyFormatter.format(value);
const dateFormatter = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const formatDate = value => isIsoDate(value) ? dateFormatter.format(new Date(`${value}T00:00:00+05:30`)) : 'No verified observation';

function DailyMovement({comparison}) {
  if (!comparison) return <span className="daily-movement unavailable" aria-label="Previous verified rate pending" title="Waiting for a verified previous-day rate">Pending</span>;
  const {difference,date,previousDate,current}=comparison;
  const period=current?'from yesterday':formatDate(date)+' vs '+formatDate(previousDate);
  const value = formatINR(Math.abs(difference));
  if (difference === 0) return <span className="daily-movement" aria-label={`No change ${period}`} title={period}><span className="rate-up" aria-hidden="true">▲</span><span className="rate-down" aria-hidden="true">▼</span>{' '}{value}</span>;
  return <span className={'daily-movement '+(difference>0?'rate-up':'rate-down')} aria-label={`${difference>0?'Increase':'Decrease'} of ${value} ${period}`} title={period}>{difference>0?'▲':'▼'} {value}</span>;
}

function MetalCard({ name, purity, unit, data, source, icon: Icon }) {
  const isBuy = data?.signal === 'BUY';
  const freshness = data?.freshness || { status: 'unknown', label: 'Freshness unavailable' };
  return <article className="metal-card">
    <div className="metal-top"><div className="metal-icon"><Icon size={21} /></div><span className="purity">{purity}</span></div>
    <p className="eyebrow">{name} · {unit}</p>
    <div className="price">{data?.priceInrPerGram ? formatINR(data.priceInrPerGram) : 'Awaiting verified feed'}</div>
    <div className="price-note">{data?.priceInrPerGram ? `per gram · observation ${formatDate(data.asOf)}` : data?.status ?? 'No market price has been loaded yet'}</div>
    <div className="benchmark-provenance"><span>Source: {sourceLabel(data, source)}</span>{freshness.status !== 'fresh' && <span className={`freshness-label ${freshness.status}`}>{freshness.label}</span>}</div>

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
import { downloadCacheRecovery } from './cache-recovery-export.js';
import { openAccountRepair, applyAccountRepair } from './cache-repair.js';
const SettingsPanel = lazy(() => import('./SettingsPanel.jsx'));
const workspacePages = [
  ['home', 'Home', LayoutDashboard, 'Your bullion dashboard'],
  ['prices', 'Prices', TrendingUp, 'Benchmarks and price history'],
  ['portfolio', 'Portfolio', Wallet, 'Your purchase ledger'],
  ['alerts', 'Alerts', Bell, 'Alerts'],
  ['settings', 'Settings', Settings, 'Account, backups and preferences'],
];
const returnHome = () => { window.location.hash = 'home'; };
const sectionFromHash = () => workspacePageFromHash(window.location.hash);
const enqueueAccountSync = createAccountSyncQueue({ locks: globalThis.navigator?.locks, requireCrossTab: true });
export default function App() {
  const [theme, setTheme] = useState(() => readTheme(window));
  const [section, setSection] = useState(sectionFromHash);
  const alertOrigin = useRef('home');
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
  useEffect(() => installTabSwipe(document.querySelector('.shell'), () => window.location.hash, page => { window.location.hash = page; }), []);
  useEffect(() => { document.documentElement.dataset.theme = theme; persistTheme(window, theme); }, [theme]);
  const [period, setPeriod] = useState('1M');
  const [report, setReport] = useState(null);
  const [place,setPlace] = useState(() => storedCity() || defaultCity);
  const cityChosen = useRef(Boolean(storedCity()));
  const acceptMarketCity = useCallback(id => {
    if (!cityChosen.current && rememberCity(id)) {
      cityChosen.current = true;
      setPlace(id);
    }
  }, []);
  useEffect(() => {
    const bridge = globalThis.BullionIQFiles;
    const build = Number(navigator.userAgent.match(/\bBullionBuild\/(\d+)\b/)?.[1]);
    if (cityChosen.current || !bridge?.postMessage || !(build >= 8)) return;
    // Start after the native splash; only the native app can request GPS.
    const timer = setTimeout(() => {
      if (!cityChosen.current) bridge.postMessage('initial-city');
    }, 5500);
    return () => clearTimeout(timer);
  }, []);
  function chooseCity(id) {
    if (rememberCity(id)) { cityChosen.current = true; setPlace(id); }
  }
  const [metal,setMetal] = useState('gold');
  const metalSwipe = useRef(null);
  const [metalDrag,setMetalDrag] = useState(null);
  function cancelMetalSwipe() {
    metalSwipe.current=null;setMetalDrag(null);
  }
  function startMetalSwipe(event) {
    if(event.pointerType!=='touch')return;
    if(!event.isPrimary||(window.visualViewport?.scale??1)>1.01){cancelMetalSwipe();return;}
    metalSwipe.current={id:event.pointerId,x:event.clientX,y:event.clientY,axis:null,width:event.currentTarget.clientWidth};
  }
  function moveMetalSwipe(event) {
    const start=metalSwipe.current;
    if(!start||start.id!==event.pointerId)return;
    if((window.visualViewport?.scale??1)>1.01){cancelMetalSwipe();return;}
    const dx=event.clientX-start.x,dy=event.clientY-start.y;
    if(!start.axis && Math.max(Math.abs(dx),Math.abs(dy))>=8)start.axis=Math.abs(dx)>Math.abs(dy)*1.4?'x':'y';
    if(start.axis!=='x')return;
    const limit=start.width;
    setMetalDrag(metal==='gold'?Math.max(-limit,Math.min(0,dx)):Math.min(limit,Math.max(0,dx)));
  }
  function finishMetalSwipe(event) {
    const start=metalSwipe.current;
    if(!start||start.id!==event.pointerId)return;
    cancelMetalSwipe();
    const dx=event.clientX-start.x,dy=event.clientY-start.y;
    if(start.axis!=='y' && Math.abs(dx)>=48 && Math.abs(dx)>Math.abs(dy)*1.4)setMetal(dx<0?'silver':'gold');
  }
  const gold = metal === 'gold';
  const [marketDay, setMarketDay] = useState(() => indiaToday());
  useEffect(() => {
    const update = () => setMarketDay(indiaToday());
    const timer = setInterval(update, 30000);
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => { clearInterval(timer); window.removeEventListener('focus', update); document.removeEventListener('visibilitychange', update); };
  }, []);
  const marketView = useMemo(() => marketReportView(report, marketDay), [report, marketDay]);
  const [observations, setObservations] = useState(null);
  const [historyFailed, setHistoryFailed] = useState(false);
  const showHistory = section === 'prices' || section === 'home';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [panel, setPanel] = useState('');
  const {supported:captureEnabled,privateReady} = useCapturePolicy(section,panel,acceptMarketCity);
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
  const [lastSync,setLastSync]=useState(null);
  const [syncAttempt,retrySync]=useState(0);
  const [sharedSync,setSharedSync]=useState(false);
  const [repositoryRequired,setRepositoryRequired]=useState(false);
  const [repositoryConnecting,setRepositoryConnecting]=useState(false);
  const connectingRef=useRef(false);
  const resetRepository=()=>{
    repositoryRef.current?.close();repositoryRef.current=null;setLastSync(null);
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
        repositoryRef.current?.close();repositoryRef.current=null;setLastSync(null);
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
          for(const key of ['profile','targets'])if(Object.hasOwn(patch,key)&&JSON.stringify(baseline[key])!==JSON.stringify(current[key]))throw new Error('Settings changed. Reopen settings and retry.');
          const next={...current,...patch};
          if(patch.purchaseOperation) {next.purchases=applyPurchaseOperation(current.purchases,patch.purchaseOperation);delete next.purchaseOperation;}
          else if(patch.purchases) next.purchases=applyPurchaseChanges(baseline.purchases,patch.purchases,current.purchases);
          saveAnonymousUserData(next);
          local=loadAnonymousUserData();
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
  // Refresh the canonical ledger when Settings opens; do not replace unsaved form drafts.
  useEffect(()=>{
    if(section!=='settings')return;
    if(!authSession){
      try{setUserData(loadAnonymousUserData());}catch(error){setSyncError(error.message);}
      return;
    }
    if(!accountReady || repositoryConnecting)return;
    let active=true;
    accountOperation(authSession,null).then(document=>{if(active&&activeSessionRef.current===authSession)setUserData(document.ledger);})
      .catch(error=>{if(active&&activeSessionRef.current===authSession)setSyncError(error.message);});
    return ()=>{active=false;};
  },[section,authSession,accountReady,sharedSync,repositoryConnecting]);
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
      if(current && activeSessionRef.current===authSession) {
        if(sharedSync)setLastSync(new Date());
        setUserData(old=>old.revision===result.ledger.revision?old:result.ledger);
      }
    },setRefreshError,sharedSync);
    return ()=>{current=false;stop();};
  },[authSession,accountReady,report,sharedSync,repositoryConnecting,syncAttempt]);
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
  const reportRequest = useRef(null);
  const latestReport = useRef(null);
  async function loadData() {
    reportRequest.current?.abort();
    const request = new AbortController();
    reportRequest.current = request;
    setLoading(true);
    setError('');
    setHistoryFailed(false);
    try {
      const response = await fetch('./data/report.json', { cache: 'no-store', signal: request.signal });
      if (!response.ok) throw new Error();
      const next = await response.json();
      if (request.signal.aborted) return;
      const snapshot = response.headers.get('X-BullionIQ-Offline')==='true'
        ? {...next,offline:true,gold:{...next.gold,status:'STALE_DATA'},silver:{...next.silver,status:'STALE_DATA'}}
        : next;
      if (snapshot.offline || isNewerMarketReport(latestReport.current,snapshot)) {
        latestReport.current=snapshot;
        setReport(snapshot);
        setObservations(null);
      }
    } catch {
      if (request.signal.aborted) return;
      setError('Daily market data is unavailable. Please retry.');
      if (!latestReport.current) setReport(null);
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    loadData();
    return () => reportRequest.current?.abort();
  }, []);
  // The scheduled collector publishes data to main, independently of app releases.
  useEffect(() => {
    if (loading || !import.meta.env.PROD ||
        location.hostname !== 'zealous-glacier-0da209200.4.azurestaticapps.net') return;
    let active=true, pending=false;
    const controller=new AbortController();
    async function refreshMarket() {
      if (!active || pending || document.hidden || !navigator.onLine) return;
      pending=true;
      try {
        const {dailySnapshot}=await import('./public-market.js');
        const result=await dailySnapshot(marketDay,controller.signal,fetch,true);
        if (active && result && marketDay===indiaToday() && isNewerMarketReport(latestReport.current,result.report)) {
          latestReport.current=result.report;
          setReport(result.report);
          setObservations(result.rows);
          setHistoryFailed(false);
          setError('');
        }
      } catch { /* Keep the dated snapshot and withhold stale signals. */ }
      finally { pending=false; }
    }
    refreshMarket();
    const timer=setInterval(refreshMarket, 10*60*1000);
    window.addEventListener('online',refreshMarket);
    document.addEventListener('visibilitychange',refreshMarket);
    return ()=>{active=false;controller.abort();clearInterval(timer);
      window.removeEventListener('online',refreshMarket);
      document.removeEventListener('visibilitychange',refreshMarket);};
  }, [loading,marketDay]);
  useEffect(() => {
    if (!showHistory || loading || !report || observations || historyFailed) return;
    const request = new AbortController();
    async function loadHistory() {
      try {
        const response = await fetch('./data/observations.json', { cache: 'no-store', signal: request.signal });
        if (!response.ok) throw new Error();
        const rows = await response.json();
        if (!Array.isArray(rows)) throw new Error();
        if (!request.signal.aborted) setObservations(current=>current ?? rows);
      } catch {
        if (!request.signal.aborted) setHistoryFailed(true);
      }
    }
    loadHistory();
    return () => request.abort();
  }, [showHistory, report, loading, observations, historyFailed]);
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

  const { goldCount, silverCount } = useMemo(() => {
    let goldCount = 0, silverCount = 0;
    for (const item of observations || []) { if (item.metal === 'gold') goldCount++; else if (item.metal === 'silver') silverCount++; }
    return { goldCount, silverCount };
  }, [observations]);
  const [, title, , description] = workspacePages.find(([id]) => id === section);
  const {lower,higher} = useMemo(()=>rateExtremes(report,marketDay,metal),[report,marketDay,metal]);
  const city = report?.cities?.[place];
  const validCity = validRate(city,report?.asOfDate) && isIsoDate(city.date) && city.date <= marketDay;
  const quoteDate = gold ? city?.date : city?.silverDate ?? city?.date;
  const current = validCity && quoteDate === marketDay && !report.offline;
  const metalSelector = <div className="periods metal-selector" role="group" aria-label="Select metal">
      {['Gold','Silver'].map(name=><button key={name} aria-pressed={metal===name.toLowerCase()}
        className={metal===name.toLowerCase()?'selected':''} onClick={()=>{cancelMetalSwipe();setMetal(name.toLowerCase());}}>{name}</button>)}
    </div>;
  const rates = <section className={'mini-panel city-rates '+(section==='home'?'overview-summary':'')} aria-label="City rates">
    <h2>{current ? city.indicative ? 'Indicative rates for ' : 'Current rates in ' : 'Rates in '}{cities[place]}</h2>
    <select aria-label="Choose city" value={place} onChange={e=>chooseCity(e.target.value)}>
      {Object.entries(groups).map(([state,ids])=><optgroup key={state} label={state}>
        {ids.map(id=><option key={id} value={id}>{cities[id].split(',')[0]}{lower.has(id) ? ' (less)' : higher.has(id) ? ' (more)' : ''}</option>)}
      </optgroup>)}
    </select>
    {metalSelector}
    {(lower.size>0 || higher.size>0) && <p className="hint">{lower.size>0 && '(less) = lowest'}{lower.size>0 && higher.size>0 && '; '}{higher.size>0 && '(more) = highest'} {gold ? "24K gold" : "silver"} price per gram among listed cities in that state today.</p>}
    <div className="city-rate-viewport" onPointerDown={startMetalSwipe} onPointerMove={moveMetalSwipe} onPointerUp={finishMetalSwipe} onPointerCancel={cancelMetalSwipe} onLostPointerCapture={cancelMetalSwipe}>
      <div className={'city-rate-track'+(metalDrag!==null?' dragging':'')} style={{transform:`translateX(calc(${gold?0:-100}% + ${metalDrag??0}px))`}}>
        {['gold','silver'].map(kind=>{
          const active=kind===metal,isGold=kind==='gold',date=isGold?city?.date:city?.silverDate??city?.date;
          const fresh=validCity&&date===marketDay&&!report.offline;
          const label=validCity?`${fresh?'':report.offline?'Offline · ':'Historical rates · '}${formatDate(date)} · ${city.indicative?'JustGoldRates · Indicative regional rates':'Goodreturns'}`:`${kind} rates`;
          return <div key={kind} className={'city-rate-card'+(active?' city-rate-data':'')} data-metal={kind} aria-hidden={!active} aria-live={active?'polite':undefined} role={active?'region':undefined} aria-label={active?label:undefined} title={validCity?label:undefined}>
            {!loading && validCity && !fresh && <p className="market-historical" role="status">Latest verified rates · {formatDate(date)}. Today’s update pending; changes are for {formatDate(date)} vs {formatDate(new Date(Date.parse(date)-86400000).toISOString().slice(0,10))}.</p>}
            {loading?'Loading rates…':validCity?(isGold?[['24K / g','gold24',1],['22K / g','gold22',1],['18K / g','gold18',1]]:[['Silver / g','silver',1],['Silver / kg','silver',1000]]).filter(([,field])=>city[field]!=null).map(([unit,field,multiplier])=>
              <div className="target-row" key={unit}><span>{unit}</span><div className="rate-value"><strong>{formatINR(city[field]*multiplier)}</strong><DailyMovement comparison={displayedCityComparison(report,marketDay,place,field,multiplier)}/></div></div>):<p>Rates unavailable for {cities[place]}.</p>}
          </div>;
        })}
      </div>
    </div>
  </section>;
  return <div className={`shell ${isAndroidWorkspace() ? 'android-workspace' : ''}`}>
    <a className="skip-link" href="#workspace-content" onClick={event=>{event.preventDefault();document.getElementById('workspace-content')?.focus();}}>Skip to dashboard</a>
    <aside className="sidebar">
      <Brand />
      <div className="nav-label">WORKSPACE</div>
      <nav className="workspace-nav" aria-label="Workspace navigation" style={{touchAction:'pan-y pinch-zoom'}}>{workspacePages.filter(([id])=>id!=='alerts').map(([id, label, Icon]) =>
        <a key={id} href={`#${id}`} aria-label={label} aria-current={section === id ? 'page' : undefined} className={`nav-item ${section === id ? 'active' : ''}`}><Icon size={21} aria-hidden="true"/><span>{label}</span></a>
      )}</nav>
      <div className="sidebar-bottom"><div className="secure"><ShieldCheck size={16}/><span>Private workspace<br/><small>Your buying data stays yours</small></span></div></div>
    </aside>
    <main className="main" id="workspace-content" tabIndex={-1} style={{touchAction:'pan-y pinch-zoom'}}>
      <header className="header" style={{touchAction:'pan-y pinch-zoom'}}>
        <div className="market-heading"><Brand /><span className="eyebrow">INDIA / INR</span></div>
        <div className="header-actions">
          {section === 'alerts' ? <button className="icon-button alerts-close" aria-label="Close alerts" onClick={()=>window.location.replace('#'+alertOrigin.current)}><BellOff size={21} aria-hidden="true"/></button> : <button className="icon-button alerts-toggle" aria-label="Alerts" onClick={()=>{alertOrigin.current=section;window.location.hash='alerts';}}><Bell size={21} aria-hidden="true"/></button>}
          <button className="icon-button theme-toggle" aria-label={`Switch to ${nextTheme(theme)} theme`} onClick={()=>setTheme(nextTheme(theme))}>
            <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
          </button>
          {(section === 'home' || section === 'prices') &&
            <button className="refresh" aria-label={loading ? 'Loading prices' : 'Refresh prices'} onClick={loadData} disabled={loading}>
              <RefreshCw size={18} aria-hidden="true"/><span>{loading ? 'Loading…' : 'Refresh'}</span>
            </button>}
        </div>
        <div className="page-title"><h1 aria-live="polite">{title}</h1>{section==='home' && privateReady && (!authSession || accountReady) && userData.profile.name && <p className="subheading" style={{overflowWrap:'anywhere'}}><strong>Hi {userData.profile.name},</strong></p>}<p className="subheading">{description}</p></div>
      </header>
      {captureEnabled && !privateReady && (panel || !['home','prices'].includes(section)) && <p role="status">Opening workspace…</p>}
      {report?.offline && <p className="notice" role="status">Offline snapshot · {formatDate(report.asOfDate)}. Live signals and valuations paused.</p>}
      {privateReady && expired && !authSession && <p role="status" className="notice">Signed out after 10 minutes of inactivity. Sign in again in Settings.</p>}
      {privateReady && authSession && refreshError && <p role="status" className="notice">{refreshError}<button className="text-button" onClick={()=>retrySync(n=>n+1)}>Retry sync</button></p>}
      {section === 'home' && <section aria-label="Home page">
        {rates}
        <section className="analysis-panel" aria-label="Home price chart and buying opportunities">
          <div className="section-heading"><h2>{gold?'Gold':'Silver'} price trends</h2></div>
          <p className="hint" style={{marginTop:0,fontSize:12}}>India benchmark · INR per gram</p>
          {error ? <div className="dashboard-state">Price history unavailable.<button className="refresh" onClick={loadData}>Retry</button></div>
            : historyFailed ? <div className="dashboard-state" role="alert">History unavailable.<button className="refresh" onClick={()=>setHistoryFailed(false)}>Retry history</button></div>
            : loading || !observations ? <div className="dashboard-state" role="status">Loading price history…</div>
            : <Suspense fallback={<p role="status">Loading chart…</p>}><HomePriceOutlook metal={metal} observations={observations} market={marketView} today={marketDay}/></Suspense>}
        </section>

        {!captureEnabled && <article className="mini-panel overview-targets"><div className="eyebrow">MONTHLY TARGETS</div><div className="target-row"><span>Gold</span><strong>{userData.targets.gold} g / month</strong></div><div className="target-row"><span>Silver</span><strong>{userData.targets.silver} g / month</strong></div></article>}
      </section>}
      {section === 'prices' && <section aria-label="Prices page" data-report-date={marketView?.asOfDate}>
      {metalSelector}
      {marketView && marketView.reportStatus !== 'CURRENT_REPORT' && <p className="mini-panel market-historical" role="status">Historical report only. Today's report is unavailable; no current BUY signal or invoice comparison is shown.</p>}
      <section id="market-details" className="section-heading"><div><h2>{gold ? "Gold" : "Silver"} benchmark</h2></div><span className="asof">{report ? `As of ${formatDate(report.asOfDate)}` : 'No verified observation yet'}</span></section>

      {loading ? <div className="dashboard-state" role="status">Loading benchmark prices…</div> : error ? <div className="dashboard-state" role="alert"><p>Market data could not be loaded. No buying signal is available.</p><button className="refresh" onClick={loadData}>Retry market data</button></div> : <div className="metal-grid single-rate">{gold ? <MetalCard name="Gold" purity="24K · 999" unit="INR / gram" data={marketView?.gold} source={report?.source} icon={Coins}/> : <MetalCard name="Silver" purity="999" unit="INR / gram" data={marketView?.silver} source={report?.source} icon={Activity}/>}</div>}

<article className="mini-panel"><div className="eyebrow">SIGNAL RULES</div><h3>Independent decisions</h3><p className="rule"><span className="dot gold"></span> Gold gets its own BUY / WAIT assessment.</p><p className="rule"><span className="dot silver"></span> Silver gets its own BUY / WAIT assessment.</p><p className="hint">Stale or missing data always suppresses a BUY signal. Benchmark prices exclude GST and jeweller charges.</p></article>
      <section id="history-details" className="analysis-panel"><div className="section-heading"><div><div className="eyebrow">PRICE INTELLIGENCE</div><h2>Historical analysis</h2></div></div>
        <div className="history-stats"><div><span>Observations</span><strong>{observations ? (gold ? goldCount : silverCount) : "—"}</strong></div><div><span>30-day average</span><strong>{formatINR(report?.[metal]?.average30d)}</strong></div></div>
        {error ? <div className="dashboard-state">Price history unavailable.</div>
          : historyFailed ? <div className="dashboard-state" role="alert">History unavailable.<button className="refresh" onClick={()=>setHistoryFailed(false)}>Retry history</button></div>
          : !observations ? <div className="dashboard-state" role="status">Loading price history…</div>
          : <Suspense fallback={<p role="status">Loading charts…</p>}><div className="price-chart-grid single-rate">

          <PriceHistoryChart key={`${metal}-${period}-${marketView?.asOfDate}`} metal={metal} observations={observations} period={period} asOfDate={marketView?.asOfDate}/>


        </div><div className="periods" role="group" aria-label="History range" style={{marginTop:8,gap:0}}>{['1D','7D','1M','3M','6M','9M','1Y','All'].map(p=><button key={p} aria-pressed={period===p} className={period===p?'selected':''} onClick={()=>setPeriod(p)} style={{flex:1,paddingInline:0}}>{p}</button>)}</div><MarketInsights metal={metal} observations={observations} period={period} market={marketView}/></Suspense>}

      </section>

      </section>}
      {(purchaseVisited || section === 'portfolio') && <div hidden={section !== 'portfolio' || !privateReady} aria-label="Portfolio page">
        {captureEnabled && privateReady && <article className="mini-panel overview-targets"><div className="eyebrow">MONTHLY TARGETS</div><div className="target-row"><span>Gold</span><strong>{userData.targets.gold} g / month</strong></div><div className="target-row"><span>Silver</span><strong>{userData.targets.silver} g / month</strong></div></article>}
        <WorkspaceBoundary inline key={String(authUser?.id || 'anonymous')+':'+sharedSync} onClose={returnHome}><Suspense fallback={<div className="dashboard-state" role="status">Loading purchase tracker…</div>}>
          <PurchaseTracker userData={userData} onUserDataChange={updateUserData} syncError={syncError} isSignedIn={Boolean(authSession?.accessToken)} sharedSync={sharedSync} marketReport={marketView}/>
        </Suspense></WorkspaceBoundary>
      </div>}
      {privateReady && section === 'alerts' && <section className="more-page" aria-label="Alerts page">
        {!authSession?.accessToken ? <article className="mini-panel"><h2>Price alerts</h2><p className="modal-copy">Sign in to configure your private gold and silver alerts and see notification history.</p><button className="primary-button" onClick={()=>setPanel('auth')}>Sign in / account</button></article> :
          !accountReady ? <article className="mini-panel" role="status">{syncError || 'Loading account storage…'}</article> :
          <WorkspaceBoundary inline key={authUser?.id} onClose={returnHome}><Suspense fallback={<div className="dashboard-state" role="status">Loading alerts…</div>}>
            <AlertPanel request={localAlertRequest} sharedSync={sharedSync} accountReady={accountReady}/>
          </Suspense></WorkspaceBoundary>}
      </section>}
      {privateReady && section === 'settings' && <section className="more-page" aria-label="Settings page">
        <button className="more-action" onClick={()=>authUser ? signOut() : setPanel('auth')}><UserRound size={22}/><span><strong>{authUser ? 'Sign out' : 'Sign in / account'}</strong><small>Manage your private account</small></span></button>
        <button className="more-action" onClick={()=>setPanel(authSession?.accessToken ? 'backups' : 'auth')}><ShieldCheck size={22}/><span><strong>Backups</strong><small>Export or restore private records</small></span></button>
        {authSession?.accessToken && <WorkspaceBoundary inline key={authUser?.id} onClose={returnHome}><Suspense fallback={<p role="status">Loading repository settings…</p>}><RepositorySyncPanel lastSync={lastSync} onRefresh={()=>retrySync(n=>n+1)} connected={sharedSync} required={repositoryRequired} connecting={repositoryConnecting} onConnect={connectSharedRepository} onDeviceOnly={useDeviceOnly}/></Suspense></WorkspaceBoundary>}
        <WorkspaceBoundary inline onClose={returnHome}>
          <Suspense fallback={<p role="status">Loading preferences…</p>}>
            <SettingsPanel key={String(authUser?.id || 'anonymous') + ':' + accountReady + ':' + sharedSync} userData={userData} syncError={syncError} onSave={updateUserData} sharedSync={sharedSync} onExportHistorical={authSession?.user?.id ? viewGuard=>downloadCacheRecovery(String(authSession.user.id),undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===authSession) : undefined} onExportLocal={repositoryRequired && authSession?.user?.id ? async(viewGuard)=>{const session=authSession;const id=String(session.user.id);const raw=await readAccountRaw(id,{guard:()=>viewGuard()&&activeSessionRef.current===session});if(raw!==undefined)return downloadRawAccount(raw,id,()=>viewGuard()&&activeSessionRef.current===session);return downloadCacheRecovery(id,undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===session);} : undefined} onExportRecovery={async(viewGuard)=>{if (activeSessionRef.current !== authSession) throw new Error('Account changed. Reopen settings.'); if(accountReady) return downloadAccount(await accountOperation(authSession,null),()=>viewGuard()&&activeSessionRef.current===authSession); else if(authSession?.user?.id){const raw=await readAccountRaw(String(authSession.user.id),{guard:()=>viewGuard()&&activeSessionRef.current===authSession}); if(raw!==undefined)return downloadRawAccount(raw,String(authSession.user.id),()=>viewGuard()&&activeSessionRef.current===authSession);return downloadCacheRecovery(authSession.user.id,undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===authSession);}else return downloadCacheRecovery(null,undefined,undefined,undefined,()=>viewGuard()&&activeSessionRef.current===authSession);}} onOpenRepair={!repositoryRequired && authSession?.user?.id && !accountReady ? ()=>{if(activeSessionRef.current!==authSession) throw new Error('Account changed.');return openAccountRepair(String(authSession.user.id));} : undefined} onApplyRepair={async(snapshot, corrected)=>{const session=authSession;const id=String(session?.user?.id ?? '');return enqueueAccountSync(id,()=>{if(!id || activeSessionRef.current!==session) throw new Error('Account changed.');const next=applyAccountRepair(id,snapshot,corrected);setUserData(next);setSyncError('Local cache repaired. Sign out and sign back in to resume synchronization.');return next;});}}/>
          </Suspense>
        </WorkspaceBoundary>
      </section>}
    </main>
    {privateReady && panel==='auth' && <AuthPanel initialNotice={authNotice} onClose={()=>{setPanel('');setAuthNotice('');}} onAuthenticated={loadAuthSession}/>}

    <WorkspaceBoundary key={panel} onClose={()=>setPanel('')}><Suspense fallback={<div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label="Loading workspace" tabIndex={-1}><p role="status">Loading workspace…</p><button onClick={()=>setPanel('')}>Cancel</button></section></div>}>
    {privateReady && panel==='backups' && authSession?.accessToken && <BackupPanel key={authUser?.id} accountId={String(authUser?.id)} configured={accountReady} sharedSync={sharedSync} onClose={()=>setPanel('')} onPreview={()=>runBackupAction()} onRestore={runBackupAction} onExport={async(viewGuard)=>downloadAccount(await accountOperation(authSession,null),()=>viewGuard()&&activeSessionRef.current===authSession)} onImport={runImport}/>}
    </Suspense></WorkspaceBoundary>
  </div>;
}

function Brand() {
  return <div className="brand">
    <img className="brand-mark" src="/icons/bullion-192.png" width="36" height="36" alt="" />
    <span>Bullion<span className="brand-accent">IQ</span></span>
  </div>;
}
