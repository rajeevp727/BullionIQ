import { cities, validRate } from '../apps/worker/src/cities.js';
import { validPreviousCityRates, validComparisonRates } from '../apps/worker/src/city-history.js';
import { lstat,readdir,readFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { buildReport } from '../apps/worker/src/analysis.js';
import { collectionPlan,completeCollection,PRIMARY_CRON,RECOVERY_CRON,EXTRA_RECOVERY_SLOTS } from '../apps/worker/src/collection-schedule.js';
import { measureBuild,checkBudget } from '../apps/web/scripts/build-budget.mjs';
import { validFullCsp } from './verify-deployment.mjs';

const FIXED=['index.html','offline.js','manifest.webmanifest','staticwebapp.config.json','data/report.json','data/observations.json','icons/bullion-180.png','icons/bullion-192.png','icons/bullion-512.png'];
const ASSET=/^assets\/[a-zA-Z0-9_-]+-[a-zA-Z0-9_-]{8,}\.(?:js|css)$/;
const DIRECTORIES=new Set(['assets','data','icons']);
const MAX_FILE=64*1024*1024,MAX_TOTAL=128*1024*1024;
const require=(value,reason)=>{if(!value)throw new Error(reason);};
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const instant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const exactKeys=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const todayIndia=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const OBS_FIELDS=['id','date','metal','purity','priceInrPerGram','source','sourceUrl','sourceUnit','retrievedAt','includesGst','includesMakingCharges'];

export function validateMarketSnapshot(observations,report,now=new Date()){
  require(Array.isArray(observations)&&observations.length<=100000&&day(report?.asOfDate)&&instant(report.generatedAt),'MARKET_SNAPSHOT_INVALID');
  const today=todayIndia(now);
  require(report.asOfDate<=today&&Date.parse(report.generatedAt)<=now.getTime(),'MARKET_SNAPSHOT_FUTURE');
  const seen=new Set();
  for(const row of observations){
    require(exactKeys(row,OBS_FIELDS)&&['gold','silver'].includes(row.metal)&&day(row.date)&&row.date<=report.asOfDate&&row.id===row.metal+'-'+row.date+'-ibja-999'&&!seen.has(row.id)&&row.purity===999&&Number.isFinite(row.priceInrPerGram)&&row.priceInrPerGram>0&&row.source==='IBJA via India API'&&row.sourceUrl==='https://ibjarates.com/'&&row.sourceUnit===(row.metal==='gold'?'INR/10g':'INR/kg')&&instant(row.retrievedAt)&&Date.parse(row.retrievedAt)<=Date.parse(report.generatedAt)&&row.includesGst===false&&row.includesMakingCharges===false,'MARKET_OBSERVATION_INVALID');
    seen.add(row.id);
  }
  const c=report.collection;
  require(c&&instant(c.startedAt)&&instant(c.completedAt)&&['local','manual','scheduled-primary','scheduled-recovery'].includes(c.mode),'MARKET_COLLECTION_INVALID');
  const scheduled=c.mode.startsWith('scheduled-');
  const recoveryCron=Object.entries(EXTRA_RECOVERY_SLOTS).find(([,time])=>
    c.scheduledSlotAt===new Date(report.asOfDate+'T'+time+':00+05:30').toISOString())?.[0] || RECOVERY_CRON;
  const plan=collectionPlan({now:new Date(c.startedAt),trigger:scheduled?'schedule':c.mode==='manual'?'workflow_dispatch':'local',cron:scheduled?(c.mode==='scheduled-primary'?PRIMARY_CRON:recoveryCron):'',startDate:c.startDate});
  const completed=completeCollection(plan,new Date(c.completedAt));
  require(plan.today===report.asOfDate&&Date.parse(c.startedAt)<=Date.parse(report.generatedAt)&&Date.parse(report.generatedAt)<=Date.parse(c.completedAt)&&Date.parse(c.completedAt)<=now.getTime()&&isDeepStrictEqual(c,completed),'MARKET_COLLECTION_INVALID');
  const expected=buildReport(observations,report.asOfDate);
  expected.generatedAt=report.generatedAt;expected.collection=completed;
  if (Object.hasOwn(report,"cities")) {
    require(report.cities && typeof report.cities==="object" && !Array.isArray(report.cities) && Object.entries(report.cities).every(([key,row])=>Object.hasOwn(cities,key) && validRate(row,report.asOfDate)),"CITY_RATE_INVALID");
    expected.cities=report.cities;
  }
  if (Object.hasOwn(report,'previousCityRates')) {
    require(validPreviousCityRates(report.previousCityRates,report.asOfDate),'PREVIOUS_CITY_RATE_INVALID');
    expected.previousCityRates=report.previousCityRates;
  }
  if (Object.hasOwn(report,'cityComparisonRates')) {
    require(validComparisonRates(report.cityComparisonRates,report),'CITY_COMPARISON_INVALID');
    expected.cityComparisonRates=report.cityComparisonRates;
  }
  require(isDeepStrictEqual(expected,report),'MARKET_REPORT_MISMATCH');
  return {reportDate:report.asOfDate,checkedIndiaDate:today,reportCurrent:report.asOfDate===today,observationCount:observations.length,goldStatus:report.gold.status,silverStatus:report.silver.status,collectionMode:c.mode,delayFromPrimaryMinutes:c.delayFromPrimaryMinutes};
}
const HEADERS={'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(), geolocation=()','Strict-Transport-Security':'max-age=31536000'};
export function validateHostingPolicy(config,sourceConfig,syncOrigin=''){
  require(exactKeys(config,['navigationFallback','globalHeaders','mimeTypes'])&&exactKeys(config.globalHeaders,['Content-Security-Policy',...Object.keys(HEADERS)]),'HOSTING_POLICY_INVALID');
  require(isDeepStrictEqual(config.navigationFallback,{rewrite:'/index.html',exclude:['/assets/*','/data/*','/favicon.ico','/manifest.webmanifest','/icons/*']})&&isDeepStrictEqual(config.mimeTypes,{'.webmanifest':'application/manifest+json'}),'HOSTING_POLICY_INVALID');
  require(Object.entries(HEADERS).every(([name,value])=>config.globalHeaders[name]===value)&&validFullCsp(config.globalHeaders['Content-Security-Policy']),'HOSTING_HEADERS_INVALID');
  require(validFullCsp(sourceConfig?.globalHeaders?.['Content-Security-Policy'])&&sourceConfig.globalHeaders['Content-Security-Policy'].includes("connect-src 'self' https://auth.trisend.rajeevstech.in https://api.github.com;"),'HOSTING_SOURCE_INVALID');
  const expected=structuredClone(sourceConfig);
  require(!syncOrigin,'HOSTING_SYNC_ORIGIN_INVALID');
  require(isDeepStrictEqual(config,expected),'HOSTING_ARTIFACT_MISMATCH');
  return true;
}
async function boundedFile(path){
  const stat=await lstat(path);
  require(stat.isFile()&&!stat.isSymbolicLink()&&stat.nlink===1&&stat.size>0&&stat.size<=MAX_FILE,'ARTIFACT_FILE_INVALID');
  const bytes=await readFile(path);
  require(bytes.length===stat.size,'ARTIFACT_FILE_CHANGED');
  return bytes;
}
export async function verifyReleaseArtifact(directory,publicDirectory,{now=new Date(),syncOrigin='',expectedManifest=''}={}){
  const files=new Map();
  const root=await lstat(directory);
  require(root.isDirectory()&&!root.isSymbolicLink(),'ARTIFACT_DIRECTORY_INVALID');
  let total=0;
  async function walk(relative=''){
    for(const entry of await readdir(join(directory,relative),{withFileTypes:true})){
      const file=relative?relative+'/'+entry.name:entry.name;
      if(entry.isDirectory()){require(DIRECTORIES.has(file),'ARTIFACT_UNEXPECTED_DIRECTORY');await walk(file);continue;}
      require(entry.isFile()&&(FIXED.includes(file)||ASSET.test(file)),'ARTIFACT_UNEXPECTED_FILE');
      const bytes=await boundedFile(join(directory,file));total+=bytes.length;
      require(total<=MAX_TOTAL&&files.size<1000,'ARTIFACT_SIZE_LIMIT');
      files.set(file,bytes);
    }
  }
  await walk();
  require(FIXED.every(file=>files.has(file))&&[...files.keys()].some(x=>ASSET.test(x)&&x.endsWith('.js'))&&[...files.keys()].some(x=>ASSET.test(x)&&x.endsWith('.css')),'ARTIFACT_FILES_MISSING');
  for(const file of FIXED.filter(x=>!['index.html','staticwebapp.config.json'].includes(x))){
    require(files.get(file).equals(await boundedFile(join(publicDirectory,file))),'PUBLIC_FILE_MISMATCH');
  }
  const parse=bytes=>JSON.parse(bytes.toString('utf8'));
  validateHostingPolicy(parse(files.get('staticwebapp.config.json')),parse(await boundedFile(join(publicDirectory,'staticwebapp.config.json'))),syncOrigin);
  const market=validateMarketSnapshot(parse(files.get('data/observations.json')),parse(files.get('data/report.json')),now);
  // Ensure entry-point assets resolve to accepted files, in addition to the existing budget check.
  const html=files.get('index.html').toString('utf8');
  const links=[...html.matchAll(/(?:src|href)=["']\/?(assets\/[^"'?#]+)["']/g)].map(m=>m[1]);
  require(links.some(x=>x.endsWith('.js'))&&links.some(x=>x.endsWith('.css'))&&links.every(x=>files.has(x)),'ARTIFACT_ENTRYPOINT_INVALID');
  const gzip=await measureBuild(directory);checkBudget(gzip);
  const inventory=[...files].sort(([a],[b])=>a.localeCompare(b)).map(([file,bytes])=>({file,bytes:bytes.length,sha256:sha(bytes)}));
  const manifestSha256=sha(JSON.stringify(inventory));
  require(!expectedManifest||/^[a-f0-9]{64}$/.test(expectedManifest)&&expectedManifest===manifestSha256,'CERTIFIED_ARTIFACT_MISMATCH');
  return {status:'passed_release_artifact_policy',fileCount:inventory.length,manifestSha256,gzip,market,liveDeploymentVerified:false};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{console.log(JSON.stringify(await verifyReleaseArtifact('apps/web/dist','apps/web/public',{syncOrigin:process.env.VITE_BULLIONIQ_SYNC_ORIGIN||'',expectedManifest:process.env.BULLIONIQ_EXPECTED_ARTIFACT_SHA256||''})));}
  catch(error){console.error(JSON.stringify({status:'blocked_release_artifact',reason:/^[A-Z_]+$/.test(error.message)?error.message:'ARTIFACT_VALIDATION_FAILED'}));process.exitCode=1;}
}
