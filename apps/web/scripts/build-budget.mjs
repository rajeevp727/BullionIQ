import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

export const budgets={initialJs:74.375*1024,totalJs:104.625*1024,css:6.03125*1024};
export function checkBudget(sizes,limits=budgets){
  const failures=Object.keys(limits).filter(k=>!Number.isFinite(sizes[k])||sizes[k]>limits[k]);
  if(failures.length)throw new Error('Build budget exceeded: '+failures.join(', '));
}
export async function measureBuild(directory){
  const html=await readFile(join(directory,'index.html'),'utf8');
  const assets=await readdir(join(directory,'assets'));
  const initial=new Set([...html.matchAll(/(?:src|href)=["'][^"']*assets\/([^"'?#]+\.js)["']/g)].map(m=>m[1]));
  if(!initial.size)throw new Error('No initial JavaScript entry found');
  const sizes={initialJs:0,totalJs:0,css:0};
  for(const file of assets){
    if(!/\.(js|css)$/.test(file))continue;
    const bytes=gzipSync(await readFile(join(directory,'assets',file))).length;
    if(file.endsWith('.css'))sizes.css+=bytes;
    else {sizes.totalJs+=bytes;if(initial.delete(file))sizes.initialJs+=bytes;}
  }
  if(initial.size||!sizes.initialJs||!sizes.css)throw new Error('Incomplete build assets');
  return sizes;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const sizes=await measureBuild(fileURLToPath(new URL('../dist/',import.meta.url)));
  console.log('Gzip bytes:',JSON.stringify(sizes),'limits:',JSON.stringify(budgets));
  checkBudget(sizes);
}
