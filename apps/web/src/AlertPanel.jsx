import { useEffect, useRef, useState } from 'react';
import { alertRequest } from './alert-client.js';

export default function AlertPanel({ apiBase, token, onClose }) {
  const [record, setRecord] = useState(null);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  const controller = useRef(null);
  useEffect(() => {
    const abort = new AbortController();
    controller.current = abort;
    setRecord(null); setHistory([]); setError(''); setNotice(''); setBusy(true);
    Promise.all(['preferences','history'].map(resource => alertRequest(apiBase, token, resource, undefined, fetch, abort.signal)))
      .then(([prefs, events]) => { if (!abort.signal.aborted) { setRecord(prefs); setHistory(events); } })
      .catch(e => { if (!abort.signal.aborted) setError(e.message); })
      .finally(() => { if (!abort.signal.aborted) setBusy(false); });
    return () => abort.abort();
  }, [apiBase, token, reload]);
  function change(metal, key, value) {
    setRecord(old => ({...old, preferences: {...old.preferences, [metal]: {...old.preferences[metal], [key]: value}}}));
  }
  async function save(e) {
    e.preventDefault();
    const abort = controller.current;
    if (!record || busy || !abort || abort.signal.aborted) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await alertRequest(apiBase, token, 'preferences', record, fetch, abort.signal);
      if (!abort.signal.aborted) { setRecord(saved); setNotice('Alert preferences saved.'); }
    } catch (e) { if (!abort.signal.aborted) setError(e.message); }
    finally { if (!abort.signal.aborted) setBusy(false); }
  }
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="alerts-title" tabIndex={-1}>
    <button type="button" className="text-button" onClick={onClose} aria-label="Close alerts">Close</button>
    <div className="eyebrow">PRIVATE ACCOUNT</div><h2 id="alerts-title">Price alerts</h2>
    <p className="modal-copy">Choose independent gold and silver dip thresholds. Monthly reminders run on the fifth. Email delivery requires a verified TriSend address and service configuration. Provider acceptance does not confirm inbox delivery.</p>
    {busy && <p role="status">Working…</p>}
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <button type="button" className="text-button" disabled={busy} onClick={()=>setReload(x=>x+1)}>Reload saved preferences and history</button>
    {record && <form onSubmit={save}><fieldset disabled={busy}><legend>Alert preferences</legend>
      {['gold','silver'].map(metal=><div key={metal} className="settings-fields">
        <label><input type="checkbox" checked={record.preferences[metal].enabled} onChange={e=>change(metal,'enabled',e.target.checked)}/> Enable {metal} alerts</label>
        <label>{metal} dip threshold (%)<input type="number" required min="0.000001" max="100" step="any" value={record.preferences[metal].dipPct} onChange={e=>change(metal,'dipPct',e.target.value)}/></label>
      </div>)}
      <label><input type="checkbox" checked={record.preferences.monthlyReminder} onChange={e=>setRecord(old=>({...old,preferences:{...old.preferences,monthlyReminder:e.target.checked}}))}/> Monthly reminder</label>
      <label><input type="checkbox" checked={record.preferences.emailDelivery === true} disabled={!record.emailDeliveryAvailable && record.preferences.emailDelivery !== true} onChange={e=>setRecord(old=>({...old,preferences:{...old.preferences,emailDelivery:e.target.checked}}))}/> Send alerts to my verified TriSend email</label>
      {!record.emailDeliveryAvailable && <p role="status">Verified email delivery is unavailable for this account.</p>}
      <button className="primary-button" type="submit">Save alerts</button></fieldset></form>}
    <h3>Notification history</h3>
    {record && (history.length ? <ul>{history.map((event,i)=><li key={event.id || i}>{event.type === 'monthly-reminder' ? 'Monthly reminder' : event.metal + ' price dip'} — {event.createdDate} ({event.deliveryStatus === "provider-accepted" ? "Accepted by email provider" : event.deliveryStatus === "delivery-uncertain" ? "Delivery uncertain — no automatic retry" : event.deliveryStatus})</li>)}</ul> : <p>No notifications yet.</p>)}
  </section></div>;
}
