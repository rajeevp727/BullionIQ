import { useState, useRef } from 'react';

export default function BackupPanel({ onClose, onPreview, onRestore, configured }) {
  const [preview,setPreview]=useState(null);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const lock=useRef(false);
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
    <button type="button" className="text-button" onClick={onClose}>Close</button>
    <div className="eyebrow">PRIVATE ACCOUNT</div><h2 id="backup-title">Backup and restoration</h2>
    <p className="modal-copy">Preview the previous saved server ledger. Restoration replaces your current server profile, targets and purchases and keeps the previous current version as a rollback backup. This is not an offsite disaster-recovery backup.</p>
    {!configured && <p role="status">Configure the account data API to manage backups.</p>}
    <button type="button" className="text-button" disabled={busy || !configured} onClick={load}>Load backup preview</button>
    {busy && <p role="status">Working…</p>}{error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {preview && !preview.backup && <p>No previous version is available yet.</p>}
    {preview?.backup && <><div className="settings-fields">{[['Current ledger',preview.current],['Backup version',preview.backup]].map(([label,value])=><div key={label}><h3>{label}</h3><p>{value.purchases.length} purchase records</p><p>Profile: {value.profile.name || 'Not set'}</p><p>Monthly targets: {value.targets.gold} g gold / {value.targets.silver} g silver</p><p>Saved: {value.updatedAt || 'Unavailable'}</p></div>)}</div>
    <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> I understand this replaces my current saved ledger and have exported any records I need.</label>
    <button type="button" className="primary-button" disabled={busy || !confirmed} onClick={restore}>Restore previewed backup</button></>}
  </section></div>;
}
