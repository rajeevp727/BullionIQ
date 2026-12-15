import test from 'node:test';
import assert from 'node:assert/strict';
import { previewAccountBackup, restoreAccountBackup, assertRestoreReady, sameLedger } from './backup-client.js';
import { DEFAULT_USER_DATA, saveAccountUserData, setPendingProfile, setPendingTargets, recordPendingPurchases, recordPurchaseDeletions, acknowledgePendingPurchases, syncAccountOnSignIn } from './cloud-data.js';
const purchase=id=>({id,metal:'gold',date:'2026-12-01',weightGrams:1,totalPaid:100});
const ledger=(revision, purchases=[])=>({...structuredClone(DEFAULT_USER_DATA),userId:'alice',revision,purchases});
const response=(body,status=200)=>({ok:status>=200&&status<300,status,json:async()=>body});
const base='https://api.example.test';
function storage(){const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)}}
test('preview is read-only and restore sends only the two previewed revisions',async()=>{
 const calls=[];const fetcher=async(url,opts)=>{calls.push({url,opts});return response(opts.method==='PUT'?ledger('r3',[purchase('old')]):url.endsWith('/backup')?ledger('r1',[purchase('old')]):ledger('r2'));};
 const preview=await previewAccountBackup(base,'token','alice',fetcher);
 assert.equal(preview.current.revision,'r2');assert.equal(preview.backup.revision,'r1');
 assert.equal(calls.length,2);assert.ok(calls.every(x=>x.opts.method==='GET'&&x.opts.redirect==='error'&&x.opts.cache==='no-store'));
 const restored=await restoreAccountBackup(base,'token','alice',preview,fetcher);
 assert.equal(restored.revision,'r3');assert.deepEqual(JSON.parse(calls[2].opts.body),{revision:'r2',backupRevision:'r1'});
 assert.equal(calls[2].opts.headers.Authorization,'Bearer token');
});
test('missing backup cannot be restored; conflicts and expired sessions are explicit',async()=>{
 const preview=await previewAccountBackup(base,'token','alice',async(url)=>url.endsWith('/backup')?response({},404):response(ledger('r2')));
 assert.equal(preview.backup,null);
 await assert.rejects(restoreAccountBackup(base,'token','alice',preview),/Preview/);
 const valid={current:ledger('r2'),backup:ledger('r1')};
 await assert.rejects(restoreAccountBackup(base,'token','alice',valid,async()=>response({},409)),/changed/);
 await assert.rejects(previewAccountBackup(base,'token','alice',async()=>response({},401)),/expired/);
 await assert.rejects(previewAccountBackup(base,'token','alice',async()=>response({},501)),/storage provider/);
});
test('reject insecure origins and another account or malformed ledger responses',async()=>{
 let calls=0;const fetcher=async()=>{calls++;return response(ledger('r1'));};
 await assert.rejects(previewAccountBackup('http://example.test','token','alice',fetcher),/origin/);assert.equal(calls,0);
 for(const data of [{...ledger('r1'),userId:'bob'},{...ledger('r1'),revision:''},{...ledger('r1'),purchases:[{}]}])
  await assert.rejects(previewAccountBackup(base,'token','alice',async()=>response(data)));
});
test('restore requires matching local ledger and no pending changes of any kind',()=>{
 const current=ledger('r2',[purchase('p')]);
 const clean=()=>{const s=storage();saveAccountUserData('alice',current,s);acknowledgePendingPurchases('alice',['p'],s);return s;};
 assert.doesNotThrow(()=>assertRestoreReady('alice',current,clean()));
 for(const mark of [s=>setPendingProfile('alice',true,s),s=>setPendingTargets('alice',true,s),s=>recordPendingPurchases('alice',[],[purchase('p')],s),s=>recordPurchaseDeletions('alice',[purchase('p')],[],s),s=>saveAccountUserData('alice',ledger('r2'),s)]){
  const s=clean();mark(s);assert.throws(()=>assertRestoreReady('alice',current,s),/pending changes/);
 }
 assert.equal(sameLedger(ledger('x',[purchase('a'),purchase('b')]),ledger('y',[purchase('b'),purchase('a')])),true);
});
test('clean sign-in does not overwrite the previous server backup',async()=>{
 let writes=0;const fetcher=async(_,opts)=>{if(opts.method==='PUT') writes++;return response(ledger('r2'));};
 const opts={pendingProfile:false,pendingTargets:false,pendingPurchaseIds:[],deletedPurchaseIds:[]};
 await syncAccountOnSignIn(base,'token',DEFAULT_USER_DATA,opts,fetcher);assert.equal(writes,0);
 await syncAccountOnSignIn(base,'token',DEFAULT_USER_DATA,{...opts,pendingProfile:true},fetcher);assert.equal(writes,1);
});
