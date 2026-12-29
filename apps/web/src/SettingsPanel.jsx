import { AndroidUpdate } from "./AndroidUpdate.jsx";
import { useState, useRef, useEffect } from 'react';
import { CalendarDays, ShieldCheck, UserRound } from 'lucide-react';
import { validateSettings } from './settings-validation.js';

export default function SettingsPanel({ userData, onSave, syncError, onExportRecovery, onExportLocal, onExportHistorical, onOpenRepair, onApplyRepair, sharedSync }) {
  const [repair, setRepair] = useState(null);
  const [corrected, setCorrected] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  // Show the stored JSON until the user starts a draft; keep the draft's revision for conflict checks.
  const [draft,setDraft]=useState(null);
  const profile=draft?.profile??userData.profile, targets=draft?.targets??userData.targets;
  const edit=patch=>setDraft(previous=>({... (previous??{profile:userData.profile,targets:userData.targets,baseline:userData}),...patch}));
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
      await onSave(validateSettings(profile, targets),draft?.baseline??userData);
      setDraft(null);setMessage('Preferences saved to JSON.');
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <section className="modal workspace-inline" aria-labelledby="settings-title">
    <h2 id="settings-title">Profile and monthly targets</h2>
    <form onSubmit={submit}>
      <div className="settings-fields">
        <label><span><UserRound size={14}/> Full name</span><input maxLength={100} value={profile.name} disabled={busy} onChange={e=>edit({profile:{...profile,name:e.target.value}})} placeholder="Your name"/></label>
        <label><span><CalendarDays size={14}/> Date of birth (optional)</span><input type="date" value={profile.dob || ''} disabled={busy} onChange={e=>edit({profile:{...profile,dob:e.target.value}})}/></label>
        <label><span>Gold target (grams / month)</span><input type="number" min="0" max="100000" step="0.1" required value={targets.gold} disabled={busy} onChange={e=>edit({targets:{...targets,gold:e.target.value}})}/></label>
        <label><span>Silver target (grams / month)</span><input type="number" min="0" max="100000" step="0.1" required value={targets.silver} disabled={busy} onChange={e=>edit({targets:{...targets,silver:e.target.value}})}/></label>
      </div>
      <p className="integration-note" role="status">{[message, syncError].filter(Boolean).join(' ') || (sharedSync ? 'Preferences and purchases are saved in your encrypted shared account JSON.' : 'Preferences and purchases are stored in JSON on this device. Sign in for account-specific storage.')}</p>
      <button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save preferences'}</button>
    </form>
    <details className="recovery-tools"><summary>Device recovery and repair</summary>
    <div className="integration-note"><p>Cache recovery: export a private copy of this account's local records, including unreadable records. This does not change or upload your data. Keep the file private.</p><button type="button" className="text-button" disabled={busy||Boolean(recoveryKey)} onClick={()=>exportRecovery(onExportRecovery)}>Export private recovery file</button></div>
    {recoveryKey && <label>Recovery key<input readOnly value={recoveryKey} onFocus={e=>e.target.select()}/><button type="button" className="text-button" onClick={()=>setRecoveryKey('')}>Hide key</button></label>}
    {onExportHistorical && <button type="button" className="text-button" disabled={busy||Boolean(recoveryKey)} onClick={()=>exportRecovery(onExportHistorical)}>Export historical recovery archive</button>}
    {onExportLocal && <button type="button" className="text-button" disabled={busy||Boolean(recoveryKey)} onClick={()=>exportRecovery(onExportLocal)}>Export previous device-local data</button>}
    {onOpenRepair && <div className="integration-note"><button type="button" className="text-button" disabled={busy} onClick={()=>{try { const snapshot=onOpenRepair(); setRepair(snapshot); setCorrected(snapshot.raw); setConfirmed(false); setMessage('Edit the damaged JSON only after exporting a private backup.'); } catch (error) { setMessage(error.message); }}}>Open damaged account cache for repair</button>{repair && <><label>Corrected ledger JSON<textarea rows={6} value={corrected} disabled={busy} onChange={e=>{setCorrected(e.target.value);setConfirmed(false);}}/></label><label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed this corrected ledger and exported a private backup.</label><p>Repair writes only to this browser; the original is retained. Sign in again to resume normal synchronization.</p><button type="button" className="text-button" disabled={busy} onClick={()=>{setRepair(null);setCorrected('');setConfirmed(false);}}>Cancel repair</button><button type="button" className="primary-button" disabled={!confirmed || busy} onClick={async()=>{setBusy(true);try { await onApplyRepair(repair,corrected); setDraft(null); setRepair(null);setCorrected('');setConfirmed(false);setMessage('Local repair saved. Sign out and back in to resume synchronization.'); } catch(error){setMessage(error.message);} finally {setBusy(false);}}}>Save local repair</button></>}</div>}
    </details>
    <AndroidUpdate />
    <p className="privacy-note"><ShieldCheck size={14}/> Email address is managed by your verified sign-in provider.</p>
  </section>;
}
