import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,rm,readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyPublishedArtifact } from './verify-published-artifact.mjs';
const origin='https://example.invalid';
const config=JSON.parse(await readFile(new URL('../apps/web/public/staticwebapp.config.json',import.meta.url),'utf8'));
async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'bullion-public-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 for(const p of ['data','icons','assets'])await mkdir(join(dir,p));
 for(const path of ['index.html','offline.js','manifest.webmanifest','data/report.json','data/observations.json','icons/bullion-180.png','icons/bullion-192.png','icons/bullion-512.png','assets/index.js'])await writeFile(join(dir,path),path);
 await writeFile(join(dir,'staticwebapp.config.json'),JSON.stringify(config));
 const request=async url=>{const path=new URL(url).pathname.slice(1)||'index.html';return new Response(await readFile(join(dir,path)),{headers:{'content-type':path.endsWith('.json')?'application/json':'text/html',...config.globalHeaders}})};
 return {dir,request};
}
test('publication requires exact current HTML, data, mobile icons and bundled assets',async t=>{
 const {dir,request}=await fixture(t);
 const result=await verifyPublishedArtifact(origin,dir,request);
 assert.equal(result.length,12);assert(result.every(c=>c.passed));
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
 const guard = "github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && inputs.publish_production == true";
 const jobGuard = (source, job) => source.match(new RegExp('^  '+job+':\\n(?:    [^\\n]*\\n)*?    if: ([^\\n]+)', 'm'))?.[1];
 assert.equal(jobGuard(ci,'deploy-production'),guard+" && needs.repository-certification.outputs.publish_approved == 'true' && needs.repository-certification.outputs.artifact_sha256 != ''");
 assert.match(ci,/publish_approved: \$\{\{ steps.certify_repository.outputs.publish_approved \}\}/);
 assert.match(workflow,/node scripts\/release-artifact-policy\.mjs/);
 assert.match(ci,/expected_artifact_sha256: \$\{\{ needs.repository-certification.outputs.artifact_sha256 \}\}/);
 assert.match(workflow,/BULLIONIQ_EXPECTED_ARTIFACT_SHA256: \$\{\{ inputs.expected_artifact_sha256 \}\}/);
 assert.match(workflow,/node scripts\/browser-account-security\.mjs/);
 assert.ok(workflow.indexOf('node scripts/browser-account-security.mjs')<workflow.indexOf('Deploy prebuilt static files'));
 assert.equal(jobGuard(workflow,'publish'),guard);
 assert.equal(jobGuard(daily,'publish-collected-data'),guard+" && needs.collect-and-analyse.outputs.market_commit != ''");
 // Both callers explicitly forward the boolean; all three inputs default to false.
 for(const caller of [ci,daily]) {
   assert.match(caller,/workflow_dispatch:\s+inputs:\s+publish_production:\s+description:[^\n]+\s+type: boolean\s+required: false\s+default: false/);
   assert.match(caller,/publish_production: \$\{\{ inputs.publish_production \}\}/);
 }
 assert.match(workflow,/publish_production:\s+required: false\s+type: boolean\s+default: false/);
 // Ordinary merges still exercise CI. Both schedules retain their existing times.
 assert.match(ci,/push:\s+branches: \[main\]/);
 assert.match(daily,/cron: '30 2 \* \* \*'/);
 assert.match(daily,/cron: '0 3 \* \* \*'/);
 assert.equal(jobGuard(daily,'collect-and-analyse'),"github.ref == 'refs/heads/main' && (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch')");
 assert.match(daily,/name: Archive market data backup before git persistence/);
 assert.match(daily,/market_commit: \$\{\{ steps.persist.outputs.commit \}\}/);
 assert.match(daily,/git push origin HEAD:main\s+echo "commit=/);
});
