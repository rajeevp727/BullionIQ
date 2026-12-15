import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

test('market files are written to web data directory from worker workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bullion-store-'));
  try {
    const worker = join(root, 'apps', 'worker');
    const src = join(worker, 'src');
    await mkdir(src, { recursive: true });
    const modulePath = join(src, 'store.mjs');
    await copyFile(new URL('../src/store.js', import.meta.url), modulePath);
    const env = { ...process.env };
    delete env.BULLION_DATA_FILE;
    delete env.BULLION_REPORT_FILE;
    const row = { id: 'gold-2026-12-11', date: '2026-12-11', metal: 'gold', priceInrPerGram: 10000 };
    execFileSync(process.execPath, ['--input-type=module', '-e',
      'import { upsertObservations, saveReport } from ' + JSON.stringify(pathToFileURL(modulePath).href) +
      '; await upsertObservations(' + JSON.stringify([row]) + '); await saveReport({ status: "OK" });'
    ], { cwd: worker, env });
    const data = join(root, 'apps', 'web', 'public', 'data');
    assert.deepEqual(JSON.parse(await readFile(join(data, 'observations.json'), 'utf8')), [row]);
    assert.deepEqual(JSON.parse(await readFile(join(data, 'report.json'), 'utf8')), { status: 'OK' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('repeated imports update existing IDs without duplicates and preserve other observations', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bullion-idempotent-'));
  try {
    const modulePath = join(root, 'store.mjs');
    await copyFile(new URL('../src/store.js', import.meta.url), modulePath);
    const data = join(root, 'observations.json');
    const script = `
      import assert from 'node:assert/strict';
      import { upsertObservations } from ${JSON.stringify(pathToFileURL(modulePath).href)};
      const gold = {id:'gold-1',date:'2026-12-11',metal:'gold',priceInrPerGram:100};
      const silver = {id:'silver-1',date:'2026-12-11',metal:'silver',priceInrPerGram:10};
      assert.deepEqual(await upsertObservations([]), []);
      await upsertObservations([gold,silver]);
      const updated = {...gold,priceInrPerGram:110};
      assert.deepEqual(await upsertObservations([updated,updated]), [updated,silver]);
      assert.deepEqual(await upsertObservations([]), [updated,silver]);
    `;
    execFileSync(process.execPath,['--input-type=module','-e',script],{env:{...process.env,BULLION_DATA_FILE:data}});
    assert.equal(JSON.parse(await readFile(data,'utf8')).length,2);
  } finally { await rm(root,{recursive:true,force:true}); }
});
test('corrupted JSON fails rather than overwriting existing data', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bullion-corrupt-'));
  try {
    const modulePath = join(root,'store.mjs');
    await copyFile(new URL('../src/store.js',import.meta.url),modulePath);
    const data = join(root,'observations.json');
    const {writeFile} = await import('node:fs/promises');
    await writeFile(data,'{invalid');
    execFileSync(process.execPath,['--input-type=module','-e',`
      import assert from 'node:assert/strict';
      import {upsertObservations} from ${JSON.stringify(pathToFileURL(modulePath).href)};
      await assert.rejects(upsertObservations([]),SyntaxError);
    `],{env:{...process.env,BULLION_DATA_FILE:data}});
    assert.equal(await readFile(data,'utf8'),'{invalid');
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('invalid incoming observations and non-array stores fail without data loss', async () => {
  const root = await mkdtemp(join(tmpdir(), 'bullion-invalid-'));
  try {
    const modulePath = join(root,'store.mjs');
    await copyFile(new URL('../src/store.js',import.meta.url),modulePath);
    const data = join(root,'observations.json');
    execFileSync(process.execPath,['--input-type=module','-e',`
      import assert from 'node:assert/strict';
      import {readFile,writeFile} from 'node:fs/promises';
      import {upsertObservations} from ${JSON.stringify(pathToFileURL(modulePath).href)};
      const path = process.env.BULLION_DATA_FILE;
      const row = {id:'gold-1',date:'2026-12-11',metal:'gold',priceInrPerGram:100};
      await upsertObservations([row]);
      const before = await readFile(path,'utf8');
      for (const invalid of [null,{}, {...row,id:''}, {...row,date:'2026-02-30'}, {...row,metal:'copper'}, {...row,priceInrPerGram:0}, {...row,priceInrPerGram:NaN}]) {
        await assert.rejects(upsertObservations([invalid]), /Invalid incoming observation/);
        assert.equal(await readFile(path,'utf8'),before);
      }
      await assert.rejects(upsertObservations(null), /Invalid incoming observation/);
      await writeFile(path,'{}');
      await assert.rejects(upsertObservations([row]), /Invalid observation store/);
      assert.equal(await readFile(path,'utf8'),'{}');
    `],{env:{...process.env,BULLION_DATA_FILE:data}});
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('concurrent imports preserve both observations and unchanged writes preserve file identity',async()=>{
 const root=await mkdtemp(join(tmpdir(),'bullion-atomic-'));
 try{
  const modulePath=join(root,'store.mjs');
  await copyFile(new URL('../src/store.js',import.meta.url),modulePath);
  const data=join(root,'observations.json'), report=join(root,'report.json');
  execFileSync(process.execPath,['--input-type=module','-e',`
   import assert from 'node:assert/strict';
   import {stat,readdir} from 'node:fs/promises';
   import {upsertObservations,readObservations,saveReport} from ${JSON.stringify(pathToFileURL(modulePath).href)};
   const row={id:'a',metal:'gold',date:'2026-12-01',priceInrPerGram:100};
   await Promise.all([upsertObservations([row]),upsertObservations([{...row,id:'b',metal:'silver'}])]);
   assert.equal((await readObservations()).length,2);
   const first=await stat(process.env.BULLION_DATA_FILE);
   await upsertObservations([]);
   const second=await stat(process.env.BULLION_DATA_FILE);
   assert.equal(first.ino,second.ino);assert.equal(first.mtimeMs,second.mtimeMs);
   await assert.rejects(upsertObservations([null]));
   await upsertObservations([{...row,priceInrPerGram:101}]);
   assert.equal((await readObservations())[0].priceInrPerGram,101);
   await saveReport({status:'OK'});
   const r1=await stat(process.env.BULLION_REPORT_FILE);
   await saveReport({status:'OK'});
   assert.equal((await stat(process.env.BULLION_REPORT_FILE)).ino,r1.ino);
   assert.ok(!(await readdir(${JSON.stringify(root)})).some(x=>x.endsWith('.tmp')));
  `],{env:{...process.env,BULLION_DATA_FILE:data,BULLION_REPORT_FILE:report}});
 }finally{await rm(root,{recursive:true,force:true});}
});
