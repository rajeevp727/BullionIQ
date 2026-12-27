import {test} from 'node:test';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {inspectSource,inspectBundle} from './react-only-policy.mjs';
const paths=['apps/web/src/account-json.js','apps/web/src/auth-client.js','apps/worker/src/index.js','.github/workflows/ci.yml','apps/web/public/staticwebapp.config.json',...Array.from({length:20},(_,i)=>'apps/web/src/fixture'+i+'.js')];
const sources=Object.fromEntries(paths.map(p=>[p,'export const valid=true;']));
const bundle='bullioniq-private-accounts-v1 /auth/me data/report.json';
const config={globalHeaders:{'Content-Security-Policy':"connect-src 'self' https://auth.trisend.rajeevstech.in;"}};
test('static source inventory is affirmative and rejects retired paths and private exports',()=>{
 assert.equal(inspectSource(paths,sources).status,'passed_react_only_source_policy');
 for(const path of ['apps/api/Program.cs','deploy/cloud/Dockerfile','apps/worker/src/run-alerts.js','scripts/cosmos-transfer.mjs','bullioniq-private-account.json'])assert.throws(()=>inspectSource([...paths,path],sources),/Retired backend/);
 assert.throws(()=>inspectSource(paths.slice(1),sources),/Incomplete/);
});
test('active code or workflows cannot reintroduce server API, backend SDK, or runtime',()=>{
 for(const code of ['fetch("/api/me/data")','uses: actions/setup-dotnet@v4','dotnet restore','import "@azure/cosmos"','import "./run-alerts.js"'])assert.throws(()=>inspectSource(paths,{...sources,'.github/workflows/ci.yml':code}),/Retired dependency/);
});
test('static bundle requires local account, auth and public data; rejects retired routes, private exports, and backend files',()=>{
 assert.equal(inspectBundle(bundle,config,[],2).javascriptBundles,2);
 assert.throws(()=>inspectBundle('missing',config,[],1),/Missing/);
 assert.throws(()=>inspectBundle(bundle+' /api/me/alerts',config,[],1),/Retired/);
 assert.throws(()=>inspectBundle(bundle,{...config,routes:[{route:'/api/*'}]},[],1),/Invalid static/);
 assert.throws(()=>inspectBundle(bundle,config,['bullioniq-private-cache-recovery.json'],1),/Private account/);
});

test('same-repository account-data branch must never be merged into source or published in the static build',()=>{
 for(const path of ['storage/accounts.json','storage/other.json','apps/web/public/storage/accounts.json','storage']){
   assert.throws(()=>inspectSource([...paths,path],sources),/private account file/);
   assert.throws(()=>inspectBundle(bundle,config,[path],2),/Private account/);
 }
});

test('active React source and bundle reject remote account CRUD and embedded GitHub access',()=>{
 for(const code of ['createSyncClient','/auth/account-data','https://api.github.com','VITE_BULLIONIQ_SYNC_ORIGIN']){
  assert.throws(()=>inspectSource(paths,{...sources,'apps/web/src/fixture0.js':code}),/Remote account CRUD/);
  assert.throws(()=>inspectBundle(bundle+' '+code,config,[],1),/Retired/);
 }
});
test('build configuration fails closed for an obsolete shared account origin',()=>{
 const script=new URL('../apps/web/scripts/configure-sync-build.mjs',import.meta.url);
 for(const origin of ['','https://auth.trisend.rajeevstech.in','https://example.workers.dev']){
  const result=spawnSync(process.execPath,[script.pathname],{env:{...process.env,VITE_BULLIONIQ_SYNC_ORIGIN:origin},encoding:'utf8'});
  assert.equal(result.status,origin?1:0);
  if(origin)assert.match(result.stderr,/Shared account API is disabled/);
 }
});
