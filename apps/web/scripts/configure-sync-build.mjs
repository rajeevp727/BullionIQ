import { readFile,writeFile } from 'node:fs/promises';
import { validateSyncOrigin } from '../src/sync-api.js';
const origin=process.env.VITE_BULLIONIQ_SYNC_ORIGIN;
if(origin){
  const exact=validateSyncOrigin(origin);
  const file=new URL('../dist/staticwebapp.config.json',import.meta.url);
  const config=JSON.parse(await readFile(file,'utf8'));
  const base="connect-src 'self' https://auth.trisend.rajeevstech.in;";
  const csp=config.globalHeaders?.['Content-Security-Policy'];
  if(typeof csp!=='string'||!csp.includes(base))throw new Error('Missing exact default connection policy.');
  config.globalHeaders['Content-Security-Policy']=csp.replace(base,base.slice(0,-1)+' '+exact+';');
  await writeFile(file,JSON.stringify(config,null,2)+'\n');
}
