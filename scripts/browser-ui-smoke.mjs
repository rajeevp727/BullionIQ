// Exercise the actual compiled UI, never a synthetic account or real login.
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { origin as httpsOrigin } from './verify-deployment.mjs';
import { historyRupeeChange } from '../apps/web/src/history-chart.js';
import { UI_GROUPS } from './repository-certification.mjs';

const live=process.argv[2]=== '--live';
const base=resolve('apps/web/dist');
const profile=await mkdtemp(join(tmpdir(),'bullioniq-ui-'));
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
let server, web, failNextHistory = false;
let historyRequests = 0, simulateOffline = false, movementFixture = false;
let child, socket, spawnError, closed;
try{
  if(live)web=httpsOrigin(process.argv[3]);
  else{
    const config=JSON.parse(await readFile(join(base,'staticwebapp.config.json'),'utf8'));
    const assets=await readdir(join(base,'assets'));
    const allowed=new Set(['index.html','offline.js','manifest.webmanifest','data/report.json','data/observations.json','icons/bullion-180.png','icons/bullion-192.png','icons/bullion-512.png',...assets.map(p=>'assets/'+p)]);
    server=createServer(async(req,res)=>{
      const p=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
      if (simulateOffline) {req.socket.destroy();return;}
      if (p === 'data/observations.json') {
        historyRequests++;
        if (failNextHistory) {
          failNextHistory = false;
          res.writeHead(503);
          res.end();
          return;
        }
      }
      if(!allowed.has(p)){res.writeHead(404);res.end();return;}
      try{
        let bytes=await readFile(join(base,p));
        if (movementFixture && p==='data/report.json') {
          const data=JSON.parse(bytes);
          const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
          const previous=new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
          const quote={date:previous,gold24:12595,gold22:11545,gold18:9446,silver:160};
          const current={date:day,gold24:12720,gold22:11540,gold18:9446,silver:157};
          bytes=Buffer.from(JSON.stringify({...data,asOfDate:day,generatedAt:new Date().toISOString(),cities:{hyderabad:current,warangal:{...quote,date:day}},
            previousCityRates:{gold:{hyderabad:quote},silver:{hyderabad:quote}}}));
        }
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
    const result=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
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
  const swipeRateCard=async(dx,dy,cancel=false)=>{
    await evaluate(`(()=>{const el=document.querySelector('.city-rate-viewport');
      window.rateGesture=(type,x,y)=>el.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:1,isPrimary:true,clientX:x,clientY:y}));
      window.rateGesture('pointerdown',160,100);window.rateGesture('pointermove',160+${dx},100+${dy});return true})()`);
    if(Math.abs(dx)>=8 && Math.abs(dx)>Math.abs(dy)*1.4){
      await waitFor('document.querySelector(".city-rate-track").classList.contains("dragging")','finger follows swipe');
      const tracked=await evaluate(`(()=>{const t=document.querySelector('.city-rate-track'),gold=document.querySelector('.city-rate-data').dataset.metal==='gold';
        const base=gold?0:-t.clientWidth,offset=gold?Math.max(-t.clientWidth,Math.min(0,${dx})):Math.min(t.clientWidth,Math.max(0,${dx}));
        return Math.abs(new DOMMatrixReadOnly(getComputedStyle(t).transform).m41-(base+offset))<2})()`);
      if(!tracked)throw Error('Rate card did not track finger position');
    }
    await evaluate(`(()=>{window.rateGesture('${cancel?'pointercancel':'pointerup'}',160+${dx},100+${dy});delete window.rateGesture;return true})()`);
    await waitFor('!document.querySelector(".city-rate-track").classList.contains("dragging")','swipe release');
  };
  const groups=[];
  for(const [width,height,mode] of [[1280,800,'desktop'],[390,844,'mobile']]){
    await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:mode==='mobile'});
    historyRequests = 0;
    failNextHistory = !live;
    await call('Page.navigate',{url:web+'/?smoke='+mode});
    await waitFor('location.search === '+JSON.stringify('?smoke='+mode)+' && document.readyState !== "loading"','fresh '+mode+' navigation');
    async function checkHeader(name) {
      const expected = ['Home','Prices'].includes(name) ? 3 : 2;
      const ok = await evaluate(`document.querySelectorAll('.workspace-nav a[href="#settings"]').length === 1 &&
        document.querySelectorAll('.workspace-nav a').length === 4 &&
        !document.querySelector('.workspace-nav a[href="#alerts"]') &&
        Boolean(document.querySelector('.header .alerts-toggle')) === ${name!=='Alerts'} &&
        Boolean(document.querySelector('.header .alerts-close .lucide-bell-off')) === ${name==='Alerts'} &&
        document.querySelectorAll('.header button, .header a').length === ${expected} &&
        !document.querySelector('.header [aria-label*="settings" i],.header .lucide-settings') &&
        document.querySelector('.header h1')?.textContent === ${JSON.stringify(name)} &&
        document.querySelector('.header .theme-toggle')?.getBoundingClientRect().width >= 44`);
      if (!ok) throw new Error('Unexpected header controls on '+name+' '+mode);
    }
    const navigate=async name=>{
      const selector=JSON.stringify(name==='Alerts'?'.header .alerts-toggle':'.workspace-nav [aria-label="'+name+'"]');
      await click(`(() => {const a=document.querySelector(${selector});if(!a)return false;a.click();return true})()`);
      await waitFor(`document.querySelector('.header h1')?.textContent===${JSON.stringify(name)}`,name+' selected');
      await checkHeader(name);
    };
    await waitFor(visible('[aria-label="Home page"]'),'overview '+mode);
    if(await evaluate('document.querySelector("#market-details, #history-details")!==null'))throw new Error('Overview contains other pages');
    if(mode==='mobile' && !await evaluate('(()=>{const bar=document.querySelector(".sidebar"), r=bar.getBoundingClientRect();return getComputedStyle(bar).position==="fixed" && r.bottom===innerHeight && r.width===innerWidth && document.documentElement.scrollWidth<=innerWidth})()'))throw new Error('Mobile bottom navigation is not fixed and full width');
    await checkHeader('Home');
    await waitFor('!document.querySelector(".header .refresh").disabled','home report '+mode);
    const homeChart='[aria-label="Home price chart and buying opportunities"]';
    await waitFor(visible(homeChart),'home trends '+mode);
    if (!live) {
      await waitFor(visible(homeChart+' button.refresh'),'home chart retry '+mode);
      if (!await evaluate(visible('.city-rates'))) throw Error('History failure hid city rates');
      await evaluate(`document.querySelector('${homeChart} button.refresh').click()`);
    }
    await waitFor(visible(homeChart+' .price-chart-card'),'home chart '+mode);
    if(!await evaluate(`(()=>{const e=document.querySelector('${homeChart}'),r=document.querySelector('.city-rates');return r.nextElementSibling===e&&e.getBoundingClientRect().top>=r.getBoundingClientRect().bottom&&e.textContent.includes('This week')&&e.textContent.includes('This month')&&e.textContent.includes('India benchmark')})()`))throw Error('Home chart placement or buying opportunity missing');
    for(const [label,range] of [['1 month','1M'],['3 months','3M'],['1 week','7D']]){
      await click(`(()=>{const b=[...document.querySelectorAll('[aria-label="Home chart range"] button')].find(b=>b.textContent===${JSON.stringify(label)});if(!b)return false;b.click();return true})()`);
      await waitFor(`document.querySelector('${homeChart} .history-change')?.getAttribute('aria-label').startsWith('${range} change')`,'home range '+range);
    }
    if(!live && historyRequests!==2)throw Error('Home history retry request count mismatch');
    await waitFor(visible(".city-rates select")+` && !document.querySelector('[aria-label="Recorded portfolio"]')`,"city panel "+mode);
    if (!await evaluate(`document.querySelectorAll(".city-rates option").length===51 && document.querySelectorAll(".city-rates optgroup").length===29 && !document.querySelector("footer,.page-link") && document.body.innerText.includes("Your bullion dashboard")`)) throw Error("Home city groups or copy mismatch");
    // Desktop and mobile share a browser profile. A manual city survives a reload.
    if(!await evaluate('document.querySelector(".city-rates select").value==='+JSON.stringify(mode==='desktop'?'hyderabad':'delhi')))
      throw Error('Default or remembered city mismatch '+mode);
    if(mode==='mobile') {
      await evaluate(`(()=>{const c=document.querySelector('.city-rates select');c.value='hyderabad';c.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      await waitFor('document.querySelector(".city-rates select").value==="hyderabad"','manual city override');
    }
    if (!live) {
      movementFixture=true;
      await evaluate('document.querySelector(".header .refresh").click(); true');
      await waitFor('document.querySelector(".city-rate-data .daily-movement")?.textContent==="▲ ₹125.00"','daily gold movements '+mode);
      if (!await evaluate(`document.querySelector('option[value="warangal"]').textContent==='Warangal (less)' && document.querySelector('option[value="hyderabad"]').textContent==='Hyderabad'`)) throw new Error('Two-city gold labels mismatch');
      if (!await evaluate(`(()=>{const items=[...document.querySelectorAll(".city-rate-data .daily-movement")];
        return items.length===3 && items[0].classList.contains("rate-up") && items[1].textContent==="▼ ₹5.00" && items[1].classList.contains("rate-down") &&
          items[2].textContent==="▲▼ ₹0.00" && getComputedStyle(items[2].children[0]).color!==getComputedStyle(items[2].children[1]).color &&
          items[2].children[0].classList.contains("rate-up") && items[2].children[1].classList.contains("rate-down") &&
          items.every(e=>e.getBoundingClientRect().top>=e.previousElementSibling.getBoundingClientRect().bottom);
      })()`)) throw new Error('Daily price indicator layout or colour mismatch '+mode);
      if(await evaluate('!!document.querySelector(".city-rate-data > .hint")'))throw Error('Rate provenance still occupies the data card');
      await swipeRateCard(0,100);
      if(!await evaluate('document.querySelector(".city-rate-data").dataset.metal==="gold"'))throw Error('Vertical swipe switched metal');
      await swipeRateCard(-24,1);
      if(!await evaluate('document.querySelector(".city-rate-data").dataset.metal==="gold"'))throw Error('Short swipe changed metal');
      await swipeRateCard(-100,5,true);
      if(!await evaluate('document.querySelector(".city-rate-data").dataset.metal==="gold"'))throw Error('Cancelled swipe changed metal');
      await swipeRateCard(-100,5);
      await waitFor('document.querySelector(".city-rate-data .daily-movement")?.textContent==="▼ ₹3.00"','daily silver movement '+mode);
      if (!await evaluate(`document.querySelector('option[value="hyderabad"]').textContent==='Hyderabad (less)' && document.querySelector('option[value="warangal"]').textContent==='Warangal'`)) throw new Error('Two-city silver labels mismatch');
      if(!await evaluate('[...document.querySelectorAll(".city-rate-data .daily-movement")].map(e=>e.textContent).join("|")==="▼ ₹3.00|▼ ₹3,000.00"')) throw new Error('Silver kilogram movement mismatch');
      await evaluate(`(()=>{const c=document.querySelector('.city-rates select');c.value='warangal';c.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      await waitFor('[...document.querySelectorAll(".city-rate-data .daily-movement")].length===2 && [...document.querySelectorAll(".city-rate-data .daily-movement")].every(el=>el.textContent==="Pending")','missing silver comparison');
      await swipeRateCard(100,5);
      await waitFor('[...document.querySelectorAll(".city-rate-data .daily-movement")].length===3 && [...document.querySelectorAll(".city-rate-data .daily-movement")].every(el=>el.textContent==="Pending")','missing gold comparison');
      await evaluate(`(()=>{const c=document.querySelector('.city-rates select');c.value='hyderabad';c.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);
      movementFixture=false;
      await evaluate('document.querySelector(".header .refresh").click();true');
      await waitFor('!document.querySelector(".header .refresh").disabled','refresh after newer snapshot '+mode);
      if(!await evaluate('document.querySelector(".city-rate-data .daily-movement")?.textContent==="▲ ₹125.00"')) throw Error('Refresh reverted newer snapshot '+mode);
      // Reload to start a new independent fixture scenario using the real report.
      await call('Page.navigate',{url:web+'/?smoke='+mode+'-restore'});
      await waitFor('location.search === '+JSON.stringify('?smoke='+mode+'-restore')+' && '+visible('.city-rates select')+' && !document.querySelector(".header .refresh").disabled','restore real market report '+mode);
    }
    await evaluate(`(()=>{const c=document.querySelector('.city-rates select'); c.value='delhi'; c.dispatchEvent(new Event('change',{bubbles:true})); document.querySelector('.city-rates button:last-child').click();return true})()`);
    await waitFor(`document.querySelector('.city-rates h2').textContent.includes('Delhi') && document.querySelector('.city-rates button:last-child').getAttribute('aria-pressed')==='true'`,'switch city and metal '+mode);
    await waitFor(visible(homeChart+' .silver-chart'),'Home uses selected metal '+mode);
    const beforePrices=historyRequests;
    await navigate('Prices');
    await waitFor(visible('#market-details')+' && '+visible('#history-details')+' && !document.querySelector(".city-rates") && '+visible('[aria-label="Select metal"]'),'prices and history '+mode);
    await waitFor(visible('.metal-grid'),'market prices loaded '+mode);
    if(await evaluate('!!document.querySelector("[aria-label=\\"Prices page\\"] .notice-icon")'))throw Error('Benchmark notice not removed');
    await waitFor(visible('.price-chart-grid'),'price charts '+mode);
    await waitFor(visible('.silver-chart')+' && document.querySelector(".metal-selector button:last-child").getAttribute("aria-pressed")==="true"','retain metal '+mode);
    const rangeSelector='[aria-label="History range"]';
    if(!await evaluate(`(()=>{const g=document.querySelector('${rangeSelector}'),chart=document.querySelector('.price-chart-card'),b=[...g.querySelectorAll('button')];return b.map(x=>x.textContent).join(',')==='1D,7D,1M,3M,6M,9M,1Y,All'&&g.getBoundingClientRect().top>=chart.getBoundingClientRect().bottom&&b.at(-1).getBoundingClientRect().right<=g.getBoundingClientRect().right+1})()`))throw Error('History range selector labels, order or layout mismatch '+mode);
    const recorded=live?null:JSON.parse(await readFile(join(base,'data/observations.json'),'utf8'));
    const reportDate=await evaluate('document.querySelector("[aria-label=\\"Prices page\\"]").dataset.reportDate');
    async function checkChange(metal,range){
      await waitFor(visible('.history-change')+' && document.querySelector(".history-change").getAttribute("aria-label").startsWith('+JSON.stringify(range+' change')+')','history change '+metal+' '+range);
      if(recorded){
        const change=historyRupeeChange(recorded,metal,range,reportDate);
        const expected=change?(change.difference>0?'▲ ':change.difference<0?'▼ ':'▲▼ ')+new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Math.abs(change.difference)):'N/A';
        if(await evaluate('document.querySelector(".history-change").textContent')!==expected)throw Error('Wrong rupee history change '+metal+' '+range);
      }
    }
    for(const range of ['1D','7D','3M','6M','9M','1Y','All','1M']){
      await click(`(()=>{const b=[...document.querySelectorAll('${rangeSelector} button')].find(b=>b.textContent===${JSON.stringify(range)});if(!b)return false;b.click();return true})()`);
      await waitFor(`document.querySelector('${rangeSelector} button[aria-pressed="true"]')?.textContent===${JSON.stringify(range)}`,'history range '+range);
      await checkChange('silver',range);
      if(range==='1D'&&!await evaluate('document.querySelectorAll(".price-chart-point").length<=1 && !document.querySelector(".price-chart-line")'))throw Error('1D rendered invented intraday data');
    }
    await click('(()=>{document.querySelector(".metal-selector button:first-child").click();return true})()');
    await waitFor(visible('.gold-chart'),'gold history change');
    await checkChange('gold','1M');
    await click('(()=>{document.querySelector(".metal-selector button:last-child").click();return true})()');
    await waitFor(visible('.silver-chart'),'restore silver history');
    if(await evaluate('!!document.querySelector(".chart-explorer")')) {
      await evaluate(`(()=>{const e=document.querySelector('.chart-explorer');e.scrollIntoView({block:'center'});e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));return true})()`);
      await waitFor('document.querySelector(".chart-explorer").getAttribute("aria-valuenow")==="1" && !!document.querySelector(".chart-tooltip")','first historical tooltip');
      const first=await evaluate('document.querySelector(".chart-tooltip").textContent');
      if(mode==='mobile'){
        await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
        const r=await evaluate(`(()=>{const r=document.querySelector('.chart-explorer').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
        const y=Math.round(r.y+r.height*.7),left=Math.round(r.x+r.width*.07),right=Math.round(r.x+r.width*.97);
        await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:left,y}]});
        await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round((left+right)/2),y}]});
        await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:right,y}]});
        await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await call('Emulation.setTouchEmulationEnabled',{enabled:false});
      } else {
        await evaluate(`(()=>{const e=document.querySelector('.chart-explorer'),r=e.getBoundingClientRect();e.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',bubbles:true,clientX:r.right-1,clientY:r.top+10}));return true})()`);
      }
      await waitFor('document.querySelector(".chart-explorer").getAttribute("aria-valuenow")===document.querySelector(".chart-explorer").getAttribute("aria-valuemax") && !!document.querySelector(".chart-tooltip")','last historical tooltip');
      if(first===await evaluate('document.querySelector(".chart-tooltip").textContent'))throw Error('Chart exploration did not change the observation');
      if(!await evaluate('document.querySelector(".chart-tooltip").textContent.includes("₹") && document.querySelector(".chart-tooltip").textContent.includes(" / g")'))throw Error('Missing tooltip rate');
    }
    await navigate('Home');
    await waitFor(visible('.city-rates select')+' && document.querySelector(".city-rates select").value==="delhi"','retain city on Home '+mode);
    await navigate('Prices');
    await waitFor(visible('.silver-chart')+' && !document.querySelector(".city-rates")','Prices stays free of duplicate city rates '+mode);
    if (!live && historyRequests !== beforePrices) throw new Error('History was unnecessarily refetched between Home and Prices');
    const snapshotDate=await evaluate(`document.querySelector('[aria-label="Prices page"]').dataset.reportDate`);
    const today=await evaluate(`(()=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const get=k=>p.find(x=>x.type===k).value;return get('year')+'-'+get('month')+'-'+get('day')})()`);
    if(snapshotDate!==today){
      await waitFor(visible('.market-historical')+' && !document.querySelector(".signal.buy")','historical report suppresses current BUY '+mode);
    }
    await navigate('Alerts');
    await waitFor(visible('[aria-label="Alerts page"]')+' && !document.querySelector("#history-details")','separate alerts '+mode);
    await click(`(() => {const b=[...document.querySelectorAll('[aria-label="Alerts page"] button')].find(b=>b.textContent.includes("Sign in / account"));if(!b)return false;b.click();return true})()`);
    await waitFor(visible('#auth-title')+' && !!document.querySelector("#auth-email") && [...document.querySelectorAll(".auth-modal button")].some(b=>b.textContent.includes("Send verification code")&&!b.disabled)','alert sign-in '+mode);
    await click('(() => {const b=document.querySelector(".auth-modal .modal-close");if(!b)return false;b.click();return true})()');
    await waitFor('!document.querySelector(".auth-modal")','sign-in closed');
    for(const origin of ['Home','Prices','Portfolio','Settings']){
      await navigate(origin);
      await navigate('Alerts');
      await click('(()=>{const close=document.querySelector(".alerts-close");if(!close)return false;close.click();return true})()');
      await waitFor(`document.querySelector('.header h1')?.textContent===${JSON.stringify(origin)}`,'close Alerts returns to '+origin+' '+mode);
      await checkHeader(origin);
    }
    await navigate('Settings');
    await waitFor(visible('[aria-label="Settings page"]')+' && '+visible('#settings-title')+` && !document.querySelector('[role="dialog"]')`,'inline settings '+mode);
    if(mode==='mobile'){
      await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
      const swipeTab=async (right,name,selector='.page-title')=>{
        const {x,y,width}=await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x,y:r.y+r.height/2,width:r.width}})()`);
        const start=Math.round(right?x+8:x+width-8),end=Math.round(right?x+width-8:x+8);
        await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y:Math.round(y)}]});
        await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round((start+end)/2),y:Math.round(y)}]});
        await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:end,y:Math.round(y)}]});
        await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await waitFor(`document.querySelector('.workspace-nav [aria-label="${name}"]')?.getAttribute('aria-current')==='page'`,'swipe to '+name);
      };
      await swipeTab(false,'Home');
      await swipeTab(true,'Settings');
      await swipeTab(true,'Portfolio');
      await swipeTab(true,'Prices');
      await swipeTab(true,'Home');
      await swipeTab(false,'Prices');
      await swipeTab(false,'Portfolio');
      await swipeTab(false,'Settings','.workspace-nav');
      await navigate('Alerts');
      await swipeTab(false,'Settings','[aria-label="Alerts page"] .primary-button');
      await navigate('Alerts');
      await swipeTab(true,'Portfolio','[aria-label="Alerts page"] .mini-panel');
      await navigate('Alerts');
      await swipeTab(false,'Settings','.workspace-nav');
      await call('Emulation.setTouchEmulationEnabled',{enabled:false});
    }
    if(!live){
      await evaluate(`(()=>{const form=document.querySelector('[aria-labelledby="settings-title"] form');const inputs=form.querySelectorAll('input');
        for(const [i,value] of [[0,'Synthetic JSON profile'],[1,'2000-02-29'],[2,'0'],[3,'225.5']]){
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(inputs[i],value);
          inputs[i].dispatchEvent(new Event('input',{bubbles:true}));
        }return true})()`);
      await click(`(()=>{document.querySelector('[aria-labelledby="settings-title"] form .primary-button').click();return true})()`);
      await waitFor(`(()=>{const d=JSON.parse(localStorage.getItem('bullioniq:user-data:v1'));return d?.profile?.name==='Synthetic JSON profile'&&d.profile.dob==='2000-02-29'&&d.targets.gold===0&&d.targets.silver===225.5})()`,'stored profile and monthly targets '+mode);
      await navigate('Home');
      await waitFor('document.querySelector(".header .subheading strong")?.textContent==="Hi Synthetic JSON profile,"','saved device profile greeting '+mode);
      await call('Page.navigate',{url:web+'/?smoke=profile-'+mode+'#home'});
      await waitFor('document.querySelector(".header .subheading strong")?.textContent==="Hi Synthetic JSON profile,"','profile greeting after reopen '+mode);
      await navigate('Settings');
      await waitFor(`(()=>{const inputs=document.querySelectorAll('[aria-labelledby="settings-title"] form input');return inputs.length===4&&inputs[0].value==='Synthetic JSON profile'&&inputs[1].value==='2000-02-29'&&inputs[2].value==='0'&&inputs[3].value==='225.5'})()`,'reloaded profile and targets from JSON '+mode);
    }
    await click('(() => {const b=document.querySelector(".theme-toggle");if(!b)return false;window.__previousTheme=document.documentElement.dataset.theme;b.click();return true})()');
    await waitFor('document.documentElement.dataset.theme!==window.__previousTheme','theme toggle '+mode);
    await click('(() => {document.querySelector(".theme-toggle").click();return true})()');
    await waitFor('document.documentElement.dataset.theme===window.__previousTheme','theme restored '+mode);
    if(await evaluate('document.querySelector("#root").innerText.includes("BullionIQ could not open")'))throw new Error('Error fallback displayed');
    groups.push(mode+' dashboard and market');
    await navigate('Portfolio');
    await waitFor(visible('.purchase-workspace .purchase-page'),'lazy purchase tracker '+mode);
    await click('(() => {const b=[...document.querySelectorAll(".purchase-workspace button")].find(b=>b.textContent.includes("Add purchase"));if(!b)return false;b.click();return true})()');
    await waitFor(visible('.purchase-form'),'purchase form '+mode);
    await navigate('Home');
    await waitFor(visible('[aria-label="Home page"]')+' && !'+visible('.purchase-workspace'),'purchase page hidden '+mode);
    await navigate('Portfolio');
    await waitFor(visible('.purchase-form'),'purchase draft retained '+mode);
    await evaluate('history.back(); true');
    await waitFor(visible('[aria-label="Home page"]'),'browser back '+mode);
    await evaluate('history.forward(); true');
    await waitFor(visible('.purchase-form'),'browser forward and retained draft '+mode);
    if(mode==='mobile' && !await evaluate('document.documentElement.scrollWidth<=innerWidth'))throw new Error('Mobile portfolio overflows viewport');
    await evaluate('location.hash = "history"; true');
    await waitFor(visible('[aria-label="Prices page"]'),'legacy history link '+mode);
    await evaluate('location.hash = "more"; true');
    await waitFor(visible('[aria-label="Settings page"]'),'legacy settings link '+mode);
    groups.push(mode+' sign-in settings and lazy purchase form');
    if(exceptions.length)throw new Error('UI runtime exception: '+exceptions[0]);
  }
  if (!live) {
    // Synthetic Android first launch: only the city identifier crosses the existing bridge.
    await evaluate('localStorage.removeItem("bullioniq.market-city"); true');
    // The native screenshot handshake is universal after unlock; withhold acknowledgement until the bridge is ready.
    const captureMock=await call('Page.addScriptToEvaluateOnNewDocument',{source:`
      Object.defineProperty(navigator,'userAgent',{value:navigator.userAgent+' BullionIQAndroid/1 BullionCapture/1 BullionBuild/8'});
      window.captureRequests=[];
      window.BullionIQFiles={postMessage:value=>window.captureRequests.push(value),onmessage:null};
      const realFetch=window.fetch.bind(window);
      window.fetch=(url,options)=>String(url).startsWith('https://api.github.com/repos/rajeevp727/BullionIQ/releases/latest')?Promise.resolve(new Response('',{status:404})):window.mockWebUpdate&&String(url).includes('bullioniq-update=')?Promise.resolve(new Response('<script type="module" src="/assets/index-FAKE1234.js"></script><link rel="stylesheet" href="/assets/index-FAKE1234.css">',{status:200})):realFetch(url,options);
    `});
    await call('Page.navigate',{url:web+'/?smoke=capture'});
    await waitFor('window.captureRequests?.some(v=>v.startsWith("capture:public:"))','public capture handshake');
    await waitFor('document.querySelector(".city-rates select")?.value==="hyderabad"','first-open Hyderabad fallback');
    await waitFor('window.captureRequests.includes("initial-city")','first-open location request');
    await evaluate('window.BullionIQFiles.onmessage({data:"market-city:warangal"}); true');
    await waitFor('document.querySelector(".city-rates select")?.value==="warangal"','automatic GPS market selection');
    await call('Page.navigate',{url:web+'/?smoke=capture-reopen'});
    await waitFor('document.querySelector(".city-rates select")?.value==="warangal"','remembered GPS city on reopen');
    await delay(6000);
    if(await evaluate('window.captureRequests.includes("initial-city")'))throw Error('Repeated first-open location request');
    await waitFor('window.captureRequests?.at(-1)?.startsWith("capture:public:")','public capture handshake after reopen');
    if(await evaluate('!!document.querySelector(".overview-targets")'))throw new Error('Private targets visible on public Android Home');
    await click('(()=>{[...document.querySelectorAll(".workspace-nav a")].find(a=>a.hash==="#portfolio").click();return true})()');
    if(await evaluate(visible('[aria-label="Portfolio page"]')))throw new Error('Portfolio rendered before bridge acknowledgement');
    await evaluate('window.BullionIQFiles.onmessage({data:window.captureRequests.at(-1)}); true');
    await waitFor(visible('[aria-label="Portfolio page"]')+' && '+visible('.overview-targets'),'capture-ready portfolio and targets');
    for(const page of ['alerts','settings','home','prices','settings']){
      await click(`(()=>{const control=${JSON.stringify(page)}==='alerts'?document.querySelector('.alerts-toggle'):[...document.querySelectorAll(".workspace-nav a")].find(a=>a.hash==="#${page}");control.click();return true})()`);
      await waitFor(visible('[aria-label="'+page[0].toUpperCase()+page.slice(1)+' page"]'),'capture-ready '+page);
      if(await evaluate('window.captureRequests.some(v=>v.startsWith("capture:private:"))'))throw Error('Unlocked route blocked screenshots');
    }
    await waitFor(visible('#settings-title'),'Android settings');
    // Test touch navigation with the native Android bridge and a previously mounted Portfolio.
    await call('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
    for(const [right,page] of [[false,'home'],[false,'prices'],[false,'portfolio'],[false,'settings'],[true,'portfolio'],[true,'prices'],[true,'home'],[true,'settings']]){
      const r=await evaluate(`(()=>{const r=document.querySelector('.workspace-nav').getBoundingClientRect();return {left:r.left,right:r.right,y:r.top+r.height/2}})()`);
      const start=Math.round(right?r.left+16:r.right-16),end=Math.round(right?r.right-16:r.left+16),y=Math.round(r.y);
      await call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:start,y}]});
      await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round((start+end)/2),y}]});
      await call('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:end,y}]});
      await call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await waitFor(visible('[aria-label="'+page[0].toUpperCase()+page.slice(1)+' page"]'),'Android swipe '+page);
    }
    await call('Emulation.setTouchEmulationEnabled',{enabled:false});
    await click(`(()=>{[...document.querySelectorAll('button')].find(b=>b.textContent==='Check for updates').click();return true})()`);
    await waitFor('document.body.innerText.includes("Web app is up to date.") && document.body.innerText.includes("No verified APK release published.")','independent web and APK version check');
    await evaluate('window.mockWebUpdate=true;true');
    await click(`(()=>{[...document.querySelectorAll('button')].find(b=>b.textContent==='Check for updates').click();return true})()`);
    await waitFor('document.body.innerText.includes("Web update available.") && [...document.querySelectorAll("button")].some(b=>b.textContent==="Apply web update")','web update action');
    await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:captureMock.identifier});
    await call('Page.navigate',{url:web+'/?smoke=postcapture'});
    await waitFor('!!navigator.serviceWorker?.controller','public cache activation');
    simulateOffline=true;
    await call('Page.navigate',{url:web+'/'});
    await waitFor(visible('.overview-summary')+' && document.body.innerText.includes("Offline snapshot")','offline dashboard');
    if(await evaluate('!!document.querySelector(".signal.buy")')) throw new Error('Offline signal shown');
  }
  if(groups.length!==UI_GROUPS.length||UI_GROUPS.some((name,i)=>name!==groups[i]))throw new Error('Incomplete UI scope');
  console.log(JSON.stringify({status:'passed_rendered_ui',groups,liveDeploymentVerified:live,liveAuthVerified:false}));
}finally{
  socket?.close();
  if(child && child.exitCode===null && !spawnError){child.kill('SIGTERM');await Promise.race([closed,delay(5000)]);}
  server?.close();
  await rm(profile,{recursive:true,force:true,maxRetries:3});
}
