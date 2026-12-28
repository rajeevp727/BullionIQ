import PortfolioAnalysis from './PortfolioAnalysis.jsx';
import { saveInAndroid } from './native-export.js';
import { useEffect, useMemo, useState, useRef } from 'react';
import { Download, Plus, Trash2, Pencil } from 'lucide-react';
import { getMonthlyProgress, loadPurchases, savePurchases, toPurchaseCsv, validatePurchase } from './purchase-ledger.js';
import { filterPortfolio, paginatePortfolio, portfolioTotals } from './portfolio-view.js';
import { compareInvoiceToBenchmark } from './invoice-benchmark.js';

const inrFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const inr = value => inrFormatter.format(value || 0);
const dateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
const today = () => dateFormatter.format(new Date());
const currentMonth = () => today().slice(0, 7);

export default function PurchaseTracker({ userData, onUserDataChange, syncError, isSignedIn, sharedSync, marketReport }) {
  const [purchases, setPurchases] = useState(() => Array.isArray(userData?.purchases) ? userData.purchases : loadPurchases());
  useEffect(() => {
    if (Array.isArray(userData?.purchases)) setPurchases(userData.purchases);
  }, [userData?.purchases]);
  const [form, setForm] = useState({ date: today(), metal: 'gold', purity: '999', weightGrams: '', ratePerGram: '', gstPercent: '3', makingCharges: '0', jeweller: '', notes: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const draftId=useRef(null);
  const editBaseline=useRef(null);
  const deleteBaseline=useRef(null);
  const [query, setQuery] = useState('');
  const [metalFilter, setMetalFilter] = useState('all');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [deleteId, setDeleteId] = useState(null);
  const filtered = useMemo(()=>filterPortfolio(purchases,{query,metal:metalFilter,sort}),[purchases,query,metalFilter,sort]);
  const view = useMemo(()=>paginatePortfolio(filtered,page),[filtered,page]);
  useEffect(()=>{ if(page!==view.page) setPage(view.page); },[page,view.page]);
  function editPurchase(record) { editBaseline.current=structuredClone(record); setEditingId(record.id); setForm({...record}); setError(''); setShowForm(true); }
  const latest = editingId && purchases.find(p=>p.id===editingId);
  const conflict = Boolean(editingId && JSON.stringify(latest)!==JSON.stringify(editBaseline.current));
  const totals = useMemo(() => portfolioTotals(purchases), [purchases]);
  const month = currentMonth();
  const goldTarget = userData?.targets?.gold ?? 2, silverTarget = userData?.targets?.silver ?? 200;
  const monthly = useMemo(()=>getMonthlyProgress(purchases,month,{gold:goldTarget,silver:silverTarget}),[purchases,month,goldTarget,silverTarget]);
  const update = (field, value) => setForm(previous => ({ ...previous, [field]: value }));

  async function addPurchase(event) {
    event.preventDefault();
    if (savingRef.current || conflict) return;
    savingRef.current = true; setSaving(true);
    try {
      const record = validatePurchase({...form, id: editingId || draftId.current || undefined});
      if(!editingId)draftId.current=record.id;
      const next = [record, ...purchases.filter(p => p.id !== editingId)].sort((a, b) => b.date.localeCompare(a.date));
      if (onUserDataChange) await onUserDataChange({ purchaseOperation: { upsert: record } },{purchases:editingId?[editBaseline.current]:[]}); else { if (!isSignedIn) savePurchases(next); setPurchases(next); }
      setForm({ date: today(), metal: 'gold', purity: '999', weightGrams: '', ratePerGram: '', gstPercent: '3', makingCharges: '0', jeweller: '', notes: '' });
      setError(''); setShowForm(false); setEditingId(null);
    } catch (e) { setError(e.message); }
    finally { savingRef.current = false; setSaving(false); }
  }
  async function removePurchase(id) {
    if (deleteId !== id || savingRef.current) return;
    savingRef.current = true; setSaving(true);
    setDeleteId(null);
    const next = purchases.filter(p => p.id !== id);
    try { if (onUserDataChange) await onUserDataChange({ purchaseOperation: { deleteId: id } },{purchases:[deleteBaseline.current]}); else { if (!isSignedIn) savePurchases(next); setPurchases(next); } setError(''); }
    catch (error) { setError(error.message || 'Could not update browser storage. Export your records before retrying.'); }
    finally { savingRef.current = false; setSaving(false); }
  }
  async function exportReport(type) {
    try {
      const {statement,workbook}=await import('./portfolio-report.js');
      const bytes=type==='pdf'?statement(purchases):workbook(purchases);
      const name='bullioniq-purchases.'+type;
      if (window.BullionIQFiles) {
        if (!/BullionBuild\/\d+/.test(navigator.userAgent)) throw new Error('Install the latest Android build for PDF and Excel export.');
        const {base64}=await import('./account-crypto.js');
        if (saveInAndroid(name,base64(bytes))) return;
      }
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([bytes],{type:type==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      a.download=name;
      a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    } catch(e) {setError(e.message);}
  }
  function exportCsv() {
    const csv = toPurchaseCsv(purchases);
    if (saveInAndroid('bullioniq-purchases.csv', csv)) return;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'bullioniq-purchases.csv'; anchor.click();
    URL.revokeObjectURL(url);
  }

  return <div className="purchase-workspace" aria-label="Purchase tracker"><section className="purchase-page">
    <div className="purchase-heading"><div><div className="eyebrow">PERSONAL LEDGER</div><h2>Purchase tracker</h2><p>Record jeweller invoices and track monthly accumulation.</p></div></div>
    <div className="notice"><div><strong>{isSignedIn ? (sharedSync ? "Shared account storage" : "Account-scoped device storage") : "Device storage mode"}</strong><p>{isSignedIn ? (sharedSync ? "Every saved purchase updates the shared private account JSON. Connected devices check every 30 seconds while visible and refresh on reconnect." : "Every saved purchase updates your private account JSON on this browser. Export a backup before changing devices or clearing browser storage.") : "Sign in to use account-scoped storage. Signed-out drafts remain in this browser on this device."} {syncError}</p></div></div>
    <div className="purchase-summary"><article><span>Total recorded spend</span><strong>{inr(totals.spend)}</strong></article><article><span>Total gold accumulated</span><strong>{totals.gold.toFixed(3)} g</strong></article><article><span>Total silver accumulated</span><strong>{totals.silver.toFixed(3)} g</strong></article></div>
    <div className="section-heading"><div><div className="eyebrow">MONTHLY TARGETS</div><h2>Accumulation progress</h2></div><span className="asof">{currentMonth()}</span></div>
    <div className="purchase-summary target-summary">{['gold','silver'].map(metal => <article key={metal}><span>{metal === 'gold' ? `Gold · target ${userData?.targets?.gold ?? 2}g` : `Silver · target ${userData?.targets?.silver ?? 200}g`}</span><strong>{monthly[metal].grams} / {monthly[metal].target} g</strong><div className="progress-track"><div style={{ width: Math.min(100, monthly[metal].percent) + '%' }}/></div><small>{monthly[metal].percent.toFixed(1)}% achieved</small></article>)}</div>
    <PortfolioAnalysis records={purchases} market={marketReport} today={today()}/>
    <div className="section-heading purchase-list-heading"><div><div className="eyebrow">INVOICE HISTORY</div><h2>Recorded purchases ({purchases.length})</h2></div><div className="purchase-actions"><button className="refresh" onClick={exportCsv} disabled={!purchases.length}><Download size={15}/> Export all CSV</button><button className="refresh" onClick={()=>{draftId.current=null;setEditingId(null);setForm({ date: today(), metal: 'gold', purity: '999', weightGrams: '', ratePerGram: '', gstPercent: '3', makingCharges: '0', jeweller: '', notes: '' });setShowForm(true);setError('')}}><Plus size={15}/> Add purchase</button></div></div>
    {purchases.length>0 && <details className="insights">
      <summary>Download private statement</summary>
      <p className="hint">These files include all invoices without seller names or notes. They are unencrypted. Save them privately.</p>
      <button className="text-button" onClick={()=>exportReport('pdf')}>PDF statement</button>
      <button className="text-button" onClick={()=>exportReport('xlsx')}>Excel workbook</button>
    </details>}
    {showForm && conflict && <section className="mini-panel" role="alert">
      <h3>{latest?'Invoice changed on another device':'Invoice deleted on another device'}</h3>
      {latest && <><p>Latest saved invoice</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(latest,null,2)}</pre>
        <button type="button" className="text-button" onClick={()=>editPurchase(latest)}>Discard draft and load saved invoice</button>
        <button type="button" className="text-button" onClick={()=>{editBaseline.current=structuredClone(latest);setError('Review your draft before saving over this version.');}}>Keep draft for review</button></>}
      {!latest && <button type="button" className="text-button" onClick={()=>{draftId.current=null;setEditingId(null);setError('Review before saving as a new invoice.');}}>Keep as new draft</button>}
    </section>}
    {showForm && <form className="purchase-form" onSubmit={addPurchase}>
      <label>Date<input type="date" required value={form.date} onChange={e=>update('date',e.target.value)}/></label>
      <label>Metal<select value={form.metal} onChange={e=>update('metal',e.target.value)}><option value="gold">Gold</option><option value="silver">Silver</option></select></label>
      <label>Purity<input required value={form.purity} onChange={e=>update('purity',e.target.value)} placeholder="999 / 916"/></label>
      <label>Weight (grams)<input type="number" min="0.001" step="0.001" required value={form.weightGrams} onChange={e=>update('weightGrams',e.target.value)}/></label>
      <label>Rate per gram (₹)<input type="number" min="0.01" step="0.01" required value={form.ratePerGram} onChange={e=>update('ratePerGram',e.target.value)}/></label>
      <label>GST (%)<input type="number" min="0" max="100" step="0.01" value={form.gstPercent} onChange={e=>update('gstPercent',e.target.value)}/></label>
      <label>Making charges (₹)<input type="number" min="0" step="0.01" value={form.makingCharges} onChange={e=>update('makingCharges',e.target.value)}/></label>
      <label>Jeweller (optional)<input maxLength="100" value={form.jeweller} onChange={e=>update('jeweller',e.target.value)}/></label>
      <label className="wide-field">Notes (optional)<textarea maxLength="500" value={form.notes} onChange={e=>update('notes',e.target.value)}/></label>
      <div className="purchase-form-actions"><button type="button" className="text-button" onClick={()=>{setShowForm(false);setEditingId(null);setError('')}}>Cancel</button><button className="primary-button" disabled={saving || conflict}>{saving ? 'Saving…' : editingId ? 'Update purchase' : 'Save purchase'}</button></div>
    </form>}
    {error && <p className="integration-note" role="alert">{error}</p>}
    {purchases.length > 0 && <div className="portfolio-controls"><label>Search purchases<input type="search" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder="Jeweller, date, purity or notes"/></label><label>Metal<select value={metalFilter} onChange={e=>{setMetalFilter(e.target.value);setPage(1);}}><option value="all">All metals</option><option value="gold">Gold</option><option value="silver">Silver</option></select></label><label>Sort<select value={sort} onChange={e=>{setSort(e.target.value);setPage(1);}}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="highest">Highest invoice</option><option value="lowest">Lowest invoice</option></select></label></div>}
    {deleteId && <div className="integration-note" role="group" aria-label="Confirm purchase deletion"><p>Delete the purchase dated {purchases.find(p=>p.id===deleteId)?.date}? This removes it from your ledger.</p><button className="text-button" onClick={()=>setDeleteId(null)}>Cancel</button><button className="refresh" disabled={saving} onClick={()=>removePurchase(deleteId)}>Confirm deletion</button></div>}
    {!purchases.length ? <div className="empty-chart"><strong>No purchases recorded yet</strong><p>Add your first gold or silver purchase to see landed cost and monthly progress.</p></div> : !view.count ? <div className="empty-chart"><strong>No matching purchases</strong><button className="text-button" onClick={()=>{setQuery('');setMetalFilter('all');setPage(1);}}>Clear filters</button></div> : <div className="purchase-table-wrap"><table className="purchase-table"><thead><tr><th>Date / jeweller</th><th>Metal</th><th>Weight</th><th>Invoice total</th><th>Landed / g</th><th>Vs IBJA benchmark</th><th></th></tr></thead><tbody>{view.rows.map(p=>{ const benchmarkData = marketReport?.[p.metal]; const reference = benchmarkData?.currentBenchmark === true ? benchmarkData.priceInrPerGram : null; let comparison = null; try { comparison = compareInvoiceToBenchmark({ metal: p.metal, purity: p.purity, benchmarkRatePerGram: reference, landedRatePerGram: p.landedRatePerGram }); } catch { comparison = null; } return <tr key={p.id}><td>{p.date}<small>{p.jeweller || '—'}</small></td><td>{p.metal} · {p.purity}</td><td>{p.weightGrams} g</td><td>{inr(p.totalPaid)}<small>GST {inr(p.gstAmount)} · Making {inr(p.makingCharges)}</small></td><td>{inr(p.landedRatePerGram)}</td><td>{comparison ? <><strong>{comparison.assessment}</strong><small>{inr(Math.abs(comparison.differencePerGram))}/g {comparison.differencePerGram >= 0 ? 'above' : 'below'} · {comparison.premiumPercent.toFixed(2)}% · purity-adjusted</small><small>IBJA {benchmarkData.asOf || marketReport.asOfDate}</small></> : <span className="muted">No current verified benchmark</span>}</td><td><button className="text-button" aria-label={'Edit purchase on '+p.date} onClick={()=>editPurchase(p)}><Pencil size={15}/></button><button className="delete-purchase" aria-label={'Delete purchase on '+p.date} onClick={()=>{deleteBaseline.current=structuredClone(p);setDeleteId(p.id);}}><Trash2 size={15}/></button></td></tr>; })}</tbody></table></div>}
    {view.count > 0 && <div className="portfolio-pagination"><span role="status">{view.count} matching records · Page {view.page} of {view.pages}</span><button className="refresh" disabled={view.page===1} onClick={()=>setPage(view.page-1)}>Previous</button><button className="refresh" disabled={view.page===view.pages} onClick={()=>setPage(view.page+1)}>Next</button></div>}
    <p className="hint">Calculation: (weight × rate + making charges) + GST. Confirm the tax basis and final amounts against your jeweller invoice. This ledger is for record-keeping, not investment advice.</p>
  </section></div>;
}
