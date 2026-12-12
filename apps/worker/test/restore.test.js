import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const script=fileURLToPath(new URL('../../../scripts/restore-market-data.mjs',import.meta.url));
test('restore validates canonical data, dry runs and applies only valid backups',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bullion-restore-'));
 try {
 const data=join(dir,'target-observations.json'), report=join(dir,'target-report.json');
 const rows=['gold','silver'].map(metal=>({id:metal+'-1',metal,date:'2026-12-11',priceInrPerGram:100}));
 const analysis={gold:{status:'OK'},silver:{status:'OK'}};
 const run=(apply=false)=>spawnSync(process.execPath,[script,dir,...(apply?['--apply']:[])],{encoding:'utf8',env:{...process.env,BULLION_DATA_FILE:data,BULLION_REPORT_FILE:report}});
 await writeFile(data,'old');await writeFile(report,'old');
 await writeFile(join(dir,'observations.json'),JSON.stringify(rows));
 await writeFile(join(dir,'report.json'),JSON.stringify(analysis));
 assert.equal(run().status,0);assert.equal(await readFile(data,'utf8'),'old');assert.equal(await readFile(report,'utf8'),'old');
 assert.equal(run(true).status,0);
 assert.deepEqual(JSON.parse(await readFile(data,'utf8')),rows);assert.deepEqual(JSON.parse(await readFile(report,'utf8')),analysis);
 for(const invalid of [[rows[0],rows[0]],[{...rows[0],priceInrPerGram:0}],[{...rows[0],date:'2026-02-30'}],{}]){
 await writeFile(join(dir,'observations.json'),JSON.stringify(invalid));
 assert.notEqual(run(true).status,0);assert.deepEqual(JSON.parse(await readFile(data,'utf8')),rows);
 }
 await writeFile(join(dir,'observations.json'),JSON.stringify(rows));
 await writeFile(join(dir,'report.json'),'{}');
 assert.notEqual(run(true).status,0);assert.deepEqual(JSON.parse(await readFile(report,'utf8')),analysis);
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('restore preflights both destinations before replacing either file',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'bullion-restore-failure-'));
 try {
 const {mkdir}=await import('node:fs/promises');
 const data=join(dir,'target-data.json'),report=join(dir,'target-report');
 await writeFile(data,'original observations');
 await mkdir(report);
 await writeFile(join(dir,'observations.json'),JSON.stringify([{id:'gold-1',metal:'gold',date:'2026-12-11',priceInrPerGram:100}]));
 await writeFile(join(dir,'report.json'),JSON.stringify({gold:{status:'OK'},silver:{status:'OK'}}));
 const run=spawnSync(process.execPath,[script,dir,'--apply'],{encoding:'utf8',env:{...process.env,BULLION_DATA_FILE:data,BULLION_REPORT_FILE:report}});
 assert.notEqual(run.status,0);
 assert.match(run.stderr,/regular file/);
 assert.equal(await readFile(data,'utf8'),'original observations');
 }finally{await rm(dir,{recursive:true,force:true});}
});
