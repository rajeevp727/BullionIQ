export function filterPortfolio(records, { query='', metal='all', sort='newest' } = {}) {
 const needle=query.trim().toLowerCase();
 const filtered=records.filter(p=>(metal==='all'||p.metal===metal)&&(!needle||[p.date,p.jeweller,p.notes,p.purity,p.metal].some(v=>String(v??'').toLowerCase().includes(needle))));
 const order={newest:(a,b)=>String(b.date).localeCompare(String(a.date)),oldest:(a,b)=>String(a.date).localeCompare(String(b.date)),highest:(a,b)=>b.totalPaid-a.totalPaid,lowest:(a,b)=>a.totalPaid-b.totalPaid};
 filtered.sort(order[sort]||order.newest);
 return filtered;
}
export function paginatePortfolio(filtered, page=1, pageSize=10) {
 const size=Number.isInteger(pageSize)&&pageSize>0?Math.min(pageSize,100):10;
 const pages=Math.max(1,Math.ceil(filtered.length/size));
 const current=Math.min(pages,Math.max(1,Number.isInteger(page)?page:1));
 return {rows:filtered.slice((current-1)*size,current*size),count:filtered.length,page:current,pages};
}
export function portfolioView(records, options={}) {
 return paginatePortfolio(filterPortfolio(records,options),options.page,options.pageSize);
}
export function portfolioTotals(records) {
 let paise=0,gold=0,silver=0;
 for(const p of records){paise+=Math.round(p.totalPaid*100);if(p.metal==='gold')gold+=Math.round(p.weightGrams*1000);else if(p.metal==='silver')silver+=Math.round(p.weightGrams*1000);}
 return {spend:paise/100,gold:gold/1000,silver:silver/1000};
}
