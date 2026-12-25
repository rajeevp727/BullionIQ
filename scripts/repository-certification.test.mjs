import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {GROUPS} from './dynamic-security.mjs';
import {parseNodeRegression,parseApiRegression,parseStaticReport,parseDynamicReport,webEvidence,apiEvidence,combineEvidence,EXTERNAL_GATES} from './repository-certification.mjs';

const ctx={commit:'a'.repeat(40),runId:'123456',attempt:'1',event:'push'};
const tap=(n,pass=n,fail=0,skip=0,cancelled=0,todo=0)=>
  ['# tests '+n,'# suites 0','# pass '+pass,'# fail '+fail,'# cancelled '+cancelled,'# skipped '+skip,'# todo '+todo,'# duration_ms 12'].join('\n');
const nodeLog=[tap(117),tap(168),tap(155)].join('\n');
const apiLog='Passed!  - Failed:     0, Passed:   165, Skipped:     0, Total:   165, Duration: 4 s - BullionIQ.Api.Tests.dll (net10.0)';
const staticReport=()=>({version:1,status:'passed_targeted_static_checks',findingCount:0,findings:[],
  counts:{javascript:42,dotnetSource:11,androidJava:3,androidManifest:1,workflows:5,credentialFiles:160}});
const dynamicReport=()=>({version:1,scope:'isolated_loopback_kestrel_https_unified_json_synthetic_identity',
  status:'passed_targeted_dynamic_checks',passed:15,total:15,liveDeploymentVerified:false,
  results:GROUPS.map(name=>({name,status:'passed'}))});
const sourcePolicy=()=>({version:1,scope:'tracked_runtime_and_private_layout',status:'passed_json_only_source_policy',findings:0,sourceFiles:68,templateFiles:4});
const apiGraph=()=>({version:1,scope:'restored_api_dependency_graph',status:'passed_json_only_api_graph',findings:0});
const make=()=>[webEvidence(ctx,nodeLog,staticReport(),sourcePolicy()),apiEvidence(ctx,apiLog,dynamicReport(),apiGraph())];

test('Node TAP parser preserves three distinct real suite counts',()=>{
  const result=parseNodeRegression(nodeLog);
  assert.equal(result.worker.tests,117); assert.equal(result.web.passed,168); assert.equal(result.operations.tests,155);
});
test('Node regressions fail closed for missing or extra suite summaries',()=>{
  assert.throws(()=>parseNodeRegression(tap(117)),/NODE_SUITE_COUNT_MISMATCH/);
  assert.throws(()=>parseNodeRegression(nodeLog+'\n'+tap(1)),/NODE_SUITE_COUNT_MISMATCH/);
  assert.throws(()=>parseNodeRegression(nodeLog.replace('# todo 0','')),/NODE_SUMMARY_INCOMPLETE/);
  assert.throws(()=>parseNodeRegression(nodeLog.replace('# fail 0','# fail 0\n# fail 0')),/MALFORMED_NODE_SUMMARY/);
});
test('reduced coverage, failed, skipped, cancelled or todo tests are rejected',()=>{
  for(const entry of [tap(116),tap(117,116,1),tap(117,116,0,1),tap(117,116,0,0,1),tap(117,116,0,0,0,1)])
    assert.throws(()=>parseNodeRegression([entry,tap(168),tap(155)].join('\n')),/REGRESSION_INCOMPLETE_OR_FAILED/);
});
test('API result authentic format and current framework must match exactly one summary',()=>{
  assert.equal(parseApiRegression(apiLog).passed,165);
  assert.throws(()=>parseApiRegression(apiLog+'\n'+apiLog),/API_SUMMARY_MISSING_OR_AMBIGUOUS/);
  assert.throws(()=>parseApiRegression(apiLog.replace('net10.0','net8.0')),/API_SUMMARY_MISSING_OR_AMBIGUOUS/);
  assert.throws(()=>parseApiRegression(apiLog.replace('Passed!','Failed!')),/API_SUMMARY_MISSING_OR_AMBIGUOUS/);
});
test('API omitted or skipped tests fail the coverage policy',()=>{
  assert.throws(()=>parseApiRegression(apiLog.replaceAll('165','164')),/REGRESSION_INCOMPLETE_OR_FAILED/);
  assert.throws(()=>parseApiRegression(apiLog.replace('Skipped:     0','Skipped:     1')),/REGRESSION_INCOMPLETE_OR_FAILED/);
});
test('static scan requires zero findings and minimum coverage of each source category',()=>{
  assert.equal(parseStaticReport(staticReport()).javascript,42);
  const s=staticReport();s.findings.push({rule:'SYNTHETIC'});assert.throws(()=>parseStaticReport(s),/STATIC_GATE_NOT_CLEAN/);
  const m=staticReport();m.counts.androidJava=0;assert.throws(()=>parseStaticReport(m),/STATIC_SCOPE_INCOMPLETE/);
  const n=staticReport();delete n.counts.workflows;assert.throws(()=>parseStaticReport(n),/STATIC_SCOPE_INVALID/);
});
test('dynamic report requires isolated scope and every distinct mandatory group',()=>{
  assert.deepEqual(parseDynamicReport(dynamicReport()),GROUPS);
  const r=dynamicReport();r.results[0].status='not_run';assert.throws(()=>parseDynamicReport(r),/DYNAMIC_GATE_INCOMPLETE/);
  const d=dynamicReport();d.results[0].name=d.results[1].name;assert.throws(()=>parseDynamicReport(d),/DYNAMIC_SCOPE_INCOMPLETE/);
  const l=dynamicReport();l.liveDeploymentVerified=true;assert.throws(()=>parseDynamicReport(l),/DYNAMIC_GATE_INCOMPLETE/);
});
test('combined same-run evidence passes repository only, never production',()=>{
  const [w,a]=make();const r=combineEvidence(ctx,w,a,'success','success');
  assert.equal(r.status,'repository_checks_passed');assert.equal(r.regression.total,605);
  assert.equal(r.dynamicSecurity.passed,15);assert.equal(r.staticSecurity.findings,0);
  assert.equal(r.productionStatus,'blocked_external_acceptance');assert.equal(r.productionCertified,false);
  assert.equal(r.liveDeploymentVerified,false);assert.equal(r.actualCostVerified,false);
  assert.equal(r.externalGates.length,EXTERNAL_GATES.length);assert.ok(r.externalGates.every(g=>g.status==='unverified'));
  assert.equal(r.storage.provider,'UnifiedJson');assert.equal(r.storage.realDataMigrationVerified,false);
  assert.equal(r.cosmos.status,'retired_runtime_legacy_migration_only');
});
test('upstream failure, skipped or cancelled jobs cannot combine',()=>{
  for(const status of ['failure','skipped','cancelled',undefined]){
    const [w,a]=make();assert.throws(()=>combineEvidence(ctx,w,a,status,'success'),/UPSTREAM_JOB_NOT_SUCCESSFUL/);
    assert.throws(()=>combineEvidence(ctx,w,a,'success',status),/UPSTREAM_JOB_NOT_SUCCESSFUL/);
  }
});
test('cross-commit, cross-run or cross-attempt evidence cannot be combined',()=>{
  for(const [k,v] of [['commit','b'.repeat(40)],['runId','7890'],['attempt','2'],['event','pull_request']]){
    const [w,a]=make();a.context={...ctx,[k]:v};assert.throws(()=>combineEvidence(ctx,w,a,'success','success'),/CI_CONTEXT_MISMATCH/);
  }
});
test('missing or tampered audit/build flags block certification',()=>{
  const [w,a]=make();w.npmHighSeverityAuditPassed=false;assert.throws(()=>combineEvidence(ctx,w,a,'success','success'),/REQUIRED_CHECK_NOT_PASSED/);
  const [w2,a2]=make();delete a2.apiReleaseBuildPassed;assert.throws(()=>combineEvidence(ctx,w2,a2,'success','success'),/API_EVIDENCE_INVALID/);
});
test('tampered evidence cannot introduce a production certification claim',()=>{
  const [w,a]=make();w.productionCertified=true;assert.throws(()=>combineEvidence(ctx,w,a,'success','success'),/WEB_EVIDENCE_INVALID/);
  const [w2,a2]=make();a2.regression.tests=0;assert.throws(()=>combineEvidence(ctx,w2,a2,'success','success'),/REGRESSION_INCOMPLETE_OR_FAILED/);
});
test('invalid CI metadata is rejected',()=>{
  for(const c of [{...ctx,commit:'main'},{...ctx,runId:'abc'},{...ctx,attempt:'0'},{...ctx,event:'schedule'}])
    assert.throws(()=>webEvidence(c,nodeLog,staticReport(),sourcePolicy()),/INVALID_|UNSUPPORTED_EVENT/);
});
test('CLI refuses local execution without printing caller-controlled contents',()=>{
  const cli=fileURLToPath(new URL('./repository-certification.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[cli,'combine'],{encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'false',BULLIONIQ_WEB_EVIDENCE:'private-marker'}});
  assert.equal(result.status,1);assert.match(result.stderr,/CI_EXECUTION_ONLY/);assert.ok(!result.stderr.includes('private-marker'));
});


test('JSON-only source and real restored API graph evidence are both mandatory and cannot assert real-data migration',()=>{
  assert.throws(()=>webEvidence(ctx,nodeLog,staticReport()),/JSON_SOURCE_POLICY_INCOMPLETE/);
  assert.throws(()=>apiEvidence(ctx,apiLog,dynamicReport()),/JSON_API_GRAPH_INCOMPLETE/);
  const [w,a]=make();w.sourcePolicy.findings=1;
  assert.throws(()=>combineEvidence(ctx,w,a,'success','success'),/JSON_SOURCE_POLICY_INCOMPLETE/);
  const [w2,a2]=make();a2.apiGraph.status='fake';
  assert.throws(()=>combineEvidence(ctx,w2,a2,'success','success'),/JSON_API_GRAPH_INCOMPLETE/);
  const [w3,a3]=make();a3.apiGraph.realDataMigrationVerified=true;
  assert.throws(()=>combineEvidence(ctx,w3,a3,'success','success'),/JSON_API_GRAPH_INCOMPLETE/);
});
