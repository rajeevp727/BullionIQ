import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {GROUPS,parseNodeRegression,parseStaticReport,parseBrowserReport,webEvidence,combineEvidence,EXTERNAL_GATES} from './repository-certification.mjs';
const ctx={commit:'a'.repeat(40),runId:'123456',attempt:'1',event:'push'};
const tap=(n,pass=n,fail=0,skip=0,cancelled=0,todo=0)=>['# tests '+n,'# suites 0','# pass '+pass,'# fail '+fail,'# cancelled '+cancelled,'# skipped '+skip,'# todo '+todo,'# duration_ms 12'].join('\n');
const nodeLog=[tap(58),tap(146),tap(46)].join('\n');
const staticReport=()=>({version:1,status:'passed_targeted_static_checks',findingCount:0,findings:[],counts:{javascript:30,androidJava:3,androidManifest:1,workflows:5,credentialFiles:100}});
const browser=()=>({status:'passed_browser_indexeddb_checks',groups:[...GROUPS],liveDeploymentVerified:false});
const source=()=>({status:'passed_react_only_source_policy',sourceFiles:30,liveDeploymentVerified:false});
const bundle=()=>({status:'passed_react_only_bundle_policy',javascriptBundles:4,liveDeploymentVerified:false});
const make=()=>webEvidence(ctx,nodeLog,staticReport(),source(),bundle(),browser());
test('three complete passing TAP suites counted independently',()=>{const r=parseNodeRegression(nodeLog);assert.equal(r.worker.passed,58);assert.equal(r.web.passed,146);assert.equal(r.operations.passed,46);});
test('reject partial duplicated undersized failing skipped cancelled or todo regressions',()=>{
 for(const log of [tap(58),nodeLog+'\n'+tap(46),[tap(57),tap(146),tap(46)].join('\n'),[tap(58,57,1),tap(146),tap(46)].join('\n'),[tap(58,57,0,1),tap(146),tap(46)].join('\n'),[tap(58,57,0,0,1),tap(146),tap(46)].join('\n'),[tap(58,57,0,0,0,1),tap(146),tap(46)].join('\n')])assert.throws(()=>parseNodeRegression(log));
});
test('reject incomplete static scope or nonzero findings',()=>{assert.throws(()=>parseStaticReport({...staticReport(),findingCount:1}),/STATIC_GATE/);assert.throws(()=>parseStaticReport({...staticReport(),counts:{javascript:30}}),/STATIC_SCOPE/);});
test('require all distinct browser groups without live claims',()=>{
 assert.deepEqual(parseBrowserReport(browser()),GROUPS);
 for(const r of [{...browser(),groups:GROUPS.slice(1)},{...browser(),groups:[...GROUPS.slice(1),GROUPS[1]]},{...browser(),liveDeploymentVerified:true}])assert.throws(()=>parseBrowserReport(r));
});
test('source and bundle evidence are mandatory and no extra claims permitted',()=>{
 assert.throws(()=>webEvidence(ctx,nodeLog,staticReport(),undefined,bundle(),browser()),/SOURCE_POLICY/);
 assert.throws(()=>webEvidence(ctx,nodeLog,staticReport(),source(),undefined,browser()),/BUNDLE_POLICY/);
 assert.throws(()=>webEvidence(ctx,nodeLog,staticReport(),source(),{...bundle(),liveDeploymentVerified:true},browser()),/BUNDLE_POLICY/);
});
test('certification requires exact run identity and passed job',()=>{
 assert.throws(()=>combineEvidence({...ctx,runId:'123457'},make(),'success'),/CONTEXT_MISMATCH/);
 assert.throws(()=>combineEvidence(ctx,make(),'failure'),/UPSTREAM_JOB/);
 const e=make();e.webBuildPassed=false;assert.throws(()=>combineEvidence(ctx,e,'success'),/REQUIRED_CHECK/);
});
test('certification cannot assert production or actual cost',()=>{
 const result=combineEvidence(ctx,make(),'success');
 assert.equal(result.regression.total,250);assert.equal(result.browserSecurity.passed,14);
 assert.equal(result.productionCertified,false);assert.equal(result.actualCostVerified,false);
 assert.deepEqual(result.externalGates,EXTERNAL_GATES.map(id=>({id,status:'unverified'})));
 assert.deepEqual(Object.keys(result.builds),['webProduction']);
});
test('CLI rejects non-CI execution without publishing raw private environment',()=>{
 const script=fileURLToPath(new URL('./repository-certification.mjs',import.meta.url));
 const r=spawnSync(process.execPath,[script,'combine'],{encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'false',BULLIONIQ_WEB_EVIDENCE:'private-marker'}});
 assert.equal(r.status,1);assert.match(r.stderr,/CI_EXECUTION_ONLY/);assert.ok(!r.stderr.includes('private-marker'));
});
