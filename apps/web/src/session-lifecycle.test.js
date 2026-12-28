import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchIdle,watchSync,IDLE_MS} from './session-lifecycle.js';

function browser(){
  const handlers=new Map();
  return {document:{hidden:false},navigator:{onLine:true},
    addEventListener(name,fn){handlers.set(name,fn);},
    removeEventListener(name){handlers.delete(name);},
    emit(type,isTrusted=true){return handlers.get(type)?.({type,isTrusted});},
    setTimeout(fn,ms){this.timeout=fn;this.delay=ms;return 1;},
    clearTimeout(){this.timeout=null;},
    setInterval(fn,ms){this.interval=fn;this.period=ms;return 2;},
    clearInterval(){this.interval=null;},
    count:()=>handlers.size};
}
test('ten minute idle deadline ignores focus, background polls and synthetic inputs',()=>{
  const w=browser();let now=0,expired=0;
  watchIdle(w,()=>expired++,()=>now);
  assert.equal(w.delay,600000);
  now=IDLE_MS-1;w.emit('input',false);w.emit('focus');
  assert.equal(w.delay,1);
  now++;w.timeout();assert.equal(expired,1);assert.equal(w.count(),0);
});
test('trusted activity extends session but delayed input after sleep cannot revive it',()=>{
  const w=browser();let now=0,expired=false;
  watchIdle(w,()=>expired=true,()=>now);
  now+=500000;w.emit('keydown');assert.equal(w.delay,IDLE_MS);
  now+=IDLE_MS+1;w.emit('pointerdown');assert.ok(expired);
});
test('idle watcher cleanup prevents old account callbacks',()=>{
  const w=browser();const stop=watchIdle(w,()=>assert.fail());
  stop();assert.equal(w.count(),0);assert.equal(w.timeout,null);
});
test('offline and hidden tabs pause sync, reconnect refreshes and clears warning',async()=>{
  const w=browser();w.navigator.onLine=false;let calls=0,status;
  const stop=watchSync(w,async()=>calls++,s=>status=s,true);
  assert.match(status,/Offline/);assert.equal(w.period,30000);
  w.document.hidden=true;w.navigator.onLine=true;await w.emit('online');assert.equal(calls,0);
  w.document.hidden=false;await w.emit('visibilitychange');assert.equal(calls,1);assert.equal(status,'');
  w.navigator.onLine=false;w.emit('offline');await w.interval();assert.equal(calls,1);
  w.navigator.onLine=true;await w.emit('online');assert.equal(calls,2);
  stop();assert.equal(w.count(),0);assert.equal(w.interval,null);
});
test('refresh bursts coalesce and stale completions never update the next session',async()=>{
  const w=browser();let release,calls=0;const statuses=[];
  const stop=watchSync(w,()=>{calls++;return new Promise(r=>release=r);},s=>statuses.push(s),true);
  w.emit('focus');w.emit('online');w.interval();assert.equal(calls,1);
  release();await Promise.resolve();assert.equal(calls,2);
  stop();release();await Promise.resolve();assert.deepEqual(statuses,['']);
});
test('device-only refresh remains available without network',async()=>{
  const w=browser();w.navigator.onLine=false;let calls=0;
  const stop=watchSync(w,async()=>calls++,()=>{},false);
  await Promise.resolve();assert.equal(calls,1);assert.equal(w.period,60000);stop();
});
