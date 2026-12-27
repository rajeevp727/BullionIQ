import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {GROUPS,UI_GROUPS,parseUiReport,parseNodeRegression,parseStaticReport,parseBrowserReport,webEvidence,combineEvidence,EXTERNAL_GATES} from './repository-certification.mjs';
const ctx={commit:'a'.repeat(40),runId:'123456',attempt:'1',event:'push'};
const tap=(n,pass=n,fail=0,skip=0,cancelled=0,todo=0)=>['# tests '+n,'# suites 0','# pass '+pass,'# fail '+fail,'# cancelled '+cancelled,'# skipped '+skip,'# todo '+todo,'# duration_ms 12'].join('\n');
const nodeLog=[tap(58),tap(146),tap(53)].join('\n');
const staticReport=()=>({version:1,status:'passed_targeted_static_checks',findingCount:0,findings:[],counts:{javascript:30,androidJava:3,androidManifest:1,workflows:5,credentialFiles:100}});
const browser=()=>({status:'passed_browser_indexeddb_checks',groups:[...GROUPS],liveDeploymentVerified:false});
const source=()=>({status:'passed_react_only_source_policy',sourceFiles:30,liveDeploymentVerified:false});
const bundle=()=>({status:'passed_react_only_bundle_policy',javascriptBundles:4,liveDeploymentVerified:false});
const ui=()=>({status:"passed_rendered_ui",groups:[...UI_GROUPS],liveDeploymentVerified:false,liveAuthVerified:false});
const make=()=>webEvidence(ctx,nodeLog,staticReport(),source(),bundle(),browser(),ui());
test('three complete passing TAP suites counted independently',()=>{const r=parseNodeRegression(nodeLog);assert.equal(r.worker.passed,58);assert.equal(r.web.passed,146);assert.equal(r.operations.passed,53);});
test('reject partial duplicated undersized failing skipped cancelled or todo regressions',()=>{
 for(const log of [tap(58),nodeLog+'\n'+tap(53),[tap(57),tap(146),tap(53)].join('\n'),[tap(58,57,1),tap(146),tap(53)].join('\n'),[tap(58,57,0,1),tap(146),tap(53)].join('\n'),[tap(58,57,0,0,1),tap(146),tap(53)].join('\n'),[tap(58,57,0,0,0,1),tap(146),tap(53)].join('\n')])assert.throws(()=>parseNodeRegression(log));
});
test('reject incomplete static scope or nonzero findings',()=>{assert.throws(()=>parseStaticReport({...staticReport(),findingCount:1}),/STATIC_GATE/);assert.throws(()=>parseStaticReport({...staticReport(),counts:{javascript:30}}),/STATIC_SCOPE/);});
test('require all distinct browser groups without live claims',()=>{
 assert.deepEqual(parseBrowserReport(browser()),GROUPS);
 for(const r of [{...browser(),groups:GROUPS.slice(1)},{...browser(),groups:[...GROUPS.slice(1),GROUPS[1]]},{...browser(),liveDeploymentVerified:true}])assert.throws(()=>parseBrowserReport(r));
});
test('source and bundle evidence are mandatory and no extra claims permitted',()=>{
 assert.throws(()=>webEvidence(ctx,nodeLog,staticReport(),undefined,bundle(),browser(),ui()),/SOURCE_POLICY/);
 assert.throws(()=>webEvidence(ctx,nodeLog,staticReport(),source(),undefined,browser(),ui()),/BUNDLE_POLICY/);
 assert.throws(()=>webEvidence(ctx,nodeLog,staticReport(),source(),{...bundle(),liveDeploymentVerified:true},browser(),ui()),/BUNDLE_POLICY/);
});
test('certification requires exact run identity and passed job',()=>{
 assert.throws(()=>combineEvidence({...ctx,runId:'123457'},make(),'success'),/CONTEXT_MISMATCH/);
 assert.throws(()=>combineEvidence(ctx,make(),'failure'),/UPSTREAM_JOB/);
 const e=make();e.webBuildPassed=false;assert.throws(()=>combineEvidence(ctx,e,'success'),/REQUIRED_CHECK/);
});
test('certification cannot assert production or actual cost',()=>{
 const result=combineEvidence(ctx,make(),'success');
 assert.equal(result.regression.total,257);assert.equal(result.browserSecurity.passed,20);
 assert.equal(result.productionCertified,false);assert.equal(result.actualCostVerified,false);
 assert.deepEqual(result.externalGates,EXTERNAL_GATES.map(id=>({id,status:'unverified'})));
 assert.deepEqual(Object.keys(result.builds),['webProduction']);
});
test('CLI rejects non-CI execution without publishing raw private environment',()=>{
 const script=fileURLToPath(new URL('./repository-certification.mjs',import.meta.url));
 const r=spawnSync(process.execPath,[script,'combine'],{encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'false',BULLIONIQ_WEB_EVIDENCE:'private-marker'}});
 assert.equal(r.status,1);assert.match(r.stderr,/CI_EXECUTION_ONLY/);assert.ok(!r.stderr.includes('private-marker'));
});

test('rendered UI certification rejects missing, partial or live auth claims',()=>{
 assert.deepEqual(parseUiReport(ui()),UI_GROUPS);
 assert.throws(()=>parseUiReport(undefined),/UI_RENDER_GATE/);
 assert.throws(()=>parseUiReport({...ui(),groups:UI_GROUPS.slice(1)}),/UI_RENDER_SCOPE/);
 assert.throws(()=>parseUiReport({...ui(),liveAuthVerified:true}),/UI_RENDER_GATE/);
 const e=make();e.uiGroups=[];assert.throws(()=>combineEvidence(ctx,e,'success'),/UI_RENDER_SCOPE/);
});
