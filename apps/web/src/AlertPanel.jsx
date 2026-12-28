import { useEffect, useRef, useState } from 'react';

export default function AlertPanel({ request, accountReady, sharedSync }) {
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
    Promise.all(['preferences','history'].map(resource => request(resource)))
      .then(([prefs, events]) => { if (!abort.signal.aborted) { setRecord(prefs); setHistory(events); } })
      .catch(e => { if (!abort.signal.aborted) setError(e.message); })
      .finally(() => { if (!abort.signal.aborted) setBusy(false); });
    return () => abort.abort();
  }, [accountReady, sharedSync, reload]);
  function change(metal, key, value) {
    setRecord(old => ({...old, preferences: {...old.preferences, [metal]: {...old.preferences[metal], [key]: value}}}));
  }
  async function save(e) {
    e.preventDefault();
    const abort = controller.current;
    if (!record || busy || !abort || abort.signal.aborted) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await request('preferences', record);
      if (!abort.signal.aborted) { setRecord(saved); setNotice('Alert preferences saved.'); }
    } catch (e) { if (!abort.signal.aborted) setError(e.message); }
    finally { if (!abort.signal.aborted) setBusy(false); }
  }
  return <section className="modal workspace-inline" aria-labelledby="alerts-title">
    <div className="eyebrow">PRIVATE ACCOUNT</div><h2 id="alerts-title">Price alerts</h2>
    <p className="modal-copy">Enable each metal to receive dip alerts and optional alerts at or below your target price. Monthly reminders appear on the fifth when BullionIQ is open. {sharedSync ? "Alerts are evaluated while BullionIQ is open and stored in the shared account; background email delivery is not available." : "Alerts are evaluated and stored in this browser; background email delivery is not available."}</p>
    {busy && <p role="status">Working…</p>}
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    <button type="button" className="text-button" disabled={busy} onClick={()=>setReload(x=>x+1)}>Reload saved preferences and history</button>
    {record && <form onSubmit={save}><fieldset disabled={busy}><legend>Alert preferences</legend>
      {['gold','silver'].map(metal=><div key={metal} className="settings-fields">
        <label><input type="checkbox" checked={record.preferences[metal].enabled} onChange={e=>change(metal,'enabled',e.target.checked)}/> Enable {metal} alerts</label>
        <label>{metal} dip threshold (%)<input type="number" required min="0.000001" max="100" step="any" value={record.preferences[metal].dipPct} onChange={e=>change(metal,'dipPct',e.target.value)}/></label>
        <label>{metal} target (₹/g, optional)<input type="number" min="0.01" step="0.01" max="1000000000" value={record.preferences[metal].targetPrice??''} onChange={e=>change(metal,'targetPrice',e.target.value)}/></label>
      </div>)}
      <label><input type="checkbox" checked={record.preferences.monthlyReminder} onChange={e=>setRecord(old=>({...old,preferences:{...old.preferences,monthlyReminder:e.target.checked}}))}/> Monthly reminder</label>
      <p role="status">Email delivery is unavailable in static mode.</p>
      <button className="primary-button" type="submit">Save alerts</button></fieldset></form>}
    <h3>Notification history</h3>
    {record && (history.length ? <ul>{history.map((event,i)=><li key={event.id || i}>{event.type === 'monthly-reminder' ? 'Monthly reminder' : event.type==='target-price' ? event.metal+' reached ₹'+event.priceInrPerGram+'/g' : event.metal + ' price dip'} — {event.createdDate} ({"Local notification"})</li>)}</ul> : <p>No notifications yet. Open BullionIQ to check for new alerts.</p>)}
  </section>;
}
