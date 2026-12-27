import { execFileSync } from 'node:child_process';
import { appendFileSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
export const GROUPS=Object.freeze([
 'clean initialization and isolation','concurrent independent transactions preserve both purchases',
 'successful update retains previous version','stale concurrent edit rejected','successful delete persists one remaining purchase',
 'invalid mutation aborts without data loss','sign-out guard prevents queued write','different account cannot import exported JSON',
 'revision-bound restore with rollback','stale restore rejected','local reminder and preferences atomically persisted once',
 'exactly two serialized JSON records and no credentials','browser process restart preserves exact account data','single JSON object per account persisted',
 'plaintext migration preserves exact data','non-extractable device key','device key rotates with committed ciphertext','ciphertext tamper refuses overwrite','missing key refuses overwrite','portable encrypted backup requires separate key and identity',
 'historical archive protects only verified account records','historical archive stores authenticated ciphertext and nonextractable key','historical archive missing key retains new plaintext','encrypted historical recovery verified without ledger mutation','portable backup restores a separate synthetic ledger','missing canonical account with archive marker refuses empty seed','historical archive survives browser restart'
]);

export const UI_GROUPS=Object.freeze(['desktop dashboard and market','desktop sign-in settings and lazy purchase form','mobile dashboard and market','mobile sign-in settings and lazy purchase form']);
export function parseUiReport(report) {
  check(exactKeys(report,['status','groups','liveDeploymentVerified','liveAuthVerified'])&&report.status==='passed_rendered_ui'&&report.liveDeploymentVerified===false&&report.liveAuthVerified===false,'UI_RENDER_GATE_INCOMPLETE');
  check(Array.isArray(report.groups)&&report.groups.length===UI_GROUPS.length&&UI_GROUPS.every((name,index)=>report.groups[index]===name),'UI_RENDER_SCOPE_INCOMPLETE');
  return [...UI_GROUPS];
}
const MAX_BYTES = 2 * 1024 * 1024;
const MINIMUMS = Object.freeze({ worker: 58, web: 146, operations: 53 });
const STATIC_MINIMUMS = Object.freeze({ javascript: 25, androidJava: 3, androidManifest: 1, workflows: 5, credentialFiles: 75 });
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
export function parseBrowserReport(report) {
  check(exactKeys(report,['status','groups','liveDeploymentVerified'])&&report.status==='passed_browser_indexeddb_checks'&&report.liveDeploymentVerified===false,'BROWSER_GATE_INCOMPLETE');
  return validateDynamicGroups(report.groups);
}
function validateSourcePolicy(report) {
  check(exactKeys(report,['status','sourceFiles','liveDeploymentVerified'])&&report.status==='passed_react_only_source_policy'&&integer(report.sourceFiles)&&report.sourceFiles>=20&&report.liveDeploymentVerified===false,'SOURCE_POLICY_INCOMPLETE');
  return report;
}
function validateBundlePolicy(report) {
  check(exactKeys(report,['status','javascriptBundles','liveDeploymentVerified'])&&report.status==='passed_react_only_bundle_policy'&&integer(report.javascriptBundles)&&report.javascriptBundles>0&&report.liveDeploymentVerified===false,'BUNDLE_POLICY_INCOMPLETE');
  return report;
}
export function webEvidence(context,nodeLog,staticReport,sourcePolicy,bundlePolicy,browserReport,uiReport) {
  return {version:2,kind:'web',context:validateContext(context),regressions:parseNodeRegression(nodeLog),
    staticCounts:parseStaticReport(staticReport),sourcePolicy:validateSourcePolicy(sourcePolicy),
    bundlePolicy:validateBundlePolicy(bundlePolicy),browserGroups:parseBrowserReport(browserReport),uiGroups:parseUiReport(uiReport),
    npmHighSeverityAuditPassed:true,webBuildPassed:true,scriptsValidated:true};
}
export const EXTERNAL_GATES=Object.freeze([
  'deployed_static_web_https_and_security_headers','triSend_live_otp_identity_and_session_revocation',
  'google_microsoft_live_oauth_pkce_and_login_csrf','actual_browser_device_storage_lifecycle_and_account_switch',
  'live_market_feed_and_0800_ist_timing','private_json_export_restore_on_actual_device',
  'configured_android_apk_and_physical_device','installed_ios_web_app_and_physical_device','browser_accessibility_and_deployed_security_acceptance',
  'actual_inr_operating_cost_and_plan_limits','owner_end_to_end_acceptance'
]);
export function combineEvidence(context,web,webResult) {
  validateContext(context);
  check(webResult==='success','UPSTREAM_JOB_NOT_SUCCESSFUL');
  check(exactKeys(web,['version','kind','context','regressions','staticCounts','sourcePolicy','bundlePolicy','browserGroups','uiGroups','npmHighSeverityAuditPassed','webBuildPassed','scriptsValidated'])&&web.version===2&&web.kind==='web','WEB_EVIDENCE_INVALID');
  sameContext(web.context,context);
  check(web.npmHighSeverityAuditPassed===true&&web.webBuildPassed===true&&web.scriptsValidated===true,'REQUIRED_CHECK_NOT_PASSED');
  check(exactKeys(web.regressions,['worker','web','operations']),'NODE_SUITE_COUNT_MISMATCH');
  const regression=Object.fromEntries(['worker','web','operations'].map(name=>[name,validateCount(web.regressions[name],MINIMUMS[name])]));
  const staticCounts=validateStaticCounts(web.staticCounts),browserGroups=validateDynamicGroups(web.browserGroups);
  const uiGroups=parseUiReport({status:'passed_rendered_ui',groups:web.uiGroups,liveDeploymentVerified:false,liveAuthVerified:false});
  const sourcePolicy=validateSourcePolicy(web.sourcePolicy),bundlePolicy=validateBundlePolicy(web.bundlePolicy);
  const total=Object.values(regression).reduce((sum,r)=>sum+r.tests,0);
  return {version:2,scope:'react_only_repository_validation',status:'repository_checks_passed',context,
    regression:{total,passed:total,failed:0,skipped:0,suites:regression},
    builds:{webProduction:'passed'},dependencyAudits:{npm:'high_critical_gate_passed'},
    staticSecurity:{status:'targeted_checks_passed',findings:0,counts:staticCounts},
    browserSecurity:{status:'isolated_chromium_indexeddb_checks_passed',passed:browserGroups.length,groups:browserGroups},
    renderedUi:{status:'compiled_browser_ui_passed',passed:uiGroups.length,groups:uiGroups},
    storage:{provider:'browser_indexeddb',sourcePolicy,bundlePolicy,serverBackendRemoved:true},
    productionStatus:'blocked_external_acceptance',productionCertified:false,liveDeploymentVerified:false,actualCostVerified:false,
    externalGates:EXTERNAL_GATES.map(id=>({id,status:'unverified'}))};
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
    check(args.length===1 && ['web','combine'].includes(args[0]),'EVIDENCE_MODE_REQUIRED');
    const context=runtimeContext(env);
    const at=name=>join(env.RUNNER_TEMP,name);
    if(args[0]==='web') {
      const evidence=webEvidence(context,readBounded(at('bullioniq-node-tests.log')),
        parseJson(readBounded(at('bullioniq-static.json'))),parseJson(readBounded(at('bullioniq-source.json'))),
        parseJson(readBounded(at('bullioniq-bundle.json'))),parseJson(readBounded(at('bullioniq-browser.json'))),parseJson(readBounded(at('bullioniq-ui.json'))));
      check(typeof env.GITHUB_OUTPUT==='string' && isAbsolute(env.GITHUB_OUTPUT),'GITHUB_OUTPUT_REQUIRED');
      appendFileSync(env.GITHUB_OUTPUT,'evidence='+JSON.stringify(evidence)+'\n');
      console.log(JSON.stringify({status:'job_evidence_recorded',kind:evidence.kind,context}));
    } else {
      const result=combineEvidence(context,parseJson(env.BULLIONIQ_WEB_EVIDENCE),env.BULLIONIQ_WEB_RESULT);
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
