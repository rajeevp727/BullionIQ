import { budgets,checkBudget } from '../apps/web/scripts/build-budget.mjs';
import { execFileSync } from 'node:child_process';
import { appendFileSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
export const GROUPS=Object.freeze([
 'two Chromium clients verify encrypted repository CRUD and duplicate suppression with simulated GitHub',
 'clean initialization and isolation','concurrent independent transactions preserve both purchases',
 'successful update retains previous version','stale concurrent edit rejected','successful delete persists one remaining purchase',
 'invalid mutation aborts without data loss','sign-out guard prevents queued write','different account cannot import exported JSON',
 'revision-bound restore with rollback','stale restore rejected','local reminder and preferences atomically persisted once',
 'exactly two serialized JSON records and no credentials','browser process restart preserves exact account data','single JSON object per account persisted',
 'plaintext migration preserves exact data','non-extractable device key','device key rotates with committed ciphertext','ciphertext tamper refuses overwrite','missing key refuses overwrite','portable encrypted backup requires separate key and identity',
 'historical archive protects only verified account records','historical archive stores authenticated ciphertext and nonextractable key','historical archive missing key retains new plaintext','encrypted historical recovery verified without ledger mutation','portable backup restores a separate synthetic ledger','missing canonical account with archive marker refuses empty seed','historical archive survives browser restart','browser repository encryption works across clients and rejects other accounts'
]);

export const UI_GROUPS=Object.freeze(['desktop dashboard and market','desktop sign-in settings and lazy purchase form','mobile dashboard and market','mobile sign-in settings and lazy purchase form']);
export function parseUiReport(report) {
  check(exactKeys(report,['status','groups','liveDeploymentVerified','liveAuthVerified'])&&report.status==='passed_rendered_ui'&&report.liveDeploymentVerified===false&&report.liveAuthVerified===false,'UI_RENDER_GATE_INCOMPLETE');
  check(Array.isArray(report.groups)&&report.groups.length===UI_GROUPS.length&&UI_GROUPS.every((name,index)=>report.groups[index]===name),'UI_RENDER_SCOPE_INCOMPLETE');
  return [...UI_GROUPS];
}
const MAX_BYTES = 2 * 1024 * 1024;
const MINIMUMS = Object.freeze({ worker: 58, web: 194, operations: 87 });
const STATIC_MINIMUMS = Object.freeze({ javascript: 51, androidJava: 3, androidManifest: 1, workflows: 6, credentialFiles: 148 });
const TAP_KEYS = ['tests','pass','fail','cancelled','skipped','todo'];
const integer = n => Number.isSafeInteger(n) && n >= 0;
const record = n => n !== null && typeof n === 'object' && !Array.isArray(n);
const check = (condition, code) => { if (!condition) throw new EvidenceError(code); };
class EvidenceError extends Error {}
const exactKeys = (value, keys) => record(value) && Object.keys(value).length === keys.length && keys.every(k=>Object.hasOwn(value,k));
const cleanLog = text => text.replace(/\x1b\[[0-9;]*m/g,'');
const validateContext = context => {
  check(exactKeys(context,['commit','runId','attempt','event','ref','publishProduction']), 'INVALID_CI_CONTEXT');
  check(typeof context.commit==='string' && /^[a-f0-9]{40}$/.test(context.commit), 'INVALID_COMMIT');
  check(typeof context.runId==='string' && /^[1-9]\d{0,19}$/.test(context.runId), 'INVALID_RUN_ID');
  check(typeof context.attempt==='string' && /^[1-9]\d{0,5}$/.test(context.attempt), 'INVALID_RUN_ATTEMPT');
  check(['pull_request','push','workflow_dispatch'].includes(context.event), 'UNSUPPORTED_EVENT');
  check(typeof context.publishProduction==='boolean','INVALID_RELEASE_INTENT');
  check(context.event==='pull_request'?/^refs\/pull\/\d+\/merge$/.test(context.ref):context.ref==='refs/heads/main','UNSUPPORTED_RELEASE_REF');
  check(context.event==='workflow_dispatch'||context.publishProduction===false,'UNAPPROVED_RELEASE_INTENT');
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
export function parseMobileReport(report){
  check(exactKeys(report,['status','physicalDeviceVerified'])&&report.status==='passed_mobile_install_assets'&&report.physicalDeviceVerified===false,'MOBILE_ASSET_GATE_INCOMPLETE');
  return report;
}
const validDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export function parseArtifactReport(report){
  check(exactKeys(report,['status','fileCount','manifestSha256','gzip','market','liveDeploymentVerified'])&&report.status==='passed_release_artifact_policy'&&report.liveDeploymentVerified===false&&integer(report.fileCount)&&report.fileCount>=10&&report.fileCount<=1000&&typeof report.manifestSha256==='string'&&/^[a-f0-9]{64}$/.test(report.manifestSha256),'RELEASE_ARTIFACT_INCOMPLETE');
  check(exactKeys(report.gzip,Object.keys(budgets))&&Object.values(report.gzip).every(x=>integer(x)&&x>0)&&report.gzip.totalJs>=report.gzip.initialJs,'RELEASE_BUDGET_INVALID');
  try{checkBudget(report.gzip);}catch{throw new EvidenceError('RELEASE_BUDGET_EXCEEDED');}
  const m=report.market;
  check(exactKeys(m,['reportDate','checkedIndiaDate','reportCurrent','observationCount','goldStatus','silverStatus','collectionMode','delayFromPrimaryMinutes'])&&validDay(m.reportDate)&&validDay(m.checkedIndiaDate)&&m.reportDate<=m.checkedIndiaDate&&m.reportCurrent===(m.reportDate===m.checkedIndiaDate)&&integer(m.observationCount)&&m.observationCount<=100000&&['OK','STALE_DATA','NO_DATA','INSUFFICIENT_HISTORY'].includes(m.goldStatus)&&['OK','STALE_DATA','NO_DATA','INSUFFICIENT_HISTORY'].includes(m.silverStatus)&&['local','manual','scheduled-primary','scheduled-recovery'].includes(m.collectionMode)&&(m.collectionMode.startsWith('scheduled-')?integer(m.delayFromPrimaryMinutes):m.delayFromPrimaryMinutes===null),'RELEASE_MARKET_EVIDENCE_INVALID');
  return report;
}
export function webEvidence(context,nodeLog,staticReport,sourcePolicy,bundlePolicy,browserReport,uiReport,mobileReport,artifactReport) {
  return {version:3,kind:'web',context:validateContext(context),regressions:parseNodeRegression(nodeLog),
    staticCounts:parseStaticReport(staticReport),sourcePolicy:validateSourcePolicy(sourcePolicy),
    bundlePolicy:validateBundlePolicy(bundlePolicy),browserGroups:parseBrowserReport(browserReport),uiGroups:parseUiReport(uiReport),
    mobileAssets:parseMobileReport(mobileReport),releaseArtifact:parseArtifactReport(artifactReport),
    npmHighSeverityAuditPassed:true,webBuildPassed:true,scriptsValidated:true};
}
export const EXTERNAL_GATES=Object.freeze([
  'deployed_static_web_https_and_security_headers','triSend_live_otp_identity_and_session_revocation',
  'google_microsoft_live_oauth_pkce_and_login_csrf','actual_browser_device_storage_lifecycle_and_account_switch',
  'live_market_feed_and_0800_ist_timing','private_json_export_restore_on_actual_device',
  'configured_android_apk_and_physical_device','installed_ios_web_app_and_physical_device','browser_accessibility_and_deployed_security_acceptance',
  'actual_inr_operating_cost_and_plan_limits','owner_end_to_end_acceptance','owner_github_token_scope_same_repo_live_sync_and_recovery','actual_key_recovery_and_historical_archive_migration','live_market_publication_without_software_release'
]);
export function combineEvidence(context,web,webResult) {
  validateContext(context);
  check(webResult==='success','UPSTREAM_JOB_NOT_SUCCESSFUL');
  check(exactKeys(web,['version','kind','context','regressions','staticCounts','sourcePolicy','bundlePolicy','browserGroups','uiGroups','mobileAssets','releaseArtifact','npmHighSeverityAuditPassed','webBuildPassed','scriptsValidated'])&&web.version===3&&web.kind==='web','WEB_EVIDENCE_INVALID');
  sameContext(web.context,context);
  check(web.npmHighSeverityAuditPassed===true&&web.webBuildPassed===true&&web.scriptsValidated===true,'REQUIRED_CHECK_NOT_PASSED');
  check(exactKeys(web.regressions,['worker','web','operations']),'NODE_SUITE_COUNT_MISMATCH');
  const regression=Object.fromEntries(['worker','web','operations'].map(name=>[name,validateCount(web.regressions[name],MINIMUMS[name])]));
  const staticCounts=validateStaticCounts(web.staticCounts),browserGroups=validateDynamicGroups(web.browserGroups);
  const uiGroups=parseUiReport({status:'passed_rendered_ui',groups:web.uiGroups,liveDeploymentVerified:false,liveAuthVerified:false});
  const sourcePolicy=validateSourcePolicy(web.sourcePolicy),bundlePolicy=validateBundlePolicy(web.bundlePolicy);
  const mobileAssets=parseMobileReport(web.mobileAssets),releaseArtifact=parseArtifactReport(web.releaseArtifact);
  const total=Object.values(regression).reduce((sum,r)=>sum+r.tests,0);
  return {version:3,scope:'react_only_repository_validation',status:'repository_checks_passed',context,
    regression:{total,passed:total,failed:0,skipped:0,suites:regression},
    builds:{webProduction:'passed'},dependencyAudits:{npm:'high_critical_gate_passed'},
    staticSecurity:{status:'targeted_checks_passed',findings:0,counts:staticCounts},
    browserSecurity:{status:'isolated_chromium_indexeddb_checks_passed',passed:browserGroups.length,groups:browserGroups},
    renderedUi:{status:'compiled_browser_ui_passed',passed:uiGroups.length,groups:uiGroups},
    mobileAssets,releaseArtifact,
    storage:{provider:'browser_indexeddb',encryption:'aes_256_gcm',optionalSharedProvider:'owner_only_same_repository_github_unverified',sourcePolicy,bundlePolicy,serverBackendRemoved:true},
    releaseControl:{manualMainApprovalRequested:context.event==='workflow_dispatch'&&context.publishProduction,automaticPublicationAllowed:false},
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
// GitHub event inputs are strings in the event payload; accept exact boolean
// representations only. A missing input is verification-only.
export function dispatchApproval(event,payload){
  if(event!=='workflow_dispatch')return false;
  const value=payload?.inputs?.publish_production;
  if(value===undefined||value===false||value==='false')return false;
  check(value===true||value==='true','INVALID_RELEASE_INTENT');
  return true;
}
function runtimeContext(env) {
  check(env.GITHUB_ACTIONS==='true','CI_EXECUTION_ONLY');
  const event=env.GITHUB_EVENT_NAME;
  if(event==='workflow_dispatch')check(typeof env.GITHUB_EVENT_PATH==='string'&&isAbsolute(env.GITHUB_EVENT_PATH),'EVENT_EVIDENCE_REQUIRED');
  const publishProduction=dispatchApproval(event,event==='workflow_dispatch'?parseJson(readBounded(env.GITHUB_EVENT_PATH)):null);
  const context=validateContext({commit:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,event,ref:env.GITHUB_REF,publishProduction});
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
        parseJson(readBounded(at('bullioniq-bundle.json'))),parseJson(readBounded(at('bullioniq-browser.json'))),parseJson(readBounded(at('bullioniq-ui.json'))),parseJson(readBounded(at('bullioniq-mobile.json'))),parseJson(readBounded(at('bullioniq-release-artifact.json'))));
      check(typeof env.GITHUB_OUTPUT==='string' && isAbsolute(env.GITHUB_OUTPUT),'GITHUB_OUTPUT_REQUIRED');
      appendFileSync(env.GITHUB_OUTPUT,'evidence='+JSON.stringify(evidence)+'\n');
      console.log(JSON.stringify({status:'job_evidence_recorded',kind:evidence.kind,context}));
    } else {
      const result=combineEvidence(context,parseJson(env.BULLIONIQ_WEB_EVIDENCE),env.BULLIONIQ_WEB_RESULT);
      const report=JSON.stringify(result,null,2)+'\n';
      writeFileSync(at('bullioniq-repository-validation.json'),report,{mode:0o600});
      check(typeof env.GITHUB_OUTPUT==='string'&&isAbsolute(env.GITHUB_OUTPUT),'GITHUB_OUTPUT_REQUIRED');
      appendFileSync(env.GITHUB_OUTPUT,'publish_approved='+String(result.releaseControl.manualMainApprovalRequested)+'\nartifact_sha256='+result.releaseArtifact.manifestSha256+'\n');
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
