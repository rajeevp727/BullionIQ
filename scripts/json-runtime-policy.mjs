import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Repository-only gate. Legacy reader/transport fixtures outside the application
// remain available solely for private, non-destructive historical data capture.
const ROOT=fileURLToPath(new URL('../',import.meta.url));
const fail=code=>{throw new Error(code);};
const check=(ok,code)=>{if(!ok)fail(code);};
const forbidden=/Microsoft\.Azure\.Cosmos|Azure\.Cosmos|@azure\/cosmos|CosmosClient|CosmosUserDataStore|\bJsonUserDataStore\b|Newtonsoft\.Json|cosmos-reference|legacy-cosmos-format|cosmos-transfer|cosmos-recovery|LegacyJsonUserDataStore/i;
const privatePath=/^(?:[a-f0-9]{64}\.json(?:\..*)?|[a-f0-9]{64}\.alerts\.json|[a-f0-9]{64}\.claim|\.unified-format|\.restore-review-required|.*\.enc)$/i;
const runtime=p=> /^apps\/api\/(?!tests\/)(?:.*\.cs|.*\.csproj)$/.test(p) ||
  /^apps\/(?:worker|web)\/src\/.*\.(?:js|jsx|mjs|ts|tsx)$/.test(p);
const templateFiles=['deploy/existing-host/api.env.example','deploy/cloud-staging/api.env.example',
  'deploy/existing-host/bullioniq-worker.service','deploy/cloud-staging/private-worker.env.example'];
export function inspectTrackedRuntime(paths,read) {
  check(Array.isArray(paths)&&paths.length>0,'EMPTY_TRACKED_SCOPE');
  check(!paths.some(p=>p.split('/').some(part=>privatePath.test(part)||['private-unified','.bullioniq-private'].includes(part))),'TRACKED_PRIVATE_STORAGE_ENTRY');
  const sources=paths.filter(runtime);
  check(sources.length>=22&&sources.includes('apps/api/UnifiedAccountStore.cs')&&
    sources.includes('apps/worker/src/unified-account-store.js'),'INCOMPLETE_RUNTIME_SCOPE');
  for(const path of sources) {
    const source=read(path);
    check(!forbidden.test(source),'RETIRED_RUNTIME_REFERENCE');
    if(path.startsWith('apps/worker/src/')) {
      for(const match of source.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\(\s*)['"]([^'"]+)['"]/g)) {
        const spec=match[1];
        if(spec.startsWith('.'))check(posix.normalize(posix.join(posix.dirname(path),spec)).startsWith('apps/worker/src/'),'WORKER_IMPORT_ESCAPES_RUNTIME');
      }
    }
  }
  const api=read('apps/api/BullionIQ.Api.csproj');
  check(/<Compile Remove="tests\/\*\*\/\*\.cs"\s*\/>/.test(api),'TEST_FIXTURES_NOT_EXCLUDED');
  const settings=JSON.parse(read('apps/api/appsettings.example.json'));
  check(settings.Storage?.Provider==='UnifiedJson'&&settings.Storage?.JsonDirectory==='/var/lib/bullioniq/private-unified','INVALID_API_STORAGE_PROFILE');
  check(!Object.keys(settings.Storage).some(k=>/cosmos/i.test(k)),'RETIRED_STORAGE_CONFIGURATION');
  const lock=JSON.parse(read('package-lock.json'));
  check(lock.packages&&Object.keys(lock.packages).length>0,'INVALID_NPM_LOCK');
  check(!Object.keys(lock.packages).some(name=>/cosmos|newtonsoft/i.test(name)),'RETIRED_NPM_DEPENDENCY');
  for(const p of templateFiles) {
    check(paths.includes(p),'MISSING_DEPLOYMENT_TEMPLATE');
    const value=read(p);
    check(!/cosmos|BULLION_ALERT_(?:ACCOUNTS_FILE|HISTORY_DIR|PREFERENCES_DIR|CLAIMS_DIR)/i.test(value),'RETIRED_STORAGE_CONFIGURATION');
    if(p.includes('api.env')) check(/^Storage__Provider=UnifiedJson$/m.test(value)&&/^Storage__JsonDirectory=\/var\/lib\/bullioniq\/private-unified$/m.test(value),'INVALID_API_STORAGE_PROFILE');
    else check(/^(?:Environment=)?BULLION_ALERT_STORAGE_PROVIDER=UnifiedJson$/m.test(value)&&/^(?:Environment=)?BULLION_ALERT_UNIFIED_DIR=\/var\/lib\/bullioniq\/private-unified$/m.test(value)&&/^(?:Environment=)?BULLION_ALERT_EMAIL_ENABLED=false$/m.test(value),'INVALID_WORKER_STORAGE_PROFILE');
  }
  return {version:1,scope:'tracked_runtime_and_private_layout',status:'passed_json_only_source_policy',findings:0,sourceFiles:sources.length,templateFiles:templateFiles.length};
}
export function inspectApiAssets(assets) {
  check(assets?.project?.restore?.projectName==='BullionIQ.Api'&&assets.project.frameworks?.['net10.0']&&
    assets.targets?.['net10.0']&&assets.libraries&&typeof assets.libraries==='object'&&!Array.isArray(assets.libraries),'INVALID_API_RESTORE_GRAPH');
  const names=[...Object.keys(assets.libraries),...Object.values(assets.targets).flatMap(target=>Object.keys(target))];
  check(!names.some(name=>/cosmos|newtonsoft\.json/i.test(name)),'RETIRED_NUGET_DEPENDENCY');
  return {version:1,scope:'restored_api_dependency_graph',status:'passed_json_only_api_graph',findings:0};
}
export function main(args=process.argv.slice(2)) {
  try {
    check(args.length===1&&['source','api-assets'].includes(args[0]),'INVALID_POLICY_MODE');
    const read=path=>readFileSync(join(ROOT,path),'utf8');
    const result=args[0]==='source'
      ? inspectTrackedRuntime(execFileSync('git',['ls-files','-z'],{cwd:ROOT,encoding:'utf8',timeout:5000}).split('\0').filter(Boolean),read)
      : inspectApiAssets(JSON.parse(read('apps/api/obj/project.assets.json')));
    console.log(JSON.stringify(result));return 0;
  } catch(error) {
    const reason=/^[A-Z_]+$/.test(error?.message??'')?error.message:'POLICY_EXECUTION_FAILED';
    console.error(JSON.stringify({status:'blocked',reason}));return 1;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.exitCode=main();
