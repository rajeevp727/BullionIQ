import { useState, useRef, useEffect } from 'react';
import { verifyRecoveryBackup } from './recovery-verification.js';
import { MAX_CIPHERTEXT } from './account-crypto.js';

export default function BackupPanel({ onClose, onPreview, onRestore, configured, onExport, onImport, sharedSync, accountId }) {
  const [preview,setPreview]=useState(null);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [exportKey,setExportKey]=useState('');
  const [importKey,setImportKey]=useState('');
  const [error,setError]=useState('');
  const lock=useRef(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  async function load() {
    if(lock.current) return;
    lock.current=true;setBusy(true);setError('');setNotice('');setPreview(null);setConfirmed(false);
    try {setPreview(await onPreview());}
    catch(e){setError(e.message);}
    finally{lock.current=false;setBusy(false);}
  }
  async function restore() {
    if(lock.current || !preview?.backup || !confirmed) return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    const selected=preview;
    setPreview(null);setConfirmed(false);
    try {await onRestore(selected);setNotice('Backup restored. Previous ledger retained as the new backup.');}
    catch(e){setError(e.message);}
    finally{lock.current=false;setBusy(false);}
  }
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="backup-title" tabIndex={-1}>
    <button type="button" className="text-button" disabled={busy} onClick={onClose}>Close</button>
    <div className="eyebrow">PRIVATE ACCOUNT</div><h2 id="backup-title">Backup and restoration</h2>
    <p className="modal-copy">{sharedSync ? "Preview the previous shared account ledger." : "Preview the previous saved device ledger."} Restoration keeps the previous current version as a rollback backup. Download encrypted JSON for recovery if this browser or device is lost. Save the generated recovery key separately; it cannot be recovered.</p>
    {!configured && <p role="status">Sign in and wait for private account storage to become ready.</p>}
    <button type="button" className="text-button" disabled={busy || !configured} onClick={load}>Load backup preview</button>
    <button type="button" className="text-button" disabled={busy || !configured || Boolean(exportKey)} onClick={async()=>{if(lock.current||exportKey)return;lock.current=true;setBusy(true);setError('');try{setExportKey(await onExport(()=>mounted.current));setNotice('Encrypted JSON exported. Save the recovery key separately.');}catch(e){setError(e.message);}finally{lock.current=false;setBusy(false);}}}>Download encrypted account JSON</button>
    {exportKey && <label>Recovery key (save in your password manager)<input readOnly value={exportKey} onFocus={e=>e.target.select()}/><button type="button" className="text-button" onClick={()=>setExportKey('')}>Hide key</button></label>}
    <label>Backup recovery key (leave empty for an older unencrypted backup)<input type="password" autoComplete="off" value={importKey} onChange={e=>setImportKey(e.target.value)}/></label>
    <label>Verify backup without restoring<input type="file" accept=".json,application/json" disabled={busy} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file||lock.current)return;if(file.size>MAX_CIPHERTEXT+512){setError('Backup exceeds supported size.');return;}lock.current=true;setBusy(true);setError('');setNotice('');try{const result=await verifyRecoveryBackup(await file.text(),accountId,importKey);setNotice(result.kind==='account'?(result.encrypted?'Encrypted':'Legacy plaintext')+' backup verified: '+result.purchases+' purchases. No changes made.':result.kind==='historical'?'Encrypted historical recovery verified: '+result.entries+' records. Not directly restorable.':'Encrypted forensic bytes verified; not a valid account ledger.');}catch(error){setError(error.message);}finally{lock.current=false;setBusy(false);}}}/></label>
    <label>Restore an exported account JSON<input type="file" accept=".json,application/json" disabled={busy || !configured} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file || lock.current)return;if(file.size>MAX_CIPHERTEXT+512){setError('Backup exceeds supported size.');return;}if(!window.confirm('Replace your current ledger and preferences with this same-account backup? Export your current account first.'))return;lock.current=true;setBusy(true);setError('');try{await onImport(await file.text(),importKey);setImportKey('');setPreview(null);setConfirmed(false);setNotice('Account restored. Previous ledger retained.');}catch(error){setError(error.message);}finally{lock.current=false;setBusy(false);}}}/></label>
    {busy && <p role="status">Working…</p>}{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {preview && !preview.backup && <p>No previous version is available yet.</p>}
    {preview?.backup && <><div className="settings-fields">{[['Current ledger',preview.current],['Backup version',preview.backup]].map(([label,value])=><div key={label}><h3>{label}</h3><p>{value.purchases.length} purchase records</p><p>Profile: {value.profile.name || 'Not set'}</p><p>Monthly targets: {value.targets.gold} g gold / {value.targets.silver} g silver</p><p>Saved: {value.updatedAt || 'Unavailable'}</p></div>)}</div>
    <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I understand this replaces my current saved ledger and have exported any records I need.</label>
    <button type="button" className="primary-button" disabled={busy || !confirmed} onClick={restore}>Restore previewed backup</button></>}
  </section></div>;
}
