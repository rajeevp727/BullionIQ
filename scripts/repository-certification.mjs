import { execFileSync } from 'node:child_process';
import { appendFileSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GROUPS } from './dynamic-security.mjs';

const MAX_BYTES = 2 * 1024 * 1024;
const MINIMUMS = Object.freeze({ worker: 117, web: 168, operations: 164, api: 165 });
const STATIC_MINIMUMS = Object.freeze({ javascript: 40, dotnetSource: 11, androidJava: 3, androidManifest: 1, workflows: 5, credentialFiles: 154 });
const TAP_KEYS = ['tests','pass','fail','cancelled','skipped','todo'];
const integer = n => Number.isSafeInteger(n) && n >= 0;
const record = n => n !== null && typeof n === 'object' && !Array.isArray(n);
const check = (condition, code) => { if (!condition) throw new EvidenceError(code); };
class EvidenceError extends Error {}
const exactKeys = (value, keys) => record(value) && Object.keys(value).length === keys.length && keys.every(k=>Object.hasOwn(value,k));
const cleanLog = text => text.replace(/\x1b\[[0-9;]*m/g,'');
const validateContext = context => {
  check(exactKeys(context,['commit','runId','attempt','event']), 'INVALID_CI_CONTEXT');
  check(typeof context.commit==='string' && /^[a-f0-9]{40}$/.test(context.commit), 'INVALID_COMMIT');
  check(typeof context.runId==='string' && /^[1-9]\d{0,19}$/.test(context.runId), 'INVALID_RUN_ID');
  check(typeof context.attempt==='string' && /^[1-9]\d{0,5}$/.test(context.attempt), 'INVALID_RUN_ATTEMPT');
  check(['pull_request','push'].includes(context.event), 'UNSUPPORTED_EVENT');
  return context;
};
function sameContext(actual, expected) {
  validateContext(actual);
  check(Object.keys(expected).every(k=>actual[k]===expected[k]), 'CI_CONTEXT_MISMATCH');
}
function validateCount(count, minimum) {
  check(exactKeys(count,['tests','passed','failed','skipped','cancelled','todo']), 'INVALID_TEST_SUMMARY');
  check(Object.values(count).every(integer), 'INVALID_TEST_COUNT');
  check(count.tests>=minimum && count.passed===count.tests && count.failed===0 && count.skipped===0 && count.cancelled===0 && count.todo===0, 'REGRESSION_INCOMPLETE_OR_FAILED');
  return count;
}
export function parseNodeRegression(text) {
  const suites = [];
  let current;
  for (const line of cleanLog(text).split(/\r?\n/)) {
    const match=line.match(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\s*$/);
    if (!match) continue;
    const key=match[1], value=Number(match[2]);
    if (key==='tests') { if(current) suites.push(current); current={}; }
    check(current && !Object.hasOwn(current,key), 'MALFORMED_NODE_SUMMARY');
    current[key]=value;
  }
  if (current) suites.push(current);
  check(suites.length===3, 'NODE_SUITE_COUNT_MISMATCH');
  const result={};
  for (const [i,name] of ['worker','web','operations'].entries()) {
    const row=suites[i];
    check(exactKeys(row,TAP_KEYS), 'NODE_SUMMARY_INCOMPLETE');
    result[name]=validateCount({tests:row.tests,passed:row.pass,failed:row.fail,skipped:row.skipped,cancelled:row.cancelled,todo:row.todo},MINIMUMS[name]);
  }
  return result;
}
export function parseApiRegression(text) {
  const summaries=[...cleanLog(text).matchAll(/^Passed!\s*-\s*Failed:\s*(\d+),\s*Passed:\s*(\d+),\s*Skipped:\s*(\d+),\s*Total:\s*(\d+),.*BullionIQ\.Api\.Tests\.dll\s*\(net10\.0\)\s*$/gm)];
  check(summaries.length===1, 'API_SUMMARY_MISSING_OR_AMBIGUOUS');
  const [,failed,passed,skipped,tests]=summaries[0];
  return validateCount({tests:Number(tests),passed:Number(passed),failed:Number(failed),skipped:Number(skipped),cancelled:0,todo:0},MINIMUMS.api);
}
function validateStaticCounts(counts) {
  check(exactKeys(counts, Object.keys(STATIC_MINIMUMS)), 'STATIC_SCOPE_INVALID');
  for (const name of Object.keys(STATIC_MINIMUMS))
    check(integer(counts[name]) && counts[name]>=STATIC_MINIMUMS[name], 'STATIC_SCOPE_INCOMPLETE');
  return Object.fromEntries(Object.keys(STATIC_MINIMUMS).map(name=>[name,counts[name]]));
}
export function parseStaticReport(report) {
  check(record(report) && report.version===1 && report.status==='passed_targeted_static_checks' &&
    report.findingCount===0 && Array.isArray(report.findings) && report.findings.length===0, 'STATIC_GATE_NOT_CLEAN');
  return validateStaticCounts(report.counts);
}
function validateDynamicGroups(groups) {
  check(Array.isArray(groups) && groups.length===GROUPS.length && new Set(groups).size===GROUPS.length && GROUPS.every(name=>groups.includes(name)), 'DYNAMIC_SCOPE_INCOMPLETE');
  return [...GROUPS];
}
export function parseDynamicReport(report) {
  check(record(report) && report.version===1 && report.scope==='isolated_loopback_kestrel_https_unified_json_synthetic_identity' &&
    report.status==='passed_targeted_dynamic_checks' && report.liveDeploymentVerified===false &&
    report.passed===GROUPS.length && report.total===GROUPS.length && !Object.hasOwn(report,'failure') &&
    Array.isArray(report.results) && report.results.every(r=>exactKeys(r,['name','status']) && r.status==='passed'), 'DYNAMIC_GATE_INCOMPLETE');
  return validateDynamicGroups(report.results.map(r=>r.name));
}
function validateSourcePolicy(report) {
  check(exactKeys(report,['version','scope','status','findings','sourceFiles','templateFiles'])&&
    report.version===1&&report.scope==='tracked_runtime_and_private_layout'&&
    report.status==='passed_json_only_source_policy'&&report.findings===0&&
    integer(report.sourceFiles)&&report.sourceFiles>=22&&report.templateFiles===4,'JSON_SOURCE_POLICY_INCOMPLETE');
  return report;
}
function validateApiGraph(report) {
  check(exactKeys(report,['version','scope','status','findings'])&&report.version===1&&
    report.scope==='restored_api_dependency_graph'&&report.status==='passed_json_only_api_graph'&&
    report.findings===0,'JSON_API_GRAPH_INCOMPLETE');
  return report;
}
export function webEvidence(context, nodeLog, staticReport, sourcePolicy) {
  return { version:1, kind:'web', context:validateContext(context), regressions:parseNodeRegression(nodeLog),
    staticCounts:parseStaticReport(staticReport), sourcePolicy:validateSourcePolicy(sourcePolicy), npmHighSeverityAuditPassed:true, webBuildPassed:true, scriptsValidated:true };
}
export function apiEvidence(context, apiLog, dynamicReport, apiGraph) {
  return { version:1, kind:'api', context:validateContext(context), regression:parseApiRegression(apiLog),
    dynamicGroups:parseDynamicReport(dynamicReport), apiGraph:validateApiGraph(apiGraph), nugetHighSeverityAuditPassed:true, apiReleaseBuildPassed:true };
}

// This is deliberately immutable: synthetic CI cannot change external gates to verified,
// trust operator attestations, or declare an actual deployment certified.
export const EXTERNAL_GATES = Object.freeze([
  'deployed_web_api_https_and_proxy_security',
  'triSend_live_otp_identity_and_session_revocation',
  'google_microsoft_live_oauth_pkce_and_login_csrf',
  'durable_private_storage_and_two_account_crud',
  'authenticated_legacy_account_data_migration_and_reconciliation',
  'live_market_feed_and_0800_ist_timing',
  'private_worker_and_verified_alert_delivery',
  'independent_encrypted_backup_restore_drill',
  'configured_android_apk_and_physical_device',
  'browser_accessibility_and_deployed_security_acceptance',
  'live_monitoring_and_alerting',
  'actual_inr_operating_cost_and_plan_limits',
  'owner_end_to_end_acceptance'
]);
export function combineEvidence(context, web, api, webResult, apiResult) {
  validateContext(context);
  check(webResult==='success' && apiResult==='success','UPSTREAM_JOB_NOT_SUCCESSFUL');
  check(exactKeys(web,['version','kind','context','regressions','staticCounts','sourcePolicy','npmHighSeverityAuditPassed','webBuildPassed','scriptsValidated']) &&
    web.version===1 && web.kind==='web', 'WEB_EVIDENCE_INVALID');
  check(exactKeys(api,['version','kind','context','regression','dynamicGroups','apiGraph','nugetHighSeverityAuditPassed','apiReleaseBuildPassed']) &&
    api.version===1 && api.kind==='api', 'API_EVIDENCE_INVALID');
  sameContext(web.context,context); sameContext(api.context,context);
  check(web.npmHighSeverityAuditPassed===true && web.webBuildPassed===true && web.scriptsValidated===true &&
    api.nugetHighSeverityAuditPassed===true && api.apiReleaseBuildPassed===true, 'REQUIRED_CHECK_NOT_PASSED');
  check(exactKeys(web.regressions,['worker','web','operations']), 'NODE_SUITE_COUNT_MISMATCH');
  const regression = Object.fromEntries(['worker','web','operations'].map(name=>[name,validateCount(web.regressions[name],MINIMUMS[name])]));
  regression.api=validateCount(api.regression,MINIMUMS.api);
  const staticCounts=validateStaticCounts(web.staticCounts), dynamicGroups=validateDynamicGroups(api.dynamicGroups);
  const sourcePolicy=validateSourcePolicy(web.sourcePolicy), apiGraph=validateApiGraph(api.apiGraph);
  const total=Object.values(regression).reduce((sum,r)=>sum+r.tests,0);
  return {
    version:1, scope:'repository_validation_only', status:'repository_checks_passed', context,
    regression:{ total, passed:total, failed:0, skipped:0, suites:regression },
    builds:{ apiRelease:'passed', webProduction:'passed' },
    dependencyAudits:{ npm:'high_critical_gate_passed', nuget:'high_critical_gate_passed' },
    staticSecurity:{ status:'targeted_checks_passed', findings:0, counts:staticCounts },
    dynamicSecurity:{ status:'isolated_loopback_checks_passed', passed:dynamicGroups.length, groups:dynamicGroups },
    storage:{provider:'UnifiedJson',sourcePolicy,apiGraph,realDataMigrationVerified:false,actualDurableHostVerified:false},
    productionStatus:'blocked_external_acceptance', productionCertified:false,
    liveDeploymentVerified:false, actualCostVerified:false,
    externalGates:EXTERNAL_GATES.map(id=>({id,status:'unverified'})),
    cosmos:{ status:'retired_runtime_legacy_migration_only', note:'Runtime retired; original data and isolated migration tooling preserved. Real migration unverified.' }
  };
}

function readBounded(path) {
  const info=lstatSync(path);
  check(info.isFile() && info.size>0 && info.size<=MAX_BYTES, 'EVIDENCE_FILE_INVALID');
  const text=readFileSync(path,'utf8');
  check(Buffer.byteLength(text)<=MAX_BYTES && !text.includes('\uFFFD'),'EVIDENCE_FILE_INVALID');
  return text;
}
function parseJson(text) {
  check(typeof text==='string' && text.length>0 && text.length<=MAX_BYTES,'EVIDENCE_JSON_INVALID');
  try { return JSON.parse(text); } catch { throw new EvidenceError('EVIDENCE_JSON_INVALID'); }
}
function runtimeContext(env) {
  check(env.GITHUB_ACTIONS==='true','CI_EXECUTION_ONLY');
  const context=validateContext({commit:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,event:env.GITHUB_EVENT_NAME});
  const root=fileURLToPath(new URL('../',import.meta.url));
  const actual=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:5000}).trim();
  check(actual===context.commit,'CHECKOUT_SHA_MISMATCH');
  check(typeof env.RUNNER_TEMP==='string' && isAbsolute(env.RUNNER_TEMP),'RUNNER_TEMP_REQUIRED');
  return context;
}
export function main(args=process.argv.slice(2),env=process.env) {
  try {
    check(args.length===1 && ['web','api','combine'].includes(args[0]),'EVIDENCE_MODE_REQUIRED');
    const context=runtimeContext(env);
    const at=name=>join(env.RUNNER_TEMP,name);
    if(args[0]==='web' || args[0]==='api') {
      const evidence=args[0]==='web' ?
        webEvidence(context,readBounded(at('bullioniq-node-tests.log')),parseJson(readBounded(at('bullioniq-static.json'))),parseJson(readBounded(at('bullioniq-json-source.json')))):
        apiEvidence(context,readBounded(at('bullioniq-api-tests.log')),parseJson(readBounded(at('bullioniq-dynamic.json'))),parseJson(readBounded(at('bullioniq-json-api.json'))));
      check(typeof env.GITHUB_OUTPUT==='string' && isAbsolute(env.GITHUB_OUTPUT),'GITHUB_OUTPUT_REQUIRED');
      appendFileSync(env.GITHUB_OUTPUT,'evidence='+JSON.stringify(evidence)+'\n');
      console.log(JSON.stringify({status:'job_evidence_recorded',kind:evidence.kind,context}));
    } else {
      const result=combineEvidence(context,parseJson(env.BULLIONIQ_WEB_EVIDENCE),parseJson(env.BULLIONIQ_API_EVIDENCE),
        env.BULLIONIQ_WEB_RESULT,env.BULLIONIQ_API_RESULT);
      const report=JSON.stringify(result,null,2)+'\n';
      writeFileSync(at('bullioniq-repository-validation.json'),report,{mode:0o600});
      console.log(report);
    }
    return 0;
  } catch(error) {
    // Do not emit raw test output, report contents, user files, errors or environment.
    console.error(JSON.stringify({status:'blocked',reason:error instanceof EvidenceError ? error.message : 'EVIDENCE_EXECUTION_FAILED'}));
    return 1;
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) process.exitCode=main();
