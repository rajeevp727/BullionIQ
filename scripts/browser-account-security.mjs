// Real headless Chromium using an isolated synthetic profile; never accesses live accounts.
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const profile=await mkdtemp(join(tmpdir(),'bullioniq-browser-'));
const files=new Set(['scripts/fixtures/browser-repository.mjs','apps/web/src/repository-store.js','scripts/fixtures/browser-account-security.mjs','apps/web/src/account-json.js','apps/web/src/account-crypto.js','apps/web/src/repository-crypto.js','apps/web/src/legacy-inventory.js','apps/web/src/legacy-vault.js','apps/web/src/recovery-verification.js','apps/web/src/native-export.js','apps/web/src/purchase-ledger.js','apps/web/src/cloud-data.js','apps/web/src/cache-repair.js','apps/web/src/alert-client.js','apps/worker/src/alerts.js']);
const html='<!doctype html><html><body><pre>running</pre><script type="module" src="/scripts/fixtures/browser-account-security.mjs"></script></body></html>';
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  if(['/','/restart'].includes(path)){res.setHeader('Content-Type','text/html');res.end(html);return;}
  if(!files.has(path.slice(1))){res.writeHead(404);res.end();return;}
  try{res.setHeader('Content-Type','text/javascript');res.end(await readFile(new URL('../'+path.slice(1),import.meta.url)));}
  catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
async function run(path) {
  await rm(join(profile,'DevToolsActivePort'),{force:true});
  const child=spawn(process.env.CHROME_BIN||'chromium',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking','--user-data-dir='+profile,'--remote-debugging-port=0',origin+path],{stdio:['ignore','ignore','ignore']});
  let spawnError;
  child.on('error',error=>{spawnError=error;});
  const closed=new Promise(resolve=>child.on('close',resolve));
  let socket;
  try {
    const deadline=Date.now()+40000;
    let endpoint;
    while(Date.now()<deadline) {
      if(spawnError || child.exitCode!==null)throw spawnError||new Error('Chrome exited '+child.exitCode);
      try {
        const port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];
        const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
        endpoint=tabs.find(tab=>tab.type==='page'&&tab.url===origin+path)?.webSocketDebuggerUrl;
        if(endpoint)break;
      } catch {}
      await delay(100);
    }
    if(!endpoint)throw new Error('Chrome debugging endpoint unavailable.');
    socket=new WebSocket(endpoint);
    await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
    let sequence=0;
    const call=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++sequence;
      const listener=event=>{const message=JSON.parse(event.data);if(message.id!==id)return;clearTimeout(timer);socket.removeEventListener('message',listener);message.error?reject(new Error(message.error.message)):resolve(message.result);};
      const timer=setTimeout(()=>{socket.removeEventListener('message',listener);reject(new Error('Chrome command timeout'));},5000);
      socket.addEventListener('message',listener);
      socket.send(JSON.stringify({id,method,params}));
    });
    let report;
    while(Date.now()<deadline) {
      const response=await call('Runtime.evaluate',{expression:'document.querySelector("pre")?.textContent',returnByValue:true});
      const raw=response.result?.value;
      if(raw?.startsWith('{')){report=JSON.parse(raw);break;}
      await delay(100);
    }
    if(report?.status!=='passed')throw new Error('Browser test failed: '+JSON.stringify(report||{status:'timeout'}));
    // Explicit shutdown lets IndexedDB flush before the restart test.
    socket.send(JSON.stringify({id:++sequence,method:'Browser.close'}));
    await Promise.race([closed,delay(5000)]);
    return report.results;
  } finally {
    socket?.close();
    if(child.exitCode===null && !spawnError){child.kill('SIGTERM');await Promise.race([closed,delay(5000)]);}
  }
}

try {
  const groups=[...await run('/'),...await run('/restart')];
  if(groups.length!==29||new Set(groups).size!==29)throw new Error('Incomplete browser test scope: '+groups.length);
  console.log(JSON.stringify({status:'passed_browser_indexeddb_checks',groups,liveDeploymentVerified:false}));
} finally {
  server.close();
  await rm(profile,{recursive:true,force:true,maxRetries:3});
}
