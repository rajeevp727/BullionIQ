export function portfolioView(records, { query='', metal='all', sort='newest', page=1, pageSize=10 } = {}) {
 const needle=query.trim().toLowerCase();
 const filtered=records.filter(p=>(metal==='all'||p.metal===metal)&&[p.date,p.jeweller,p.notes,p.purity,p.metal].some(v=>String(v??'').toLowerCase().includes(needle)));
 const order={newest:(a,b)=>String(b.date).localeCompare(String(a.date)),oldest:(a,b)=>String(a.date).localeCompare(String(b.date)),highest:(a,b)=>b.totalPaid-a.totalPaid,lowest:(a,b)=>a.totalPaid-b.totalPaid};
 filtered.sort(order[sort]||order.newest);
 const size=Number.isInteger(pageSize)&&pageSize>0?Math.min(pageSize,100):10;
 const pages=Math.max(1,Math.ceil(filtered.length/size));
 const current=Math.min(pages,Math.max(1,Number.isInteger(page)?page:1));
 return {rows:filtered.slice((current-1)*size,current*size),count:filtered.length,page:current,pages};
}
export function portfolioTotals(records) {
 const total=records.reduce((a,p)=>({paise:a.paise+Math.round(p.totalPaid*100),gold:a.gold+(p.metal==='gold'?Math.round(p.weightGrams*1000):0),silver:a.silver+(p.metal==='silver'?Math.round(p.weightGrams*1000):0)}),{paise:0,gold:0,silver:0});
 return {spend:total.paise/100,gold:total.gold/1000,silver:total.silver/1000};
}
