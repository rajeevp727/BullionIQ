import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyMobileFiles } from './mobile-install-policy.mjs';
import { readFile } from 'node:fs/promises';
test('Android and iOS share the branded standalone web entry point and valid PNG assets',async()=>{
  assert.equal((await verifyMobileFiles('apps/web','apps/web/public')).status,'passed_mobile_install_assets');
});
test('mobile styling protects hardware insets and suppresses iOS small-input zoom without disabling user scaling',async()=>{
  const css=await readFile('apps/web/src/styles.css','utf8');
  const html=await readFile('apps/web/index.html','utf8');
  for(const inset of ['top','right','bottom','left'])assert(css.includes('env(safe-area-inset-'+inset+')'));
  assert.match(css,/\.modal input,.*font-size:16px/);
  assert.doesNotMatch(html,/user-scalable=no|maximum-scale=1/);
});
test('installed mobile app caches only public dashboard assets, never credentials or private requests',async()=>{
  const main=await readFile('apps/web/src/main.jsx','utf8');
  assert.ok(main.includes("serviceWorker.register('/offline.js')"));
  const script=await readFile('apps/web/public/offline.js','utf8');
  const listeners={};
  const origin='https://bullion.invalid';
  const {runInNewContext}=await import('node:vm');
  runInNewContext(script,{URL,self:{location:{origin},addEventListener:(event,callback)=>listeners[event]=callback}});
  for(const [path,options] of [['/?code=private'],['/data/report.json?token=x'],['/data/report.json',{headers:{Authorization:'Bearer fixture'}}],['/data/report.json',{method:'POST'}],['/accounts/personal.json'],['https://api.github.com/data/report.json'],['https://auth.trisend.rajeevstech.in/']]){
    listeners.fetch({request:new Request(new URL(path,origin),options),respondWith(){assert.fail('Private request intercepted');}});
  }
  const config=JSON.parse(await readFile('apps/web/public/staticwebapp.config.json','utf8'));
  assert.match(config.globalHeaders['Content-Security-Policy'],/connect-src 'self' https:\/\/auth\.trisend\.rajeevstech\.in https:\/\/api\.github\.com;/);
});
