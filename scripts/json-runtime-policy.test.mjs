import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectTrackedRuntime,inspectApiAssets } from './json-runtime-policy.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const paths=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
const read=path=>readFileSync(join(root,path),'utf8');
const changed=(path,modify)=>p=>p===path?modify(read(p)):read(p);
const graph=()=>({project:{restore:{projectName:'BullionIQ.Api'},frameworks:{'net10.0':{}}},targets:{'net10.0':{}},libraries:{}});
test('current tracked application sources, public layout and templates require only unified JSON',()=>{
  const result=inspectTrackedRuntime(paths,read);
  assert.equal(result.findings,0);assert.ok(result.sourceFiles>=22);assert.equal(result.templateFiles,4);
});
test('private account and encrypted backup files cannot enter version control or public assets',()=>{
  for(const path of ['apps/web/public/'+ 'A'.repeat(64)+'.json','private-unified/.unified-format','scripts/backup.enc','data/.restore-review-required'])
    assert.throws(()=>inspectTrackedRuntime([...paths,path],read),/TRACKED_PRIVATE_STORAGE_ENTRY/);
});
test('old provider SDK or runtime imports fail even if legacy tests remain',()=>{
  assert.throws(()=>inspectTrackedRuntime(paths,changed('apps/api/Program.cs',s=>s+'\nusing Microsoft.Azure.Cosmos;')),/RETIRED_RUNTIME_REFERENCE/);
  assert.throws(()=>inspectTrackedRuntime(paths,changed('apps/worker/src/run-alerts.js',s=>s+'\nimport "../../test/fixtures/legacy-run-alerts.js";')),/WORKER_IMPORT_ESCAPES_RUNTIME/);
});
test('missing fixture exclusion or retired runtime configuration blocks gate',()=>{
  assert.throws(()=>inspectTrackedRuntime(paths,changed('apps/api/BullionIQ.Api.csproj',s=>s.replace('Compile Remove','Compile Include'))),/TEST_FIXTURES_NOT_EXCLUDED/);
  assert.throws(()=>inspectTrackedRuntime(paths,changed('deploy/cloud-staging/api.env.example',s=>s.replace('UnifiedJson','Cosmos'))),/RETIRED_STORAGE_CONFIGURATION/);
  assert.throws(()=>inspectTrackedRuntime(paths,changed('deploy/existing-host/bullioniq-worker.service',s=>s.replace('BULLION_ALERT_EMAIL_ENABLED=false','BULLION_ALERT_EMAIL_ENABLED=true'))),/INVALID_WORKER_STORAGE_PROFILE/);
});
test('npm lock may not contain a retired provider SDK',()=>{
  assert.throws(()=>inspectTrackedRuntime(paths,changed('package-lock.json',s=>{const obj=JSON.parse(s);obj.packages['node_modules/@azure/cosmos']={version:'fixture'};return JSON.stringify(obj);})),/RETIRED_NPM_DEPENDENCY/);
});
test('restored API graph must contain the real framework and no retired dependencies',()=>{
  assert.equal(inspectApiAssets(graph()).status,'passed_json_only_api_graph');
  const g=graph();g.libraries['Microsoft.Azure.Cosmos/fixture']={};assert.throws(()=>inspectApiAssets(g),/RETIRED_NUGET_DEPENDENCY/);
  const g2=graph();g2.targets['net10.0']['Newtonsoft.Json/fixture']={};assert.throws(()=>inspectApiAssets(g2),/RETIRED_NUGET_DEPENDENCY/);
  assert.throws(()=>inspectApiAssets({libraries:{}}),/INVALID_API_RESTORE_GRAPH/);
});
