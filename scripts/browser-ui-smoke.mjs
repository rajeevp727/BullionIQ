// Exercise the actual compiled UI, never a synthetic account or real login.
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { origin as httpsOrigin } from './verify-deployment.mjs';
import { UI_GROUPS } from './repository-certification.mjs';

const live=process.argv[2]=== '--live';
const base=resolve('apps/web/dist');
const profile=await mkdtemp(join(tmpdir(),'bullioniq-ui-'));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
let server, web;
let child, socket, spawnError, closed;
try{
  if(live)web=httpsOrigin(process.argv[3]);
  else{
    const config=JSON.parse(await readFile(join(base,'staticwebapp.config.json'),'utf8'));
    const assets=await readdir(join(base,'assets'));
    const allowed=new Set(['index.html','manifest.webmanifest','data/report.json','data/observations.json','icons/bullion-180.png','icons/bullion-192.png','icons/bullion-512.png',...assets.map(p=>'assets/'+p)]);
    server=createServer(async(req,res)=>{
      const p=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
      if(!allowed.has(p)){res.writeHead(404);res.end();return;}
      try{
        const bytes=await readFile(join(base,p));
        for(const [name,value] of Object.entries(config.globalHeaders))res.setHeader(name,value);
        res.setHeader('Content-Type',mime[extname(p)]||'application/octet-stream');
        res.end(bytes);
      }catch{res.writeHead(404);res.end();}
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    web='http://127.0.0.1:'+server.address().port;
  }
  child=spawn(process.env.CHROME_BIN||'chromium',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-first-run','--disable-background-networking','--user-data-dir='+profile,'--remote-debugging-port=0','about:blank'],{stdio:['ignore','ignore','ignore']});
  child.on('error',error=>{spawnError=error;});
  closed=new Promise(resolve=>child.on('close',resolve));
  const deadline=Date.now()+40000;
  let endpoint;
  while(Date.now()<deadline){
    if(spawnError||child.exitCode!==null)throw spawnError||new Error('Chrome exited');
    try{
      const port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];
      const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
      endpoint=tabs.find(tab=>tab.type==='page')?.webSocketDebuggerUrl;
      if(endpoint)break;
    }catch{}
    await delay(100);
  }
  if(!endpoint)throw new Error('Chrome debugging endpoint unavailable');
  socket=new WebSocket(endpoint);
  await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});
  let sequence=0;
  const exceptions=[];
  socket.addEventListener('message',event=>{
    const msg=JSON.parse(event.data);
    if(msg.method==='Runtime.exceptionThrown')exceptions.push(msg.params.exceptionDetails.exception?.description?.split('\n')[0]||msg.params.exceptionDetails.text);
  });
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++sequence;
    const listener=event=>{const message=JSON.parse(event.data);if(message.id!==id)return;clearTimeout(timer);socket.removeEventListener('message',listener);message.error?reject(new Error(message.error.message)):resolve(message.result);};
    const timer=setTimeout(()=>{socket.removeEventListener('message',listener);reject(new Error('Chrome command timeout'));},10000);
    socket.addEventListener('message',listener);
    socket.send(JSON.stringify({id,method,params}));
  });
  await call('Runtime.enable');
  await call('Page.enable');
  const evaluate=async expression=>{
    const result=await call('Runtime.evaluate',{expression,returnByValue:true});
    if(result.exceptionDetails)throw new Error('Test expression failed');
    return result.result.value;
  };
  async function waitFor(expression,label){
    const end=Date.now()+25000;
    while(Date.now()<end){
      if(exceptions.length)throw new Error('UI runtime exception: '+exceptions[0]);
      if(await evaluate(expression))return;
      await delay(150);
    }
    throw new Error('UI did not render: '+label);
  }
  const visible=selector=>`(() => {const e=document.querySelector(${JSON.stringify(selector)});return !!e && e.getBoundingClientRect().width>0 && e.getBoundingClientRect().height>0 && getComputedStyle(e).visibility!=='hidden'})()`;
  const click=async expression=>{if(!await evaluate(expression))throw new Error('Expected UI control unavailable');};
  const groups=[];
  for(const [width,height,mode] of [[1280,800,'desktop'],[390,844,'mobile']]){
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:mode==='mobile'});
    await call('Page.navigate',{url:web+'/?smoke='+mode});
    await waitFor('location.search === '+JSON.stringify('?smoke='+mode)+' && document.readyState !== "loading"','fresh '+mode+' navigation');
    const navigate=async name=>{
      const selector=JSON.stringify('.workspace-nav [aria-label="'+name+'"]');
      await click(`(() => {const a=document.querySelector(${selector});if(!a)return false;a.click();return true})()`);
      await waitFor(`document.querySelector(${selector})?.getAttribute('aria-current')==='page'`,name+' selected');
    };
    await waitFor(visible('[aria-label="Overview page"]'),'overview '+mode);
    if(await evaluate('document.querySelector("#market-details, #history-details")!==null'))throw new Error('Overview contains other pages');
    if(mode==='mobile' && !await evaluate('(()=>{const bar=document.querySelector(".sidebar"), r=bar.getBoundingClientRect();return getComputedStyle(bar).position==="fixed" && r.bottom===innerHeight && r.width===innerWidth && document.documentElement.scrollWidth<=innerWidth})()'))throw new Error('Mobile bottom navigation is not fixed and full width');
    await navigate('Market analysis');
    await waitFor(visible('#market-details')+' && !document.querySelector("#history-details")','separate market '+mode);
    await navigate('Price history');
    await waitFor(visible('#history-details')+' && !document.querySelector(".metal-grid")','separate history '+mode);
    await navigate('More');
    await waitFor(visible('.more-page'),'more page '+mode);
    if(await evaluate('document.querySelector("#root").innerText.includes("BullionIQ could not open")'))throw new Error('Error fallback displayed');
    groups.push(mode+' dashboard and market');
    await click('(() => {const b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Sign in / account"));if(!b)return false;b.click();return true})()');
    await waitFor(visible('#auth-title')+' && !!document.querySelector("#auth-email") && [...document.querySelectorAll(".auth-modal button")].some(b=>b.textContent.includes("Send verification code")&&!b.disabled)','sign-in UI '+mode);
    await click('(() => {const b=document.querySelector(".auth-modal .modal-close");if(!b)return false;b.click();return true})()');
    await waitFor('!document.querySelector(".auth-modal")','sign-in closed');
    await click('(() => {const b=[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Open settings");if(!b)return false;b.click();return true})()');
    await waitFor(visible('#settings-title'),'settings '+mode);
    await click('(() => {const b=document.querySelector(".modal-close");if(!b)return false;b.click();return true})()');
    await waitFor('!document.querySelector("#settings-title")','settings closed');
    await navigate('Purchase tracker');
    await waitFor(visible('.purchase-workspace .purchase-page'),'lazy purchase tracker '+mode);
    await click('(() => {const b=[...document.querySelectorAll(".purchase-workspace button")].find(b=>b.textContent.includes("Add purchase"));if(!b)return false;b.click();return true})()');
    await waitFor(visible('.purchase-form'),'purchase form '+mode);
    await navigate('Overview');
    await waitFor(visible('[aria-label="Overview page"]')+' && !'+visible('.purchase-workspace'),'purchase page hidden '+mode);
    await navigate('Purchase tracker');
    await waitFor(visible('.purchase-form'),'purchase draft retained '+mode);
    groups.push(mode+' sign-in settings and lazy purchase form');
    if(exceptions.length)throw new Error('UI runtime exception: '+exceptions[0]);
  }
  if(groups.length!==UI_GROUPS.length||UI_GROUPS.some((name,i)=>name!==groups[i]))throw new Error('Incomplete UI scope');
  console.log(JSON.stringify({status:'passed_rendered_ui',groups,liveDeploymentVerified:live,liveAuthVerified:false}));
}finally{
  socket?.close();
  if(child && child.exitCode===null && !spawnError){child.kill('SIGTERM');await Promise.race([closed,delay(5000)]);}
  server?.close();
  await rm(profile,{recursive:true,force:true,maxRetries:3});
}
