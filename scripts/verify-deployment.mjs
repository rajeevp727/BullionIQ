import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
export function origin(value) {
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.href!==url.origin+'/')throw new Error('Expected exact HTTPS origin');
  return url.origin;
}
export function validSyncConnectPolicy(csp) {
  const directives=typeof csp==='string'?csp.split(';').map(x=>x.trim()).filter(x=>x.startsWith('connect-src ')):[];
  if(directives.length!==1)return false;
  const parts=directives[0].split(/\s+/);
  if(parts.length!==3&&parts.length!==4)return false;
  if(parts[0]!=='connect-src'||parts[1]!=="'self'"||parts[2]!=='https://auth.trisend.rajeevstech.in')return false;
  if(parts.length===3)return true;
  try{const u=new URL(parts[3]);return u.origin===parts[3]&&u.protocol==='https:'&&/^[a-z0-9-]+(?:\.[a-z0-9-]+)+\.workers\.dev$/.test(u.hostname)&&!u.port;}catch{return false;}
}
const CSP_DIRECTIVES={
  'default-src':["'self'"],'script-src':["'self'"],'style-src':["'self'","'unsafe-inline'",'https://fonts.googleapis.com'],
  'font-src':["'self'",'https://fonts.gstatic.com'],'img-src':["'self'",'data:'],
  'frame-ancestors':["'none'"],'base-uri':["'none'"],'object-src':["'none'"],'form-action':["'self'"]
};
export function validFullCsp(csp){
  if(!validSyncConnectPolicy(csp))return false;
  const parts=csp.split(';').map(x=>x.trim()).filter(Boolean).map(x=>x.split(/\s+/));
  const names=parts.map(x=>x[0]);
  if(names.length!==Object.keys(CSP_DIRECTIVES).length+1||new Set(names).size!==names.length)return false;
  return Object.entries(CSP_DIRECTIVES).every(([name,values])=>{
    const actual=parts.find(x=>x[0]===name)?.slice(1);
    return actual&&isDeepStrictEqual([...actual].sort(),[...values].sort());
  });
}
// Verify the complete defense-in-depth policy, not just the connect-src directive.
export function validSecurityHeaders(headers,expectedCsp) {
  const csp=headers.get('content-security-policy');
  const directive=x=>x.split(';').map(v=>v.trim()).filter(Boolean).map(v=>v.split(/\s+/)).find(v=>v[0]==='connect-src');
  if(!validFullCsp(csp)||expectedCsp&&(!validFullCsp(expectedCsp)||!isDeepStrictEqual(directive(csp),directive(expectedCsp))))return false;
  const permissions=headers.get('permissions-policy')?.split(',').map(x=>x.trim()).sort();
  const hsts=headers.get('strict-transport-security')?.split(';').map(x=>x.trim().toLowerCase())??[];
  const age=hsts.filter(x=>/^max-age=\d+$/.test(x));
  return headers.get('x-frame-options')?.toUpperCase()==='DENY'&&headers.get('x-content-type-options')?.toLowerCase()==='nosniff'&&
    headers.get('referrer-policy')?.toLowerCase()==='no-referrer'&&isDeepStrictEqual(permissions,['camera=()','geolocation=()','microphone=()'])&&age.length===1&&Number.isSafeInteger(Number(age[0].split('=')[1]))&&Number(age[0].split('=')[1])>=31536000&&hsts.every(x=>/^max-age=\d+$/.test(x)||['includesubdomains','preload'].includes(x));
}
export async function verifyDeployment(web,request=fetch,expectedCsp) {
  web=origin(web);const checks=[];
  async function probe(name,path,validate){
    try {
      const response=await request(web+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
      const passed=Boolean(await validate(response));
      await response.body?.cancel();
      checks.push({name,passed});
    }catch{checks.push({name,passed:false});}
  }
  await probe('web HTTPS and security headers','/',r=>r.status===200&&validSecurityHeaders(r.headers,expectedCsp));
  for(const name of ['report','observations'])await probe('public '+name+' JSON','/data/'+name+'.json',r=>r.status===200&&r.headers.get('content-type')?.toLowerCase().includes('application/json'));
  return checks;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{const checks=await verifyDeployment(process.argv[2]);console.log(JSON.stringify(checks,null,2));if(checks.some(c=>!c.passed))process.exitCode=1;}
  catch{console.error('Provide the exact HTTPS static web origin');process.exitCode=1;}
}
