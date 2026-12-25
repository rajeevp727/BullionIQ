import test from 'node:test';
import assert from 'node:assert/strict';
import { assessPlan, template } from './deployment-plan.mjs';

const existingHost = () => ({
  mode: 'existing-host-json',
  webOrigin: 'https://web.bullion-demo.internal',
  apiOrigin: 'https://api.bullion-demo.internal',
  identityOrigin: 'https://identity.bullion-demo.internal',
  storageProvider: 'Json', durablePrivateVolume: true,
  apiInstances: 1, privateWorkerInstances: 1, alertsMode: 'simulation',
  monthlyHostingCeilingPaise: 0, paidOveragePrevented: true, providerTermsReviewed: true
});
const staging = () => ({
  ...existingHost(), mode: 'cloud-cosmos-staging', storageProvider: 'Cosmos',
  durablePrivateVolume: false, privateWorkerInstances: 0, alertsMode: 'disabled'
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
  assert.ok(r.blockers.includes('COSMOS_JSON_ONLY_FEATURES_UNAVAILABLE'));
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
  hasIssue({...staging(), storageProvider: 'Json'}, 'CLOUD_STAGING_REQUIRES_COSMOS_PROFILE');
  hasIssue({...staging(), privateWorkerInstances: 1}, 'CLOUD_PRIVATE_ALERTS_MUST_BE_DISABLED');
});
test('unrecognized deployment modes cannot pass', () => hasIssue({...existingHost(), mode: 'paid'}, 'SELECT_SUPPORTED_MODE'));
