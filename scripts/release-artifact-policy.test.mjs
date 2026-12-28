import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,readFile,cp,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyReleaseArtifact,validateMarketSnapshot,validateHostingPolicy} from './release-artifact-policy.mjs';
const publicSource=fileURLToPath(new URL('../apps/web/public/',import.meta.url));
const readJson=async path=>JSON.parse(await readFile(path,'utf8'));
const report=await readJson(join(publicSource,'data/report.json')),observations=await readJson(join(publicSource,'data/observations.json'));
const now=new Date(Date.parse(report.collection.completedAt)+86400000);
async function fixture(t){
 const root=await mkdtemp(join(tmpdir(),'bullioniq-release-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const pub=join(root,'public'),dist=join(root,'dist');
 await cp(publicSource,pub,{recursive:true});await cp(pub,dist,{recursive:true});await mkdir(join(dist,'assets'));
 await writeFile(join(dist,'index.html'),'<script type="module" src="/assets/index-Abc12345.js"></script><link rel="stylesheet" href="/assets/index-Abc12345.css">');
 await writeFile(join(dist,'assets/index-Abc12345.js'),'export const x=1;');
 await writeFile(join(dist,'assets/index-Abc12345.css'),'body{color:black}');
 return {pub,dist,verify:options=>verifyReleaseArtifact(dist,pub,{now,...options})};
}
test('validated release provides exact artifact hash, gzip and historical market evidence',async t=>{
 const {verify,dist}=await fixture(t);const a=await verify();
 assert.equal(a.status,'passed_release_artifact_policy');assert.equal(a.fileCount,11);assert.equal(a.market.reportCurrent,false);assert.equal(a.liveDeploymentVerified,false);assert.match(a.manifestSha256,/^[a-f0-9]{64}$/);
 await writeFile(join(dist,'assets/index-Abc12345.js'),'export const x=2;');
 assert.notEqual((await verify()).manifestSha256,a.manifestSha256);
});
test('unrecognized public files, sourcemaps, directories and symlinks fail closed',async t=>{
 const {dist,verify}=await fixture(t);
 for(const path of ['private-export.json','assets/leaked-Abc12345.json','assets/index-Abc12345.js.map','.env']){
   await writeFile(join(dist,path),'synthetic private payload');await assert.rejects(verify,/ARTIFACT_UNEXPECTED_FILE/);await rm(join(dist,path));
 }
 await mkdir(join(dist,'hidden'));await assert.rejects(verify,/ARTIFACT_UNEXPECTED_DIRECTORY/);await rm(join(dist,'hidden'),{recursive:true});
 await symlink(join(dist,'index.html'),join(dist,'assets/link-Abc12345.js'));await assert.rejects(verify,/ARTIFACT_UNEXPECTED_FILE/);
});
test('changed bundled public file or missing entry-point asset fails',async t=>{
 const {dist,verify}=await fixture(t);
 await writeFile(join(dist,'data/report.json'),'{}');await assert.rejects(verify,/PUBLIC_FILE_MISMATCH/);
 await cp(join(publicSource,'data/report.json'),join(dist,'data/report.json'));
 await writeFile(join(dist,'index.html'),'<script src="/assets/missing-Abc12345.js"></script><link href="/assets/index-Abc12345.css">');
 await assert.rejects(verify,/ARTIFACT_ENTRYPOINT_INVALID/);
});
test('market snapshot matches deterministic independent analysis; unknown private fields or altered signals refuse',()=>{
 assert.equal(validateMarketSnapshot(observations,report,now).reportCurrent,false);
 const injected=structuredClone(observations);injected[0].privateNote='synthetic';assert.throws(()=>validateMarketSnapshot(injected,report,now),/MARKET_OBSERVATION_INVALID/);
 const altered=structuredClone(report);altered.gold.signal=altered.gold.signal==='BUY'?'WAIT':'BUY';assert.throws(()=>validateMarketSnapshot(observations,altered,now),/MARKET_REPORT_MISMATCH/);
 assert.throws(()=>validateMarketSnapshot([...observations,observations[0]],report,now),/MARKET_OBSERVATION_INVALID/);
 assert.throws(()=>validateMarketSnapshot(observations,report,new Date(Date.parse(report.generatedAt)-1)),/MARKET_SNAPSHOT_FUTURE/);
 const bad=structuredClone(report);bad.collection.extra='private';assert.throws(()=>validateMarketSnapshot(observations,bad,now),/MARKET_COLLECTION_INVALID/);
});
test('built hosting configuration is strict and optional sync origin bound to configured build',async t=>{
 const {pub,dist,verify}=await fixture(t);
 const source=await readJson(join(pub,'staticwebapp.config.json'));
 const csp=source.globalHeaders['Content-Security-Policy'];
 const bad=structuredClone(source);bad.globalHeaders['Content-Security-Policy']=csp.replace("script-src 'self'","script-src *");
 assert.throws(()=>validateHostingPolicy(bad,bad),/HOSTING_HEADERS_INVALID/);
 const configured=structuredClone(source),syncOrigin='https://auth.trisend.rajeevstech.in';
 configured.globalHeaders['Content-Security-Policy']=csp.replace("connect-src 'self' https://auth.trisend.rajeevstech.in https://api.github.com;","connect-src 'self' https://auth.trisend.rajeevstech.in "+syncOrigin+";");
 await writeFile(join(dist,'staticwebapp.config.json'),JSON.stringify(configured));
 await assert.rejects(verify,/HOSTING_HEADERS_INVALID/);
 await writeFile(join(dist,'staticwebapp.config.json'),JSON.stringify(source));
 await assert.rejects(()=>verify({syncOrigin}),/HOSTING_SYNC_ORIGIN_INVALID/);
 await assert.rejects(()=>verify({syncOrigin:'https://sync.example.workers.dev'}),/HOSTING_SYNC_ORIGIN_INVALID/);
});

test('certified artifact digest binds the later rebuild and rejects any changed bytes',async t=>{
 const {verify,dist}=await fixture(t);
 const digest=(await verify()).manifestSha256;
 assert.equal((await verify({expectedManifest:digest})).manifestSha256,digest);
 await assert.rejects(()=>verify({expectedManifest:'invalid'}),/CERTIFIED_ARTIFACT_MISMATCH/);
 await writeFile(join(dist,'assets/index-Abc12345.js'),'export const x=99;');
 await assert.rejects(()=>verify({expectedManifest:digest}),/CERTIFIED_ARTIFACT_MISMATCH/);
});
test('reject unexpected city fields, stale dates and unknown cities',()=>{
 const rate={date:report.asOfDate,gold24:12595,gold22:11545,gold18:9446,silver:160};
 for (const cities of [{hyderabad:{...rate,extra:'private'}},{hyderabad:{...rate,date:'2001-01-01'}},{unknown:rate}])
   assert.throws(()=>validateMarketSnapshot(observations,{...report,cities},now),/CITY_RATE_INVALID/);
});

test('release snapshot accepts only validated previous-day city rate history',()=>{
 const date=new Date(Date.parse(report.asOfDate)-86400000).toISOString().slice(0,10);
 const quote={date,gold24:12595,gold22:11545,gold18:9446,silver:160};
 const previousCityRates={gold:{hyderabad:quote},silver:{hyderabad:quote}};
 assert.equal(validateMarketSnapshot(observations,{...report,previousCityRates},now).reportCurrent,false);
 for(const invalid of [{...previousCityRates,extra:'private'},{gold:{hyderabad:{...quote,date:report.asOfDate}},silver:{}},{gold:{unknown:quote},silver:{}}])
   assert.throws(()=>validateMarketSnapshot(observations,{...report,previousCityRates:invalid},now),/PREVIOUS_CITY_RATE_INVALID/);
});
