import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCity} from '../src/city-provider.js';
const gold = "Gold Rate in Hyderabad Today's gold price in Hyderabad stands at ₹12,595 per gram for 24 karat gold (99.9% purity), ₹11,545 per gram for 22 karat gold (91.6% purity), and ₹9,446 per gram for 18 karat gold. 28 December 2026";
const silver = "Silver Rate in Hyderabad The price of silver in Hyderabad today is ₹160 per gram and ₹1,60,000 per kilogram. 28 December 2026";
test('Hyderabad city rates use dated gram and kg quotes',()=>{
  const date='2026-12-28';
  assert.deepEqual(parseCity(gold,silver,date,'hyderabad'),{date,gold24:12595,gold22:11545,gold18:9446,silver:160});
  assert.throws(()=>parseCity(gold,silver,'2026-12-29','hyderabad'));
  assert.throws(()=>parseCity(gold,silver.replace('160','165'),date,'hyderabad'));
  assert.throws(()=>parseCity(gold.replaceAll('Hyderabad','Mumbai'),silver,date,'hyderabad'));
});

import {parseRegional} from '../src/city-provider.js';
import {cities,groups,validRate} from '../src/cities.js';
test('state groups have one or two distinct city options plus Delhi',()=>{
  assert.equal(Object.keys(groups).length,29);
  assert.equal(Object.keys(cities).length,51);
  assert.ok(Object.values(groups).every(ids=>ids.length>0 && ids.length<=2));
  assert.equal(Object.values(groups).flat().length,51);
});
test('regional quotes require the correct place, date and silver units',()=>{
  const day='2026-12-28';
  const page='Itanagar gold rate today 28 December 2026 22K gold ₹11,545 1 gram 24K gold ₹12,595 per gram 18K gold ₹9,446 per gram Today’s rate · 28 December 2026 ₹160Silver / gram';
  const row=parseRegional(page,day,'itanagar');
  assert.equal(row.indicative,true);
  assert.equal(row.silver,160);
  assert.throws(()=>parseRegional(page,day,'shimla'));
  assert.throws(()=>parseRegional(page.replace('/ gram','/ kg'),day,'itanagar'));
  assert.throws(()=>parseRegional(page,'2026-12-29','itanagar'));
  assert.ok(validRate(row,'2026-12-30'));
  assert.ok(!validRate(row,'2027-01-05'));
  assert.ok(!validRate({...row,silverDate:'2026-12-29'},day));
  assert.ok(!validRate({...row,indicative:'private'},day));
});

import {previousFromPages,collectCitySnapshots} from '../src/city-provider.js';
import {cityDailyDifference,validPreviousCityRates} from '../src/city-history.js';
const day='2026-12-28';
const tbl=(heading,rows)=>'<h2>'+heading+'</h2><table>'+rows.map((row,i)=>'<tr>'+row.map(v=>'<'+(i?'td':'th')+'>'+v+'</'+(i?'td':'th')+'>').join('')+'</tr>').join('')+'</table>';
const g=gold+tbl('Today Gold Price Per Gram in Hyderabad (INR)',[['Gram','24K','22K','18K'],['1','₹12,595 (+1)','₹11,545 (+1)','₹9,446 (0)']])+tbl('Gold Rate in Hyderabad for Last 10 Days (1 gram)',[['Date','24K','22K'],['Dec 28, 2026','₹12,595 (+1)','₹11,545 (+1)'],['Dec 27, 2026','₹12,594 (0)','₹11,544 (0)']]);
const s=silver+tbl('Today Silver Price Per Gram/Kg in Hyderabad (INR)',[['Gram','Today','Yesterday','Change'],['1','₹160','₹165','- ₹5']])+tbl('Silver Rate in Hyderabad for Last 10 Days',[['Date','10 gram','100 gram','1 Kg'],['Dec 28, 2026','₹1,600','₹16,000','₹1,60,000 (-5,000)'],['Dec 27, 2026','₹1,650','₹16,500','₹1,65,000 (0)']]);
test('source history corroborates exact yesterday and independent metal movements',async()=>{
  const fetcher=async url=>({ok:true,text:async()=>url.includes('gold-rates')?g:s});
  const snapshots=await collectCitySnapshots(day,null,fetcher,['hyderabad']);
  assert.ok(validPreviousCityRates(snapshots.previousCityRates,day));
  const report={asOfDate:day,...snapshots};
  assert.equal(cityDailyDifference(report,day,'hyderabad','gold24'),1);
  assert.equal(cityDailyDifference(report,day,'hyderabad','gold22'),1);
  assert.equal(cityDailyDifference(report,day,'hyderabad','gold18'),0);
  assert.equal(cityDailyDifference(report,day,'hyderabad','silver'),-5);
  assert.equal(cityDailyDifference(report,day,'hyderabad','silver',1000),-5000);
});
test('reject wrong city, wrong date, inconsistent units or uncorroborated delta',()=>{
  const row=parseCity(g,s,day,'hyderabad');
  assert.equal(previousFromPages(g.replace('Dec 27, 2026','Dec 26, 2026'),s,day,'hyderabad',row).gold,undefined);
  assert.equal(previousFromPages(g.replace('Gold Rate in Hyderabad for Last','Gold Rate in Mumbai for Last'),s,day,'hyderabad',row).gold,undefined);
  assert.equal(previousFromPages(g.replace('₹12,595 (+1)','₹12,595 (+2)'),s,day,'hyderabad',row).gold,undefined);
  assert.equal(previousFromPages(g,s.replace('₹1,650','₹1,640'),day,'hyderabad',row).silver,undefined);
});
test('partial source outage preserves only same-city metal date and tries direct quotes for regional cities',async()=>{
  const prior={asOfDate:'2026-12-27',cities:{hyderabad:{...parseCity(g,s,day,'hyderabad'),date:'2026-12-27'}}};
  const calls=[];
  const result=await collectCitySnapshots(day,prior,async url=>{
    calls.push(url);
    if(url.includes('gold-rates/hyderabad')) return {ok:true,text:async()=>g};
    throw Error('provider unavailable');
  },['hyderabad','itanagar']);
  assert.equal(result.cities.hyderabad.date,day);
  assert.equal(result.cities.hyderabad.silverDate,'2026-12-27');
  assert.ok(!result.cities.itanagar);
  assert.ok(calls.some(url=>url.includes('goodreturns.in/gold-rates/itanagar')));
  assert.ok(calls.some(url=>url.includes('justgoldrates.in/itanagar')));
});

test('gold calendar input date can be recovered from a corroborated latest city history row',async()=>{
  const calendar=g.replace('28 December 2026','<input value="28 December 2026">');
  const fetcher=async url=>({ok:true,text:async()=>url.includes('gold-rates')?calendar:s});
  const result=await collectCitySnapshots(day,null,fetcher,['hyderabad']);
  assert.equal(result.cities.hyderabad.date,day);
  assert.equal(cityDailyDifference({asOfDate:day,...result},day,'hyderabad','gold24'),1);
  assert.throws(()=>parseCity(calendar.replace('Dec 28, 2026','Dec 29, 2026'),s,day,'hyderabad'));
  assert.throws(()=>parseCity(calendar.replace('₹12,595 (+1)','₹12,596 (+1)'),s,day,'hyderabad'));
  assert.throws(()=>parseCity(calendar.replace('Gold Rate in Hyderabad for Last','Gold Rate in Mumbai for Last'),s,day,'hyderabad'));
});
