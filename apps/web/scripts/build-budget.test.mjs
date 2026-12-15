import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {checkBudget,measureBuild,budgets} from './build-budget.mjs';
test('budget accepts exact boundary and rejects oversized or missing metrics',()=>{
 checkBudget({...budgets});
 for(const key of Object.keys(budgets)){
  assert.throws(()=>checkBudget({...budgets,[key]:budgets[key]+1}),/budget exceeded/);
  assert.throws(()=>checkBudget({...budgets,[key]:undefined}),/budget exceeded/);
 }
});
test('measure build distinguishes initial and lazy JS and includes CSS',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'bullion-budget-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 await mkdir(join(dir,'assets'));
 await writeFile(join(dir,'index.html'),'<script type="module" src="/assets/main.js"></script><link rel="modulepreload" href="/assets/shared.js">');
 const files={'main.js':'entry','shared.js':'shared','lazy.js':'lazy','style.css':'body{}'};
 for(const [name,body] of Object.entries(files))await writeFile(join(dir,'assets',name),body);
 const z=k=>gzipSync(files[k]).length;
 assert.deepEqual(await measureBuild(dir),{initialJs:z('main.js')+z('shared.js'),totalJs:z('main.js')+z('shared.js')+z('lazy.js'),css:z('style.css')});
 await writeFile(join(dir,'index.html'),'<script src="/assets/missing.js"></script>');
 await assert.rejects(measureBuild(dir),/Incomplete/);
});
