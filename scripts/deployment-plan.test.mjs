import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPlan, template } from './deployment-plan.mjs';

const existingHost = () => ({
  mode: 'existing-host-json',
  webOrigin: 'https://web.bullion-demo.internal',
  apiOrigin: 'https://api.bullion-demo.internal',
  identityOrigin: 'https://identity.bullion-demo.internal',
  storageProvider: 'UnifiedJson', durablePrivateVolume: true,
  apiInstances: 1, privateWorkerInstances: 1, alertsMode: 'simulation',
  monthlyHostingCeilingPaise: 0, paidOveragePrevented: true, providerTermsReviewed: true
});
const staging = () => ({
  ...existingHost(), mode: 'cloud-unified-staging', storageProvider: 'UnifiedJson',
  durablePrivateVolume: true, privateWorkerInstances: 0, alertsMode: 'disabled'
});
const hasIssue = (plan, code) => assert.ok(assessPlan(plan).issues.includes(code));

test('template is intentionally blocked', () => assert.equal(assessPlan(template()).status, 'configuration_blocked'));
test('valid existing-host plan is not deployment, certification or cost evidence', () => {
  const r = assessPlan(existingHost());
  assert.equal(r.status, 'configuration_complete_not_deployed');
  assert.deepEqual(r.issues, []);
  assert.equal(r.deployed, false);
  assert.equal(r.productionCertified, false);
  assert.equal(r.actualCostVerified, false);
});
test('valid cloud plan never represents full production', () => {
  const r = assessPlan(staging());
  assert.equal(r.status, 'staging_plan_only');
  assert.ok(r.blockers.includes('DURABLE_UNIFIED_STORAGE_LIVE_UNVERIFIED'));
});
test('unknown fields, missing fields and invalid objects fail closed', () => {
  for (const plan of [null, [], {}, {...existingHost(), apiKey: 'ignored'}]) hasIssue(plan, 'INVALID_MANIFEST_FIELDS');
});
test('rejects placeholders, HTTP, credentials, paths, query strings and noncanonical origins', () => {
  for (const webOrigin of ['https://example.com', 'https://api.example.test', 'https://YOUR-APP.cloud.invalid', 'http://web.bullion-demo.internal', 'https://user:pass@web.bullion-demo.internal', 'https://web.bullion-demo.internal/path', 'https://web.bullion-demo.internal?q=1', 'https://web.bullion-demo.internal/', 'https://127.0.0.1']) {
    hasIssue({...existingHost(), webOrigin}, 'INVALID_HTTPS_webOrigin');
  }
});
test('identity must remain a separate origin', () => {
  const p = existingHost(); hasIssue({...p, identityOrigin: p.apiOrigin}, 'IDENTITY_ORIGIN_MUST_BE_SEPARATE');
});
test('budget must be numeric zero and overage prevention and terms explicitly reviewed', () => {
  for (const monthlyHostingCeilingPaise of [1, '0', null]) hasIssue({...existingHost(), monthlyHostingCeilingPaise}, 'NONZERO_HOSTING_BUDGET');
  hasIssue({...existingHost(), paidOveragePrevented: false}, 'PAID_OVERAGE_NOT_ATTESTED');
  hasIssue({...existingHost(), providerTermsReviewed: null}, 'PROVIDER_TERMS_NOT_ATTESTED');
});
test('JSON requires durable private volume and one API and worker', () => {
  hasIssue({...existingHost(), durablePrivateVolume: false}, 'JSON_REQUIRES_DURABLE_PRIVATE_VOLUME');
  hasIssue({...existingHost(), apiInstances: 2}, 'SINGLE_API_REQUIRED');
  hasIssue({...existingHost(), privateWorkerInstances: 2}, 'SINGLE_PRIVATE_WORKER_REQUIRED');
});
test('live delivery is not accepted under either preparation profile', () => {
  hasIssue({...existingHost(), alertsMode: 'live'}, 'SIMULATED_ALERTS_ONLY');
  hasIssue({...staging(), alertsMode: 'live'}, 'CLOUD_PRIVATE_ALERTS_MUST_BE_DISABLED');
});
test('cloud staging rejects ephemeral JSON and private workers', () => {
  hasIssue({...staging(), durablePrivateVolume: false}, 'CLOUD_STAGING_REQUIRES_DURABLE_UNIFIED_JSON');
  hasIssue({...staging(), storageProvider: 'Cosmos'}, 'CLOUD_STAGING_REQUIRES_DURABLE_UNIFIED_JSON');
  hasIssue({...staging(), privateWorkerInstances: 1}, 'CLOUD_PRIVATE_ALERTS_MUST_BE_DISABLED');
});
test('unrecognized deployment modes cannot pass', () => hasIssue({...existingHost(), mode: 'paid'}, 'SELECT_SUPPORTED_MODE'));

test('inactive deployment templates preserve private paths and conservative defaults', async () => {
  const { readFile } = await import('node:fs/promises');
  const read = path => readFile(new URL('../deploy/' + path, import.meta.url), 'utf8');
  const api = await read('existing-host/api.env.example');
  assert.match(api, /^Storage__Provider=UnifiedJson$/m);
  assert.match(api, /^ASPNETCORE_URLS=https:\/\/127\.0\.0\.1:9443$/m);
  const worker = await read('existing-host/bullioniq-worker.service');
  assert.match(worker, /^Environment=BULLION_ALERT_SIMULATE=true$/m);
  assert.match(worker, /^Environment=BULLION_ALERT_EMAIL_ENABLED=false$/m);
  assert.match(worker, /^TimeoutStartSec=600$/m);
  assert.match(worker, /BULLION_DATA_FILE=\/var\/lib\/bullioniq\/market-work\//);
  const timer = await read('existing-host/bullioniq-worker.timer');
  assert.match(timer, /^OnCalendar=\*-\*-\* 02:30:00 UTC$/m);
  const edge = await read('existing-host/Caddyfile.example');
  assert.match(edge, /reverse_proxy https:\/\/127\.0\.0\.1:9443/);
  assert.doesNotMatch(edge, /tls_insecure_skip_verify/);
  assert.doesNotMatch(edge, /root \* \/var\/lib\/bullioniq/);
  const cloud = await read('cloud-staging/api.env.example');
  assert.match(cloud, /^Storage__Provider=UnifiedJson$/m);
  assert.doesNotMatch(cloud, /^Cosmos__/m);
  assert.match(cloud, /^Storage__JsonDirectory=\/var\/lib\/bullioniq\/private-unified$/m);
  const docker = await read('cloud-staging/Dockerfile');
  assert.match(docker, /Storage__Provider=UnifiedJson/);
  assert.match(docker, /^USER \$APP_UID$/m);
  const staticConfig = JSON.parse(await read('cloud-staging/staticwebapp.config.json.example'));
  assert.equal(staticConfig.navigationFallback.rewrite, '/index.html');
  assert.ok(staticConfig.navigationFallback.exclude.includes('/data/*'));
  assert.match(staticConfig.globalHeaders['Content-Security-Policy'], /frame-ancestors 'none'/);
});

test('production runtime has no Cosmos SDK or retired storage implementation; migration references are test/offline only',async()=>{
  const {readFile,access}=await import('node:fs/promises');
  const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
  const project=await read('apps/api/BullionIQ.Api.csproj');
  assert.doesNotMatch(project,/Microsoft\.Azure\.Cosmos|Newtonsoft\.Json/);
  assert.match(project,/Compile Remove="tests\/\*\*\/\*.cs"/);
  for(const path of ['apps/api/CosmosUserDataStore.cs','apps/api/JsonUserDataStore.cs',
    'apps/worker/src/cosmos-alert-store.js','apps/worker/src/alert-history.js','apps/worker/src/delivery-claims.js'])
    await assert.rejects(access(new URL('../'+path,import.meta.url)),{code:'ENOENT'});
  const api=await read('apps/api/Program.cs'),worker=await read('apps/worker/src/run-alerts.js');
  assert.doesNotMatch(api,/CosmosClient|CosmosUserDataStore|JsonUserDataStore/);
  assert.doesNotMatch(worker,/CosmosAlertGateway|CosmosAlertHistory|legacy-run-alerts/);
  assert.match(api,/new UnifiedAccountStore/);
  assert.match(worker,/new UnifiedAccountStore/);
});
