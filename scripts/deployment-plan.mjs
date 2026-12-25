import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const fields = Object.freeze([
  'mode', 'webOrigin', 'apiOrigin', 'identityOrigin', 'storageProvider',
  'durablePrivateVolume', 'apiInstances', 'privateWorkerInstances',
  'alertsMode', 'monthlyHostingCeilingPaise', 'paidOveragePrevented',
  'providerTermsReviewed'
]);

export function template() {
  return Object.fromEntries(fields.map(key => [key, key === 'monthlyHostingCeilingPaise' ? 0 : null]));
}

function exactHttps(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return url.protocol === 'https:' && value === url.origin &&
      hostname.includes('.') && !hostname.startsWith('your-') &&
      !/(^|\.)(example\.(com|net|org)|example|test|invalid|localhost)$/.test(hostname) &&
      !/^127\./.test(hostname);
  } catch { return false; }
}

export function assessPlan(plan) {
  const issues = [];
  const blockers = [];
  const result = () => ({
    status: issues.length ? 'configuration_blocked' :
      plan.mode === 'cloud-unified-staging' ? 'staging_plan_only' : 'configuration_complete_not_deployed',
    issues, blockers,
    productionCertified: false, deployed: false, actualCostVerified: false
  });
  if (plan === null || typeof plan !== 'object' || Array.isArray(plan) ||
      Object.keys(plan).length !== fields.length || fields.some(key => !Object.hasOwn(plan, key))) {
    issues.push('INVALID_MANIFEST_FIELDS');
    return result();
  }
  if (!['existing-host-json', 'cloud-unified-staging'].includes(plan.mode)) issues.push('SELECT_SUPPORTED_MODE');
  for (const key of ['webOrigin', 'apiOrigin', 'identityOrigin']) {
    if (!exactHttps(plan[key])) issues.push('INVALID_HTTPS_' + key);
  }
  if (plan.webOrigin === plan.identityOrigin || plan.apiOrigin === plan.identityOrigin) issues.push('IDENTITY_ORIGIN_MUST_BE_SEPARATE');
  if (plan.monthlyHostingCeilingPaise !== 0) issues.push('NONZERO_HOSTING_BUDGET');
  if (plan.paidOveragePrevented !== true) issues.push('PAID_OVERAGE_NOT_ATTESTED');
  if (plan.providerTermsReviewed !== true) issues.push('PROVIDER_TERMS_NOT_ATTESTED');
  if (plan.apiInstances !== 1) issues.push('SINGLE_API_REQUIRED');
  if (plan.mode === 'existing-host-json') {
    if (plan.storageProvider !== 'UnifiedJson' || plan.durablePrivateVolume !== true) issues.push('JSON_REQUIRES_DURABLE_PRIVATE_VOLUME');
    if (plan.privateWorkerInstances !== 1) issues.push('SINGLE_PRIVATE_WORKER_REQUIRED');
    if (plan.alertsMode !== 'simulation') issues.push('SIMULATED_ALERTS_ONLY');
  }
  if (plan.mode === 'cloud-unified-staging') {
    if (plan.storageProvider !== 'UnifiedJson' || plan.durablePrivateVolume !== true) issues.push('CLOUD_STAGING_REQUIRES_DURABLE_UNIFIED_JSON');
    if (plan.privateWorkerInstances !== 0 || plan.alertsMode !== 'disabled') issues.push('CLOUD_PRIVATE_ALERTS_MUST_BE_DISABLED');
    blockers.push('DURABLE_UNIFIED_STORAGE_LIVE_UNVERIFIED', 'CLOUD_FREE_DURABLE_VOLUME_UNVERIFIED');
  }
  blockers.push('LIVE_HTTPS_AUTH_STORAGE_ACCEPTANCE_UNVERIFIED', 'LIVE_EMAIL_AND_SCHEDULE_UNVERIFIED', 'ACTUAL_COST_UNVERIFIED');
  return result();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error();
    if (process.argv[2] === '--template') console.log(JSON.stringify(template(), null, 2));
    else {
      const report = assessPlan(JSON.parse(readFileSync(process.argv[2], 'utf8')));
      console.log(JSON.stringify(report, null, 2));
      if (report.issues.length) process.exitCode = 1;
    }
  } catch {
    console.error('Provide --template or a readable non-secret deployment-plan JSON file.');
    process.exitCode = 1;
  }
}
