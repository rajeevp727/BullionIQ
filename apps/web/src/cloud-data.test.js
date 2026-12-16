import test from 'node:test';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { DEFAULT_USER_DATA, fetchUserData, loadLocalUserData, mergeUserData, normalizeUserData, saveAccountUserData, saveLocalUserData, saveUserData } from './cloud-data.js';

const purchase = (id, date = '2026-11-01') => ({ id, date, metal: 'gold', weightGrams: 1, totalPaid: 100 });

test('normalizes targets and profile fields with safe defaults', () => {
  assert.deepEqual(normalizeUserData({ targets: { gold: -1, silver: 250 }, profile: { name: ' A '.repeat(70), dob: 'bad' } }).targets, { gold: 2, silver: 250 });
  assert.equal(normalizeUserData({ profile: { name: '  Raja  ', dob: '2026-01-02' } }).profile.name, 'Raja');
});

test('merges local purchases into cloud data without duplicate ids', () => {
  const remote = { ...DEFAULT_USER_DATA, targets: { gold: 3, silver: 300 }, purchases: [purchase('same'), purchase('remote')] };
  const local = { ...DEFAULT_USER_DATA, purchases: [{ ...purchase('same'), totalPaid: 120 }, purchase('local')] };
  const merged = mergeUserData(remote, local);
  assert.equal(merged.purchases.length, 3);
  assert.equal(merged.purchases.find(p => p.id === 'same').totalPaid, 120);
  assert.deepEqual(merged.targets, { gold: 3, silver: 300 });
});

test('loads legacy purchase ledger and persists unified local backup', () => {
  const values = new Map([['bullioniq:purchases:v1', JSON.stringify([purchase('legacy')])]]);
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  const data = loadLocalUserData(storage);
  assert.equal(data.purchases[0].id, 'legacy');
  saveLocalUserData(data, storage);
  assert.equal(JSON.parse(values.get('bullioniq:user-data:v1')).purchases.length, 1);
});

test('cloud requests require bearer token and send user data', async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    return { ok: true, json: async () => ({ ...DEFAULT_USER_DATA, userId:'a', revision:'r1' }) };
  };
  await fetchUserData('https://api.example/', 'token', fetchImpl);
  assert.equal(request.url, 'https://api.example/api/me/data');
  assert.equal(request.options.headers.Authorization, 'Bearer token');
  await saveUserData('https://api.example', 'token', { ...DEFAULT_USER_DATA, purchases: [purchase('p1')] }, fetchImpl);
  assert.equal(request.options.method, 'PUT');
  assert.equal(JSON.parse(request.options.body).purchases.length, 1);
});


function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key)
  };
}

const accountPurchase = (id, metal = 'gold') => ({
  id, date: '2026-11-28', metal, purity: '999', weightGrams: 1,
  totalPaid: 10000, ratePerGram: 10000, landedRatePerGram: 10000
});

test('account local data is isolated between two authenticated users', async () => {
  const { loadAccountUserData, saveAccountUserData } = await import('./cloud-data.js');
  const storage = memoryStorage();
  saveAccountUserData('user-a', { ...DEFAULT_USER_DATA, purchases: [accountPurchase('a-purchase')] }, storage);
  saveAccountUserData('user-b', { ...DEFAULT_USER_DATA, purchases: [accountPurchase('b-purchase', 'silver')] }, storage);

  assert.deepEqual(loadAccountUserData('user-a', storage).purchases.map(x => x.id), ['a-purchase']);
  assert.deepEqual(loadAccountUserData('user-b', storage).purchases.map(x => x.id), ['b-purchase']);
  assert.deepEqual(loadAccountUserData('user-c', storage).purchases, []);
});

test('legacy browser data migrates once and is never copied to a second account', async () => {
  const { migrateLegacyUserDataOnce } = await import('./cloud-data.js');
  const storage = memoryStorage();
  saveLocalUserData({ ...DEFAULT_USER_DATA, purchases: [accountPurchase('legacy')] }, storage);

  const first = migrateLegacyUserDataOnce('first-user', storage);
  const second = migrateLegacyUserDataOnce('second-user', storage);

  assert.deepEqual(first.purchases.map(x => x.id), ['legacy']);
  assert.deepEqual(second.purchases, []);
});

test('cloud merge uses only the selected account local records', async () => {
  const { loadAccountUserData, saveAccountUserData } = await import('./cloud-data.js');
  const storage = memoryStorage();
  saveAccountUserData('user-a', { ...DEFAULT_USER_DATA, purchases: [accountPurchase('a-local')] }, storage);
  saveAccountUserData('user-b', { ...DEFAULT_USER_DATA, purchases: [accountPurchase('b-local')] }, storage);

  const userB = mergeUserData(
    { ...DEFAULT_USER_DATA, purchases: [accountPurchase('b-cloud', 'silver')] },
    loadAccountUserData('user-b', storage)
  );

  assert.deepEqual(userB.purchases.map(x => x.id).sort(), ['b-cloud', 'b-local']);
  assert.equal(userB.purchases.some(x => x.id.startsWith('a-')), false);
});


test('normalized and persisted browser user data never contains auth tokens', () => {
  const storage = memoryStorage();
  const sensitiveInput = {
    ...DEFAULT_USER_DATA,
    accessToken: 'access-secret',
    refreshToken: 'refresh-secret',
    profile: { name: 'Raja', dob: '' },
    purchases: [accountPurchase('safe-purchase')]
  };
  const normalized = normalizeUserData(sensitiveInput);
  assert.equal('accessToken' in normalized, false);
  assert.equal('refreshToken' in normalized, false);

  saveAccountUserData('user-a', sensitiveInput, storage);
  const persisted = [...storage.values.values()].join('\n');
  assert.equal(persisted.includes('access-secret'), false);
  assert.equal(persisted.includes('refresh-secret'), false);
  assert.equal(loadLocalUserData(storage).profile.name, '');
});

test('auth session stays in React component memory and OAuth callback query is cleaned', async () => {
  const source = await readFile(new URL('./App.jsx', import.meta.url), 'utf8');
  assert.match(source, /const \[authSession, setAuthSession\] = useState\(null\)/);
  assert.match(source, /window\.history\.replaceState/);
  // Only the non-secret one-use initiation marker may touch sessionStorage.
  assert.match(source, /recordOAuthIntent\(window\.sessionStorage, redirectUri\)/);
  const withoutIntent = source
    .replaceAll('recordOAuthIntent(window.sessionStorage, redirectUri)', 'recordOAuthIntent(markerStorage, redirectUri)')
    .replaceAll('consumeOAuthIntent(window.sessionStorage, redirectUri)', 'consumeOAuthIntent(markerStorage, redirectUri)')
    .replaceAll('consumeOAuthIntent(window.sessionStorage, window.location.origin + window.location.pathname)', 'consumeOAuthIntent(markerStorage, window.location.origin + window.location.pathname)');
  assert.doesNotMatch(withoutIntent, /localStorage|sessionStorage/);
});

test('profile persists across account reloads and updates without leaking to another account', async () => {
 const {loadAccountUserData}=await import('./cloud-data.js');
 const storage=memoryStorage();
 const profile={name:'  Test User  ',dob:'2000-02-29'};
 saveAccountUserData('a',{...DEFAULT_USER_DATA,profile},storage);
 assert.deepEqual(loadAccountUserData('a',storage).profile,{name:'Test User',dob:'2000-02-29'});
 assert.deepEqual(loadAccountUserData('b',storage).profile,DEFAULT_USER_DATA.profile);
 saveAccountUserData('a',{...DEFAULT_USER_DATA,profile:{name:'Updated',dob:''}},storage);
 assert.deepEqual(loadAccountUserData('a',storage).profile,{name:'Updated',dob:''});
});
test('profile normalization rejects invalid types and dates and enforces name boundary',()=>{
 for(const dob of ['2026-02-29','2026-04-31','0000-01-01',{},null,123]){
 assert.equal(normalizeUserData({profile:{dob}}).profile.dob,'');
 }
 assert.deepEqual(normalizeUserData(null).profile,DEFAULT_USER_DATA.profile);
 assert.equal(normalizeUserData({profile:{name:{}}}).profile.name,'');
 assert.equal(normalizeUserData({profile:{name:'x'.repeat(101)}}).profile.name.length,100);
 assert.equal(normalizeUserData({profile:{dob:'2000-02-29'}}).profile.dob,'2000-02-29');
});
test('profile cloud roundtrip sends normalized data and rejects unauthorized access',async()=>{
 const profile={name:'Test User',dob:'2000-02-29'};
 let stored;
 const mock=async(url,options)=>{
 if(options.method==='PUT') stored=JSON.parse(options.body);
 return {ok:true,json:async()=>({...stored,userId:'a',revision:'r1'})};
 };
 await saveUserData('https://api.example','token',{...DEFAULT_USER_DATA,profile},mock);
 assert.deepEqual((await fetchUserData('https://api.example','token',mock)).profile,profile);
 await assert.rejects(fetchUserData('https://api.example','token',async()=>({ok:false,status:401})),/session expired/);
 await assert.rejects(saveUserData('https://api.example','',{profile},mock),/Sign in/);
});

test('monthly targets preserve zero, fractions and maximum',async()=>{
 const {loadAccountUserData}=await import('./cloud-data.js');
 const storage=memoryStorage();
 for(const targets of [{gold:0,silver:100000},{gold:2.5,silver:200.1}]){
 saveAccountUserData('a',{...DEFAULT_USER_DATA,targets},storage);
 assert.deepEqual(loadAccountUserData('a',storage).targets,targets);
 }
 assert.deepEqual(loadAccountUserData('b',storage).targets,DEFAULT_USER_DATA.targets);
});
test('invalid monthly targets fall back independently',()=>{
 for(const value of [null,true,'5',{},[],NaN,Infinity,-1,100001]){
 assert.deepEqual(normalizeUserData({targets:{gold:value,silver:300}}).targets,{gold:2,silver:300});
 }
});

test('pending target reset survives failed cloud save and remains account scoped',async()=>{
 const {hasPendingTargets,setPendingTargets,loadAccountUserData}=await import('./cloud-data.js');
 const storage=memoryStorage();
 const remote={...DEFAULT_USER_DATA,targets:{gold:5,silver:500}};
 saveAccountUserData('a',DEFAULT_USER_DATA,storage);
 setPendingTargets('a',true,storage);
 await assert.rejects(saveUserData('https://api.example','token',DEFAULT_USER_DATA,async()=>({ok:false,json:async()=>({message:'Unavailable'})})),/Unavailable/);
 assert.equal(hasPendingTargets('a',storage),true);
 assert.equal(hasPendingTargets('b',storage),false);
 assert.deepEqual(mergeUserData(remote,loadAccountUserData('a',storage),{pendingTargets:hasPendingTargets('a',storage)}).targets,DEFAULT_USER_DATA.targets);
 setPendingTargets('a',false,storage);
 assert.deepEqual(mergeUserData(remote,loadAccountUserData('a',storage),{pendingTargets:hasPendingTargets('a',storage)}).targets,remote.targets);
});

test('synced stale non-default targets never overwrite cloud targets',()=>{
 const local={...DEFAULT_USER_DATA,targets:{gold:5,silver:500}};
 assert.deepEqual(mergeUserData(DEFAULT_USER_DATA,local).targets,DEFAULT_USER_DATA.targets);
 assert.deepEqual(mergeUserData(DEFAULT_USER_DATA,local,{pendingTargets:true}).targets,local.targets);
});
test('legacy target migration marks edits pending and preserves existing account',async()=>{
 const {migrateLegacyUserDataOnce,hasPendingTargets}=await import('./cloud-data.js');
 const storage=memoryStorage();
 const legacy={...DEFAULT_USER_DATA,targets:{gold:5,silver:500}};
 saveLocalUserData(legacy,storage);
 assert.deepEqual(migrateLegacyUserDataOnce('a',storage).targets,legacy.targets);
 assert.equal(hasPendingTargets('a',storage),true);
 const existing=memoryStorage();
 saveLocalUserData(legacy,existing);
 saveAccountUserData('a',DEFAULT_USER_DATA,existing);
 assert.deepEqual(migrateLegacyUserDataOnce('a',existing).targets,DEFAULT_USER_DATA.targets);
});

test('pending purchase deletion survives failed save and preserves unrelated remote purchases',async()=>{
 const {recordPurchaseDeletions,loadDeletedPurchaseIds,acknowledgePurchaseDeletions}=await import('./cloud-data.js');
 const storage=memoryStorage();
 const a={id:'deleted',metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:10000};
 const b={...a,id:'other'};
 recordPurchaseDeletions('a',[a],[],storage);
 const remote={...DEFAULT_USER_DATA,purchases:[a,b]};
 const merged=mergeUserData(remote,DEFAULT_USER_DATA,{deletedPurchaseIds:loadDeletedPurchaseIds('a',storage)});
 assert.deepEqual(merged.purchases,[b]);
 await assert.rejects(saveUserData('https://api.example','token',merged,async()=>({ok:false,json:async()=>({message:'Unavailable'})})),/Unavailable/);
 assert.deepEqual(loadDeletedPurchaseIds('a',storage),['deleted']);
 assert.deepEqual(loadDeletedPurchaseIds('b',storage),[]);
 recordPurchaseDeletions('a',[b],[],storage);
 acknowledgePurchaseDeletions('a',['deleted'],storage);
 assert.deepEqual(loadDeletedPurchaseIds('a',storage),['other']);
});

test('account sync queue serializes writes, isolates accounts and recovers after failure',async()=>{
 const {createAccountSyncQueue}=await import('./cloud-data.js');
 const enqueue=createAccountSyncQueue();
 const events=[];
 let release;
 const gate=new Promise(resolve=>{release=resolve;});
 const first=enqueue('a',async()=>{events.push('first-start');await gate;events.push('first-end');throw new Error('offline');});
 const failure=assert.rejects(first,/offline/);
 const second=enqueue('a',async()=>{events.push('second');return 42;});
 await enqueue('b',async()=>{events.push('other-account');});
 assert.deepEqual(events,['first-start','other-account']);
 release();
 await failure;
 assert.equal(await second,42);
 assert.deepEqual(events,['first-start','other-account','first-end','second']);
});

test('dashboard guards asynchronous publications and clears private state before remote logout',async()=>{
 const {readFile}=await import('node:fs/promises');
 const source=await readFile(new URL('./App.jsx',import.meta.url),'utf8');
 const logout=source.slice(source.indexOf('async function signOut()'),source.indexOf('async function loadData()'));
 assert.ok(logout.indexOf('activeSessionRef.current = null')>=0);
 assert.ok(logout.indexOf('setUserData(DEFAULT_USER_DATA)')<logout.indexOf('await logoutAuthSession'));
 assert.ok(logout.indexOf('setUserData(DEFAULT_USER_DATA)')>=0);
 assert.equal((source.match(/if \(activeSessionRef.current === session\) setUserData\(data\)/g)||[]).length,2);
});

test('purchase reconciliation preserves unrelated additions and edits and does not resurrect unchanged deleted records',async()=>{
 const {applyPurchaseChanges}=await import('./cloud-data.js');
 const a={id:'a',date:'2026-12-01',weightGrams:1};
 const b={...a,id:'b'};
 const c={...a,id:'c'};
 assert.deepEqual(applyPurchaseChanges([a],[{...a,weightGrams:2}],[a,b]),[{...a,weightGrams:2},b]);
 assert.deepEqual(applyPurchaseChanges([a],[],[a,b]),[b]);
 assert.deepEqual(applyPurchaseChanges([a],[a,c],[b]),[b,c]);
 assert.deepEqual(applyPurchaseChanges([a],[a,c],[{...a,weightGrams:3}]),[{...a,weightGrams:3},c]);
});

test('cloud reconciliation excludes acknowledged cached records but preserves pending offline edits',async()=>{
 const {loadPendingPurchaseIds,recordPendingPurchases,acknowledgePendingPurchases}=await import('./cloud-data.js');
 const storage=memoryStorage();
 const a={id:'a',metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100};
 const b={...a,id:'b'};
 saveAccountUserData('a',{...DEFAULT_USER_DATA,purchases:[a,b]},storage);
 acknowledgePendingPurchases('a',['a','b'],storage);
 const edited={...b,weightGrams:2};
 recordPendingPurchases('a',[a,b],[a,edited],storage);
 const pending=loadPendingPurchaseIds('a',storage);
 assert.deepEqual(pending,['b']);
 assert.deepEqual(mergeUserData(DEFAULT_USER_DATA,{...DEFAULT_USER_DATA,purchases:[a,edited]},{pendingPurchaseIds:pending}).purchases,[edited]);
 assert.deepEqual(loadPendingPurchaseIds('other',storage),[]);
 acknowledgePendingPurchases('a',pending,storage);
 assert.deepEqual(loadPendingPurchaseIds('a',storage),[]);
});

test('conditional save retries with fresh revision and preserves remote additions',async()=>{
 const {reconcileAndSave}=await import('./cloud-data.js');
 const a={id:'a',metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100};
 const b={...a,id:'b'};
 let reads=0,writes=0;
 const mock=async(url,options)=>{
  if(options.method!=='PUT'){reads++;return new Response(JSON.stringify({...DEFAULT_USER_DATA,userId:'a',revision:'r'+reads,purchases:reads===1?[]:[b]}));}
  const body=JSON.parse(options.body);writes++;
  assert.equal(body.revision,'r'+reads);
  if(writes===1)return new Response('{}',{status:409});
  assert.deepEqual(body.purchases,[b,a]);
  return new Response(JSON.stringify({...body,userId:'a',revision:'saved'}));
 };
 const result=await reconcileAndSave('https://example.test','token',{...DEFAULT_USER_DATA,purchases:[a]},{pendingPurchaseIds:['a']},mock);
 assert.equal(result.purchases.length,2);assert.equal(writes,2);
});
test('conditional save stops after three conflicts and does not retry unauthorized writes',async()=>{
 const {reconcileAndSave}=await import('./cloud-data.js');
 for(const status of [409,401]){
  let writes=0;
  const mock=async(url,options)=>options.method==='PUT'?(writes++,new Response('{}',{status})):new Response(JSON.stringify({...DEFAULT_USER_DATA,userId:'a',revision:'r1'}));
  await assert.rejects(reconcileAndSave('https://example.test','token',DEFAULT_USER_DATA,{},mock),error=>error.status===status);
  assert.equal(writes,status===409?3:1);
 }
});

 test('rapid queued add edit delete preserves unrelated purchases', async () => {
 const {applyPurchaseOperation,createAccountSyncQueue}=await import('./cloud-data.js');
 const enqueue=createAccountSyncQueue();
 const a={id:'a',metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100};
 const b={...a,id:'b'};
 let rows=[b];
 await Promise.all([{upsert:a},{upsert:{...a,weightGrams:2}},{deleteId:'a'}].map(op=>enqueue('account',async()=>{rows=applyPurchaseOperation(rows,op);}))); 
 assert.deepEqual(rows,[b]);
 assert.throws(()=>applyPurchaseOperation(rows,{}),/Invalid purchase operation/);
 });

test('migration merges unique legacy purchases and preserves existing collisions',async()=>{
 const {migrateLegacyUserDataOnce}=await import('./cloud-data.js');
 const storage=memoryStorage();
 saveLocalUserData({...DEFAULT_USER_DATA,purchases:[purchase('legacy'),purchase('shared')]},storage);
 const shared={...purchase('shared'),weightGrams:2};
 saveAccountUserData('a',{...DEFAULT_USER_DATA,purchases:[shared]},storage);
 const result=migrateLegacyUserDataOnce('a',storage);
 assert.equal(result.purchases.length,2);
 assert.deepEqual(result.purchases.find(p=>p.id==='shared'),shared);
 assert.deepEqual(migrateLegacyUserDataOnce('a',storage),result);
 assert.equal(migrateLegacyUserDataOnce('b',storage).purchases.length,0);
});
test('failed migration reserves ownership and can retry',async()=>{
 const {migrateLegacyUserDataOnce}=await import('./cloud-data.js');
 const storage=memoryStorage();
 saveLocalUserData({...DEFAULT_USER_DATA,purchases:[purchase('legacy')]},storage);
 const write=storage.setItem.bind(storage);
 storage.setItem=(key,value)=>{if(key==='bullioniq:user-data:v1:account:a')throw new Error('quota');write(key,value);};
 assert.throws(()=>migrateLegacyUserDataOnce('a',storage),/quota/);
 assert.equal(migrateLegacyUserDataOnce('b',storage).purchases.length,0);
 storage.setItem=write;
 assert.equal(migrateLegacyUserDataOnce('a',storage).purchases.length,1);
});

test('account transition guards clear previous data and reject stale authentication',async()=>{
 const source=await readFile(new URL('./App.jsx',import.meta.url),'utf8');
 assert.match(source,/const attempt = \+\+authAttemptRef.current/);
 assert.match(source,/if \(attempt !== authAttemptRef.current\) return;\s*setUserData\(DEFAULT_USER_DATA\)/);
 assert.match(source,/async function signOut\(\) \{\s*\+\+authAttemptRef.current/);
 assert.match(source,/if \(activeSessionRef.current !== session\) return;/);
 assert.match(source,/if \(activeSessionRef.current !== session\) throw new Error/);
});
test('account storage isolates identical purchase IDs and profile data',async()=>{
 const {loadAccountUserData}=await import('./cloud-data.js');
 const storage=memoryStorage();
 saveAccountUserData('a',{...DEFAULT_USER_DATA,profile:{name:'A'},purchases:[purchase('same')]},storage);
 saveAccountUserData('b',{...DEFAULT_USER_DATA,profile:{name:'B'},purchases:[{...purchase('same'),weightGrams:3}]},storage);
 assert.equal(loadAccountUserData('a',storage).purchases[0].weightGrams,1);
 assert.equal(loadAccountUserData('b',storage).purchases[0].weightGrams,3);
 assert.equal(loadAccountUserData('a',storage).profile.name,'A');
 assert.deepEqual(loadAccountUserData('unknown',storage),DEFAULT_USER_DATA);
});

 test('rejects incomplete, cross-account, duplicate and malformed cloud ledgers',async()=>{
 const good={...DEFAULT_USER_DATA,userId:'a',revision:'r1',purchases:[purchase('p')]};
 for(const bad of [null,{}, {...good,userId:'b'}, {...good,revision:''}, {...good,purchases:[purchase('p'),purchase('p')]}, {...good,purchases:[{...purchase('p'),weightGrams:'1'}]}, {...good,profile:null}, {...good,targets:{gold:1}}, {...good,purchases:[{...purchase('p'),date:'2026-02-30'}]}]){
 await assert.rejects(fetchUserData('https://api.example','token',async()=>({ok:true,json:async()=>bad}),'a'),/Invalid cloud data response/);
 }
 assert.equal((await fetchUserData('https://api.example','token',async()=>({ok:true,json:async()=>good}),'a')).revision,'r1');
 });
 test('rejects invalid successful save acknowledgements and avoids writing after malformed GET',async()=>{
 const {reconcileAndSave}=await import('./cloud-data.js');
 const good={...DEFAULT_USER_DATA,userId:'a',revision:'r1'};
 let writes=0;
 await assert.rejects(reconcileAndSave('https://api.example','token',DEFAULT_USER_DATA,{userId:'a'},async(url,opts)=>{if(opts.method==='PUT')writes++;return new Response('{}');}),/Invalid cloud data response/);
 assert.equal(writes,0);
 for(const bad of [{},null,{...good,userId:'b'},{...good,revision:'new'}])await assert.rejects(saveUserData('https://api.example','token',good,async()=>({ok:true,json:async()=>bad}),'a'),/Invalid cloud data response/);
 });
