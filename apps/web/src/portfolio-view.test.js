import test from 'node:test';
import assert from 'node:assert/strict';
import { portfolioView, portfolioTotals } from './portfolio-view.js';
import { toPurchaseCsv } from './purchase-ledger.js';
const records=[
{id:'a',date:'2026-12-01',metal:'gold',jeweller:'Alpha',purity:'999',weightGrams:0.1,totalPaid:0.1},
{id:'b',date:'2026-12-02',metal:'gold',jeweller:'Beta',purity:'916',weightGrams:0.2,totalPaid:0.2},
{id:'c',date:'2026-12-03',metal:'silver',jeweller:'Alpha',purity:'999',weightGrams:10.123,totalPaid:100}
];
test('combined case-insensitive search and metal filter',()=>{
 assert.deepEqual(portfolioView(records,{query:' ALPHA ',metal:'silver'}).rows.map(x=>x.id),['c']);
 assert.equal(portfolioView(records,{query:'missing'}).count,0);
});
test('all sort orders and clamped pagination preserve input',()=>{
 for(const [sort,ids] of [['newest',['c','b','a']],['oldest',['a','b','c']],['highest',['c','b','a']],['lowest',['a','b','c']]]) assert.deepEqual(portfolioView(records,{sort}).rows.map(x=>x.id),ids);
 assert.equal(portfolioView(records,{page:99,pageSize:2}).page,2);
 assert.deepEqual(portfolioView(records,{page:99,pageSize:2}).rows.map(x=>x.id),['a']);
 assert.equal(portfolioView([],{page:99}).page,1);
 assert.deepEqual(records.map(x=>x.id),['a','b','c']);
});
test('integer paise and milligram sums avoid display drift',()=>{
 assert.deepEqual(portfolioTotals(records),{spend:100.3,gold:0.3,silver:10.123});
 assert.deepEqual(portfolioTotals([]),{spend:0,gold:0,silver:0});
});
test('CSV neutralizes dangerous text while preserving quoted normal text',()=>{
 for(const value of ['=1+1',' +1','-1','@SUM(1)','\tfoo','\nfoo']) assert.ok(toPurchaseCsv([{notes:value}]).includes('"\''+value+'"'));
 assert.ok(toPurchaseCsv([{notes:'a,"b"'}]).includes('"a,""b"""'));
});
