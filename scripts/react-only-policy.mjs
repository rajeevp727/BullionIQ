import { validSyncConnectPolicy } from './verify-deployment.mjs';
// Reject reintroduction of retired server code in the checkout or published artifact.
import { readdir, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const root=new URL('../',import.meta.url);
const read=p=>readFile(new URL(p,root),'utf8');
const retiredPath=/^(?:apps\/api\/|deploy\/|apps\/worker\/src\/(?:run-alerts|trisend-email|unified-account-store)\.js$|apps\/web\/src\/backup-client\.js$|scripts\/(?:cosmos-(?:recovery|transfer)|legacy-cosmos-format|private-backup|unified-(?:backup|initialize|migration)|dynamic-security|json-runtime-policy|deployment-plan|deployment-smoke|two-account-crud-acceptance)(?:\.test)?\.mjs$)|\.(?:cs|csproj|sln|dll)$/i;
const privatePath=/(?:^|\/)(?:bullioniq-private-(?:account|cache-recovery).*\.json$|storage(?:\/|$))/i;
const retiredRuntime=/VITE_BULLIONIQ_DATA_API_URL|\/api\/me\/(?:data|alerts|backup)|runConfiguredAlerts|run-alerts\.js|unified-account-store\.js|setup-dotnet|\bdotnet (?:build|test|restore|run|list)\b|Microsoft\.Azure\.Cosmos|@azure\/cosmos/;
const active=p=>/^(?:apps\/(?:web|worker|sync-server)\/src\/.*\.(?:js|jsx)|\.github\/workflows\/.*\.ya?ml|(?:apps\/(?:web|worker)\/)?package(?:-lock)?\.json)$/.test(p)&&!p.includes('.test.');
const remoteAccountRuntime=/createSyncClient|\/auth\/account-data|https:\/\/api\.github\.com|VITE_BULLIONIQ_SYNC_ORIGIN/;
export function inspectSource(paths,sources) {
  if(!['apps/web/src/account-json.js','apps/web/src/auth-client.js','apps/worker/src/index.js','.github/workflows/ci.yml','apps/web/public/staticwebapp.config.json'].every(p=>paths.includes(p)))throw new Error('Incomplete checkout.');
  if(paths.some(p=>retiredPath.test(p)||privatePath.test(p)))throw new Error('Retired backend or private account file in checkout.');
  const files=paths.filter(active);
  if(files.length<20 || files.some(p=>typeof sources[p]!=='string'||retiredRuntime.test(sources[p])))throw new Error('Retired dependency or incomplete active source scan.');
  if(files.some(p=>p.startsWith('apps/web/src/')&&p!=='apps/web/src/sync-api.js'&&remoteAccountRuntime.test(sources[p])))throw new Error('Remote account CRUD in active React source.');
  return {status:'passed_react_only_source_policy',sourceFiles:files.length,liveDeploymentVerified:false};
}
export function inspectBundle(source,config,publicFiles,bundleCount) {
  if(!Number.isInteger(bundleCount)||bundleCount<1||!source.includes('bullioniq-private-accounts-v1')||!source.includes('/auth/me')||!source.includes('data/report.json'))throw new Error('Missing browser persistence, TriSend identity or public market data.');
  if(retiredRuntime.test(source)||remoteAccountRuntime.test(source))throw new Error('Retired BullionIQ API reachable from production bundle.');
  if(!validSyncConnectPolicy(config.globalHeaders?.['Content-Security-Policy'])||config.routes?.some(route=>String(route.route).startsWith('/api')))throw new Error('Invalid static hosting policy.');
  if(publicFiles.some(p=>retiredPath.test(p)||privatePath.test(p)))throw new Error('Private account or backend file in published static artifact.');
  return {status:'passed_react_only_bundle_policy',javascriptBundles:bundleCount,liveDeploymentVerified:false};
}
export async function main(mode='bundle') {
  const paths=execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
  const sources=Object.fromEntries(await Promise.all(paths.filter(active).map(async p=>[p,await read(p)])));
  const source=inspectSource(paths,sources);
  if(mode==='source'){console.log(JSON.stringify(source));return;}
  if(mode!=='bundle')throw new Error('Use source or bundle.');
  const build=new URL('apps/web/dist/',root);
  const js=(await readdir(new URL('assets/',build))).filter(file=>file.endsWith('.js'));
  const bundle=(await Promise.all(js.map(file=>readFile(new URL('assets/'+file,build),'utf8')))).join('\n');
  console.log(JSON.stringify(inspectBundle(bundle,JSON.parse(await read('apps/web/dist/staticwebapp.config.json')),await readdir(build,{recursive:true}),js.length)));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv[2]);
