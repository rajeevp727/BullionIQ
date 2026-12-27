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
test('installed mobile app has no service worker or private cache interception',async()=>{
  const main=await readFile('apps/web/src/main.jsx','utf8');
  assert.doesNotMatch(main,/serviceWorker|caches\.open/);
  const config=JSON.parse(await readFile('apps/web/public/staticwebapp.config.json','utf8'));
  assert.match(config.globalHeaders['Content-Security-Policy'],/connect-src 'self' https:\/\/auth\.trisend\.rajeevstech\.in https:\/\/api\.github\.com;/);
});
