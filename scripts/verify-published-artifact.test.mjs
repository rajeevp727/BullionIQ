import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyPublishedArtifact } from './verify-published-artifact.mjs';
const origin='https://example.invalid';
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'bullion-public-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 for(const p of ['data','icons','assets'])await mkdir(join(dir,p));
 for(const path of ['index.html','manifest.webmanifest','data/report.json','data/observations.json','icons/bullion-180.png','icons/bullion-192.png','icons/bullion-512.png','assets/index.js'])await writeFile(join(dir,path),path);
 const request=async url=>{const path=new URL(url).pathname.slice(1)||'index.html';return new Response(await readFile(join(dir,path)),{headers:{'content-type':path.endsWith('.json')?'application/json':'text/html','content-security-policy':"connect-src 'self' https://auth.trisend.rajeevstech.in;",'x-frame-options':'DENY','x-content-type-options':'nosniff'}})};
 return {dir,request};
}
test('publication requires exact current HTML, data, mobile icons and bundled assets',async t=>{
 const {dir,request}=await fixture(t);
 const result=await verifyPublishedArtifact(origin,dir,request);
 assert.equal(result.length,11);assert(result.every(c=>c.passed));
});
test('placeholder and stale public data cannot pass exact publication check',async t=>{
 const {dir,request}=await fixture(t);
 const result=await verifyPublishedArtifact(origin,dir,url=>url.endsWith('/')||url.endsWith('/report.json')?new Response('placeholder',{headers:{'content-type':'application/json'}}):request(url));
 assert.equal(result.find(c=>c.name==='exact index.html').passed,false);
 assert.equal(result.find(c=>c.name==='exact data/report.json').passed,false);
});
test('deployment workflow uploads only checked prebuilt files without PR publication',async()=>{
 const workflow=await readFile('.github/workflows/azure-static-web-apps-zealous-glacier-0da209200.yml','utf8');
 const ci=await readFile('.github/workflows/ci.yml','utf8');
 const daily=await readFile('.github/workflows/daily-bullion.yml','utf8');
 assert.match(workflow,/workflow_call:/);assert.doesNotMatch(workflow,/pull_request:|repo_token:/);
 assert.match(workflow,/app_location: apps\/web\/dist\s+api_location: ""\s+output_location: ""\s+skip_app_build: true\s+skip_api_build: true/);
 assert.match(ci,/deploy-production:\s+needs: \[repository-certification\]\s+if: github.event_name == 'push'/);
 assert.match(daily,/market_commit: \$\{\{ steps.persist.outputs.commit \}\}/);
 assert.match(daily,/git push origin HEAD:main\s+echo "commit=/);
});
