import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountSyncQueue} from './cloud-data.js';
function lockManager(){
 let tail=Promise.resolve();
 return {request(name,options,fn){
  assert.equal(name,'bullioniq:private-ledger:v1');assert.equal(options.mode,'exclusive');
  const next=tail.then(fn);tail=next.catch(()=>{});return next;
 }};
}
test('independent tab queues serialize operations even across account IDs',async()=>{
 const locks=lockManager(),a=createAccountSyncQueue({locks,requireCrossTab:true}),b=createAccountSyncQueue({locks,requireCrossTab:true});
 let release,started;const gate=new Promise(r=>release=r),ready=new Promise(r=>started=r);
 const events=[];
 const first=a('alice',async()=>{events.push('first');started();await gate;events.push('finished');});
 await ready;
 const second=b('bob',async()=>{events.push('second');});
 await Promise.resolve();await Promise.resolve();
 assert.deepEqual(events,['first']);release();await Promise.all([first,second]);
 assert.deepEqual(events,['first','finished','second']);
});
test('failed locked operation releases lock for other tab',async()=>{
 const locks=lockManager(),a=createAccountSyncQueue({locks}),b=createAccountSyncQueue({locks});
 await assert.rejects(a('a',()=>{throw Error('offline');}),/offline/);
 assert.equal(await b('b',()=>42),42);
});
test('unsupported browser blocks writes without calling operation',async()=>{
 let called=false;const enqueue=createAccountSyncQueue({requireCrossTab:true});
 await assert.rejects(enqueue('a',()=>{called=true;}),/coordination is unavailable/);
 assert.equal(called,false);
});
