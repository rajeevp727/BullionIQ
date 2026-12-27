import { pathToFileURL } from 'node:url';
export function origin(value) {
  const url=new URL(value);
  if(url.protocol!=='https:'||url.username||url.password||url.href!==url.origin+'/')throw new Error('Expected exact HTTPS origin');
  return url.origin;
}
export async function verifyDeployment(web,request=fetch) {
  web=origin(web);const checks=[];
  async function probe(name,path,validate){
    try {
      const response=await request(web+path,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
      const passed=Boolean(await validate(response));
      await response.body?.cancel();
      checks.push({name,passed});
    }catch{checks.push({name,passed:false});}
  }
  await probe('web HTTPS and security headers','/',r=>r.status===200&&r.headers.get('content-security-policy')?.includes("connect-src 'self' https://auth.trisend.rajeevstech.in;")&&r.headers.get('x-frame-options')?.toUpperCase()==='DENY'&&r.headers.get('x-content-type-options')?.toLowerCase()==='nosniff');
  for(const name of ['report','observations'])await probe('public '+name+' JSON','/data/'+name+'.json',r=>r.status===200&&r.headers.get('content-type')?.toLowerCase().includes('application/json'));
  return checks;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{const checks=await verifyDeployment(process.argv[2]);console.log(JSON.stringify(checks,null,2));if(checks.some(c=>!c.passed))process.exitCode=1;}
  catch{console.error('Provide the exact HTTPS static web origin');process.exitCode=1;}
}
