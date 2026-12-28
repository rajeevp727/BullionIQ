import {cities,validRate} from './cities.js';
// Only accept a city's dated per-gram summary, never the national ticker.
export function parseCity(gold, silver, day, city) {
  const date = new Intl.DateTimeFormat('en-GB', {dateStyle:'long',timeZone:'Asia/Kolkata'}).format(new Date(day));
  function summary(html, metal) {
    const page = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
      .replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ')
      .replace(/&#8377;|&#x20b9;/gi,'₹').replace(/\s+/g,' ');
    const start = page.toLowerCase().indexOf(metal==='gold' ? 'gold price in '+city+' stands at' : 'price of silver in '+city+' today');
    const block = start < 0 ? '' : page.slice(start,start+550);
    if (!block.includes(date)) throw Error('Missing dated city summary');
    return block;
  }
  const g = summary(gold,'gold'), s = summary(silver,'silver');
  const amount = (text,re) => Number(text.match(re)?.[1].replaceAll(',',''));
  const gold24 = amount(g,/₹\s*([\d,.]+) per gram for 24 karat gold/i);
  const gold22 = amount(g,/₹\s*([\d,.]+) per gram for 22 karat gold/i);
  const gold18 = amount(g,/₹\s*([\d,.]+) per gram for 18 karat gold/i);
  const perGram = amount(s,/₹\s*([\d,.]+) per gram/i);
  const kg = amount(s,/₹\s*([\d,.]+) per kilogram/i);
  const row = {date:day,gold24,gold22,gold18,silver:perGram};
  if (!validRate(row,day) || !Number.isFinite(kg) || Math.abs(kg-perGram*1000)>0.01)
    throw Error('Inconsistent city units');
  return row;
}

const regional = new Set(["itanagar","dibrugarh","gaya","bilaspur","panaji","margao","faridabad","shimla","dharamshala","ranchi","jamshedpur","kochi","thiruvananthapuram","imphal","shillong","tura","aizawl","kohima","dimapur","cuttack","amritsar","jodhpur","gangtok","agartala","dehradun","siliguri"]);
export async function fetchCities(day) {
  const result = {};
  // A missing or stale pair must never be filled with another city's rates.
  for (const city of Object.keys(cities)) {
    try {
      if (regional.has(city)) {
        const response=await fetch("https://justgoldrates.in/"+city+"-gold-rate-today",{redirect:"error",signal:AbortSignal.timeout(6000)});
        if (!response.ok) throw Error("Regional source unavailable");
        result[city]=parseRegional(await response.text(),day,city);
        continue;
      }
      const pages = await Promise.all(['gold','silver'].map(async metal=>{
        const response = await fetch('https://www.goodreturns.in/'+metal+'-rates/'+city+'.html',
          {redirect:'error',signal:AbortSignal.timeout(6000)});
        if (!response.ok) throw Error('City source unavailable');
        return response.text();
      }));
      result[city] = parseCity(...pages,day,city);
    } catch { /* Preserve available cities and independent IBJA history. */ }
  }
  return result;
}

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
