import { isIsoDate } from './market-metadata.js';
import { buildReport } from '../../worker/src/analysis.js';
import { validPreviousCityRates, validComparisonRates } from '../../worker/src/city-history.js';

// Only public worker output. Never use the private storage client's headers.
const base = 'https://api.github.com/repos/rajeevp727/BullionIQ';
export async function dailySnapshot(today, signal, request = fetch, allowHistorical = false) {
  const read = async (path, raw=false) => {
    const response = await request(base+path, {
      credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer', signal,
      headers:{Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json'}
    });
    if (!response.ok) throw new Error('Market snapshot unavailable.');
    return response.json();
  };
  const {sha} = await read('/commits/main');
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid market revision.');
  const data = name => read('/contents/apps/web/public/data/'+name+'.json?ref='+sha,true);
  const report = await data('report');
  if (!isIsoDate(today) || !isIsoDate(report?.asOfDate) || report.asOfDate > today || (!allowHistorical && report.asOfDate !== today) || !Number.isFinite(Date.parse(report.generatedAt))) return null;
  const rows = await data('observations');
  const seen = new Set();
  if (!Array.isArray(rows) || !rows.length || rows.length>20000) throw new Error('Invalid market history.');
  for (const r of rows) {
    const key=r?.metal+':'+r?.date;
    if (!['gold','silver'].includes(r?.metal) || !isIsoDate(r.date) || r.date>report.asOfDate ||
        r.purity!==999 || r.source!=='IBJA via India API' || r.includesGst!==false ||
        r.includesMakingCharges!==false || !(r.priceInrPerGram>0) || !Number.isFinite(r.priceInrPerGram) ||
        seen.has(key)) throw new Error('Invalid market row.');
    seen.add(key);
  }
  const rebuilt=buildReport(rows,report.asOfDate);
  for(const metal of ['gold','silver']) {
    if(JSON.stringify(report[metal])!==JSON.stringify(rebuilt[metal])) throw new Error('Market report mismatch.');
  }
  if (Object.hasOwn(report,'previousCityRates') && !validPreviousCityRates(report.previousCityRates,report.asOfDate)) throw new Error('Invalid previous city rates.');
  if (Object.hasOwn(report,'cityComparisonRates') && !validComparisonRates(report.cityComparisonRates,report)) throw new Error('Invalid city comparison rates.');
  return {report:{...rebuilt,generatedAt:report.generatedAt,cities:report.cities,previousCityRates:report.previousCityRates,cityComparisonRates:report.cityComparisonRates},rows};
}
