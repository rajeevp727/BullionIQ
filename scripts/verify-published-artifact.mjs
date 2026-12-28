import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { origin, verifyDeployment } from './verify-deployment.mjs';

// Match the exact publication, not an Azure placeholder or previously deployed build.
export async function verifyPublishedArtifact(web, directory, request=fetch) {
  web=origin(web);
  const config=JSON.parse(await readFile(resolve(directory,'staticwebapp.config.json'),'utf8'));
  const expectedCsp=config.globalHeaders?.['Content-Security-Policy'];
  if(typeof expectedCsp!=='string')throw new Error('Missing expected hosting policy');
  const checks=await verifyDeployment(web,request,expectedCsp);
  const files=['index.html','offline.js','manifest.webmanifest','data/report.json','data/observations.json','icons/bullion-180.png','icons/bullion-192.png','icons/bullion-512.png'];
  const assets=await readdir(resolve(directory,'assets'),{withFileTypes:true});
  if(!assets.length || assets.some(entry=>!entry.isFile()))throw new Error('Incomplete static asset directory');
  files.push(...assets.map(entry=>'assets/'+entry.name));
  for(const file of files){
    let passed=false;
    try{
      const expected=await readFile(resolve(directory,file));
      const response=await request(web+'/'+(file==='index.html'?'':file),{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)});
      passed=response.status===200 && expected.equals(Buffer.from(await response.arrayBuffer()));
    }catch{}
    checks.push({name:'exact '+file,passed});
  }
  return checks;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{const checks=await verifyPublishedArtifact(process.argv[2],process.argv[3]);console.log(JSON.stringify({checks,staticPublicationVerified:checks.every(c=>c.passed),liveAuthVerified:false},null,2));if(checks.some(c=>!c.passed))process.exitCode=1;}
  catch{console.error('Publication verification failed');process.exitCode=1;}
}
