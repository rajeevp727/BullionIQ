import {cities,validRate} from './cities.js';
import {yesterday,collectPreviousCityRates} from './city-history.js';
const plain = html => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
  .replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ')
  .replace(/&#8377;|&#x20b9;/gi,'₹').replace(/\s+/g,' ').trim();
const longDate = day => new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:'Asia/Kolkata'}).format(new Date(day));
const shortDate = day => new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(day));
const amount = (text,re) => Number(text.match(re)?.[1].replaceAll(',',''));
function summary(html, metal, day, city) {
  const page = plain(html);
  const start=page.toLowerCase().indexOf(metal==='gold'?'gold price in '+city+' stands at':'price of silver in '+city+' today');
  const block=start<0?'':page.slice(start,start+550);
  if (!block.includes(longDate(day))) throw Error('Missing dated city summary');
  return block;
}
function goldQuote(html,day,city) {
  // Some provider pages put the date in a calendar input, which plain()
  // removes. In that case the latest dated history row and daily table
  // must independently agree with the city summary.
  let g;
  let dated = true;
  try { g=summary(html,'gold',day,city); } catch {
    dated=false;
    const page=plain(html);
    const start=page.toLowerCase().indexOf('gold price in '+city+' stands at');
    if (start<0) throw Error('Missing gold summary');
    g=page.slice(start,start+550);
  }
  const quote={date:day,gold24:amount(g,/₹\s*([\d,.]+) per gram for 24 karat gold/i),
    gold22:amount(g,/₹\s*([\d,.]+) per gram for 22 karat gold/i),
    gold18:amount(g,/₹\s*([\d,.]+) per gram for 18 karat gold/i)};
  if (!dated) {
    const history=table(html,'Gold Rate in '+city+' for Last 10 Days (1 gram)','Date|24K|22K');
    const latest=uniqueRow(history,shortDate(day));
    const daily=uniqueRow(table(html,'Today Gold Price Per Gram in '+city+' (INR)','Gram|24K|22K|18K'),'1');
    if (history[0]?.[0]!==shortDate(day) || !latest.length ||
        price(latest[1])!==quote.gold24 || price(latest[2])!==quote.gold22 ||
        !['gold24','gold22','gold18'].every((field,i)=>Number.isFinite(quote[field])&&price(daily[i+1])===quote[field]))
      throw Error('Missing independently dated gold quote');
  }
  return quote;
}
function silverQuote(html,day,city) {
  const s=summary(html,'silver',day,city);
  const silver=amount(s,/₹\s*([\d,.]+) per gram/i),kg=amount(s,/₹\s*([\d,.]+) per kilogram/i);
  if (!(silver>0) || !Number.isFinite(kg) || Math.abs(kg-silver*1000)>0.01) throw Error('Inconsistent silver units');
  return {silver,silverDate:day};
}
export function parseCity(gold,silver,day,city) {
  const {silver:price}=silverQuote(silver,day,city);
  const row={...goldQuote(gold,day,city),silver:price};
  if (!validRate(row,day)) throw Error('Inconsistent city units');
  return row;
}
// Exact city-scoped headings, explicit column headers and a unique calendar-date row.
function table(html,heading,header) {
  const matches=[];
  for (const t of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const before=plain(html.slice(Math.max(0,t.index-3000),t.index)).toLowerCase();
    if (!before.endsWith(heading.toLowerCase())) continue;
    const rows=[...t[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(r=>
      [...r[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c=>plain(c[1])));
    if (rows[0]?.join('|').toLowerCase()===header.toLowerCase()) matches.push(rows.slice(1));
  }
  return matches.length===1?matches[0]:[];
}
function uniqueRow(rows,key) {
  const found=rows.filter(r=>r[0]===key);
  return found.length===1?found[0]:[];
}
function price(cell) {
  return Number((cell||'').match(/^₹\s*([\d,]+(?:\.\d+)?)(?:\s*\([+-]?[\d,.]+\))?$/)?.[1].replaceAll(',',''));
}
function delta(cell) {
  return Number((cell||'').match(/\(([+-]?[\d,]+(?:\.\d+)?)\)$/)?.[1].replaceAll(',',''));
}
export function previousFromPages(gold,silver,day,city,current) {
  const result={};
  if (!validRate(current,day) || current.indicative) return result;
  const previous=yesterday(day);
  if (gold && current.date===day) {
    const history=table(gold,'Gold Rate in '+city+' for Last 10 Days (1 gram)','Date|24K|22K');
    const daily=uniqueRow(table(gold,'Today Gold Price Per Gram in '+city+' (INR)','Gram|24K|22K|18K'),'1');
    const old=uniqueRow(history,shortDate(previous)),now=uniqueRow(history,shortDate(day));
    if ([1,2,3].every(i=>price(daily[i])===current[['','gold24','gold22','gold18'][i]]) &&
        price(now[1])===current.gold24 && price(now[2])===current.gold22 &&
        price(old[1])===current.gold24-delta(daily[1]) && price(old[2])===current.gold22-delta(daily[2])) {
      const row={...current,date:previous,silverDate:current.silverDate??current.date,
        gold24:price(old[1]),gold22:price(old[2]),gold18:current.gold18-delta(daily[3])};
      if (validRate(row,day)) result.gold=row;
    }
  }
  if (silver && (current.silverDate??current.date)===day) {
    const history=table(silver,'Silver Rate in '+city+' for Last 10 Days','Date|10 gram|100 gram|1 Kg');
    const daily=uniqueRow(table(silver,'Today Silver Price Per Gram/Kg in '+city+' (INR)','Gram|Today|Yesterday|Change'),'1');
    const old=uniqueRow(history,shortDate(previous)),now=uniqueRow(history,shortDate(day));
    const rate=price(old[3])/1000;
    if (price(now[3])/1000===current.silver && price(daily[1])===current.silver &&
        price(daily[2])===rate && price(old[1])/10===rate && price(old[2])/100===rate) {
      const row={...current,silver:rate,silverDate:previous};
      if (validRate(row,day)) result.silver=row;
    }
  }
  return result;
}

const regional = new Set(["itanagar","dibrugarh","gaya","bilaspur","panaji","margao","faridabad","shimla","dharamshala","ranchi","jamshedpur","kochi","thiruvananthapuram","imphal","shillong","tura","aizawl","kohima","dimapur","cuttack","amritsar","jodhpur","gangtok","agartala","dehradun","siliguri"]);

async function page(url,fetcher) {
  const response=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(6000)});
  if (!response.ok) throw Error('City source unavailable');
  return response.text();
}
function recentQuote(html,parse,day,city) {
  if (!html) return null;
  for(let date=day,i=0;i<=7;i++,date=yesterday(date)) {
    try { const quote=parse(html,date,city); if (Object.values(quote).every(v=>typeof v==='string'||Number.isFinite(v)&&v>0)) return quote; } catch {}
  }
  return null;
}
export async function collectCitySnapshots(day,prior,fetcher=fetch,ids=Object.keys(cities)) {
  const result={},previousCityRates=collectPreviousCityRates(prior,day);
  let next=0;
  async function run() {
    while(next<ids.length) {
      const city=ids[next++];
      const pages=await Promise.allSettled(['gold','silver'].map(metal=>page('https://www.goodreturns.in/'+metal+'-rates/'+city+'.html',fetcher)));
      const [g,s]=pages.map(p=>p.status==='fulfilled'?p.value:null);
      const saved=prior?.cities?.[city];
      const direct=validRate(saved,day)&&!saved.indicative?saved:null;
      const gold=recentQuote(g,goldQuote,day,city),silver=recentQuote(s,silverQuote,day,city);
      const goldPart=gold && (!direct||gold.date>=direct.date)?gold:direct&&{date:direct.date,gold24:direct.gold24,gold22:direct.gold22,gold18:direct.gold18};
      const silverPart=silver && (!direct||silver.silverDate>=(direct.silverDate??direct.date))?silver:direct&&{silver:direct.silver,silverDate:direct.silverDate??direct.date};
      const row={...goldPart,...silverPart};
      if (validRate(row,day)) {
        result[city]=row;
        const history=previousFromPages(g,s,day,city,row);
        for (const metal of ['gold','silver']) if (history[metal]) previousCityRates[metal][city]=history[metal];
        // The latest direct summary itself may supply exactly yesterday.
        if (row.date===yesterday(day)&&!previousCityRates.gold[city]) previousCityRates.gold[city]=row;
        if (row.silverDate===yesterday(day)&&!previousCityRates.silver[city]) previousCityRates.silver[city]=row;
      }
      if (regional.has(city) && (!result[city] || (row.date!==day && row.silverDate!==day))) {
        try {
          const fallback=parseRegional(await page('https://justgoldrates.in/'+city+'-gold-rate-today',fetcher),day,city);
          if (!result[city]) result[city]=fallback;
        } catch {}
      }
      if (!result[city]&&validRate(saved,day)) result[city]=saved;
    }
  }
  await Promise.all(Array.from({length:4},run));
  return {cities:result,previousCityRates};
}
export async function fetchCities(day) { return (await collectCitySnapshots(day)).cities; }

// Regional summaries may share a state board. Do not imply a jeweller-specific price.
export function parseRegional(html,day,city) {
  const text=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ')
    .replace(/&#8377;|&#x20b9;/gi,'₹').replace(/\s+/g,' ');
  const date=new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:'Asia/Kolkata'}).format(new Date(day));
  const start=text.toLowerCase().indexOf(city+' gold rate today');
  if (start<0 || !text.slice(start,start+240).includes(date)) throw Error('Missing regional date');
  const board=text.slice(start,start+850);
  const amount=(source,re)=>Number(source.match(re)?.[1].replaceAll(',',''));
  const gold22=amount(board,/22K gold\s*₹\s*([\d,.]+)\s*1 gram/i);
  const gold18=amount(board,/18K gold\s*₹\s*([\d,.]+)\s*per gram/i);
  const gold24=amount(board,/24K gold\s*₹\s*([\d,.]+)\s*per gram/i);
  const poster=text.slice(text.lastIndexOf('rate · '+date));
  const silver=amount(board,/Silver 999\s*₹\s*([\d,.]+)\s*per gram/i) ||
    amount(poster,/₹\s*([\d,.]+)\s*Silver \/ gram/i);
  const row={date:day,gold24:gold24||null,gold22,gold18,silver,indicative:true};
  if (!validRate(row,day)) throw Error('Invalid regional rates');
  return row;
}
