import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePurchase, validatePurchase, getMonthlyProgress, loadPurchases, savePurchases, toPurchaseCsv } from './purchase-ledger.js';

test('calculates invoice components and landed rate', () => {
  assert.deepEqual(calculatePurchase({ metal: 'gold', weightGrams: 2, ratePerGram: 7000, gstPercent: 3, makingCharges: 500 }), { metalValue: 14000, gstAmount: 435, makingCharges: 500, totalPaid: 14935, landedRatePerGram: 7467.5 });
});
test('rejects invalid metal, weight and rate', () => {
  assert.throws(() => calculatePurchase({ metal: 'platinum', weightGrams: 1, ratePerGram: 1 }), /Metal/);
  assert.throws(() => calculatePurchase({ metal: 'gold', weightGrams: 0, ratePerGram: 1 }), /Weight/);
  assert.throws(() => calculatePurchase({ metal: 'silver', weightGrams: 1, ratePerGram: -1 }), /Rate/);
});
test('validates and normalizes records', () => {
  const item = validatePurchase({ date: '2026-11-28', metal: 'silver', purity: '999', weightGrams: 100, ratePerGram: 180 });
  assert.equal(item.totalPaid, 18540);
});
test('monthly progress separates metal and month', () => {
  const rows = [{ metal: 'gold', date: '2026-11-03', weightGrams: 1.25 }, { metal: 'gold', date: '2026-10-03', weightGrams: 4 }, { metal: 'silver', date: '2026-11-04', weightGrams: 100 }];
  assert.deepEqual(getMonthlyProgress(rows, '2026-11'), { gold: { grams: 1.25, target: 2, percent: 62.5 }, silver: { grams: 100, target: 200, percent: 50 } });
});
test('storage handles malformed data and round trips records', () => {
  let value = '{bad json';
  const storage = { getItem: () => value, setItem: (_key, next) => { value = next; } };
  assert.deepEqual(loadPurchases(storage), []);
  savePurchases([validatePurchase({ date: '2026-11-28', metal: 'gold', purity: '999', weightGrams: 1, ratePerGram: 7000 })], storage);
  assert.equal(loadPurchases(storage).length, 1);
});
test('CSV escapes quoted user content', () => {
  assert.match(toPurchaseCsv([{ jeweller: 'A "B" Jewellers' }]), /"A ""B"" Jewellers"/);
});

const goldInput={date:'2026-12-01',metal:'gold',purity:'999',weightGrams:1,ratePerGram:10000};
test('gold purchase preserves milligram weight and calculates invoice',()=>{
 const p=validatePurchase({...goldInput,weightGrams:0.001});
 assert.equal(p.weightGrams,0.001);
 assert.equal(p.totalPaid,10.3);
});
test('rejects impossible dates and sub-milligram weight',()=>{
 for(const date of ['2026-02-29','2026-04-31','0000-01-01','bad']) assert.throws(()=>validatePurchase({...goldInput,date}),/date/);
 assert.throws(()=>validatePurchase({...goldInput,weightGrams:0.0001}),/Weight/);
 assert.throws(()=>validatePurchase({...goldInput,weightGrams:1,ratePerGram:1e308}),/too large/);
});
test('editing gold invoice preserves identity and recalculates amounts',()=>{
 const original=validatePurchase({...goldInput,id:'gold-1'});
 const edited=validatePurchase({...original,weightGrams:2,makingCharges:100});
 assert.equal(edited.id,original.id);
 assert.equal(edited.totalPaid,20703);
});

test('purchase boundaries match API limits',()=>{
 for(const weightGrams of [100001,0.0011]) assert.throws(()=>validatePurchase({...goldInput,weightGrams}),/Weight/);
 assert.throws(()=>validatePurchase({...goldInput,ratePerGram:1000000001}),/too large/);
 assert.equal(validatePurchase({...goldInput,weightGrams:100000,ratePerGram:10000,gstPercent:0}).totalPaid,1000000000);
});

test('gold purchase create edit and delete persist through mocked API',async()=>{
 const {saveUserData,fetchUserData,DEFAULT_USER_DATA}=await import('./cloud-data.js');
 let stored=structuredClone(DEFAULT_USER_DATA);
 const mock=async(url,options)=>{
   if(options?.method==='PUT') stored=JSON.parse(options.body);
   return {ok:true,json:async()=>({...structuredClone(stored),userId:'alice',revision:'saved'})};
 };
 const original=validatePurchase({...goldInput,id:'gold-persist'});
 for(const purchases of [[original],[validatePurchase({...original,weightGrams:2})],[]]){
   await saveUserData('https://api.example','token',{...DEFAULT_USER_DATA,purchases},mock);
   assert.deepEqual((await fetchUserData('https://api.example','token',mock)).purchases,purchases);
 }
});

 test('monthly accumulation retains milligram precision', () => {
 const rows = [{metal:'gold',date:'2026-12-01',weightGrams:0.001},{metal:'gold',date:'2026-12-02',weightGrams:0.002}];
 assert.equal(getMonthlyProgress(rows,'2026-12').gold.grams,0.003);
 });

const silverInput={date:'2026-12-01',metal:'silver',purity:'999',weightGrams:100,ratePerGram:180};
test('silver invoice edit preserves identity and gold isolation',async()=>{
 const {applyPurchaseOperation}=await import('./cloud-data.js');
 const gold=validatePurchase({...goldInput,id:'g'});
 const silver=validatePurchase({...silverInput,id:'s'});
 assert.equal(silver.totalPaid,18540);
 const edited=validatePurchase({...silver,weightGrams:200,makingCharges:100});
 assert.equal(edited.totalPaid,37183);
 let rows=applyPurchaseOperation([gold],{upsert:silver});
 rows=applyPurchaseOperation(rows,{upsert:edited});
 assert.equal(getMonthlyProgress(rows,'2026-12').silver.percent,100);
 assert.deepEqual(applyPurchaseOperation(rows,{deleteId:'s'}),[gold]);
});
test('silver validation rejects invalid invoice and preserves weight boundaries',()=>{
 for(const weightGrams of [0,-1,0.0001,100001,0.0011]) assert.throws(()=>validatePurchase({...silverInput,weightGrams}),/Weight/);
 for(const ratePerGram of [0,-1,Infinity]) assert.throws(()=>validatePurchase({...silverInput,ratePerGram}),/Rate/);
 assert.throws(()=>validatePurchase({...silverInput,gstPercent:101}),/GST/);
 assert.throws(()=>validatePurchase({...silverInput,makingCharges:-1}),/Making/);
 assert.equal(validatePurchase({...silverInput,weightGrams:0.001}).weightGrams,0.001);
 assert.equal(validatePurchase({...silverInput,weightGrams:100000}).weightGrams,100000);
});
