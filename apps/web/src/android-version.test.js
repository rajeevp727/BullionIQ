import test from 'node:test';
import assert from 'node:assert/strict';
import {availableBuild,webBuild} from './android-version.js';
const stable={tag_name:'android-5',draft:false,prerelease:false,assets:[{state:'uploaded',name:'BullionIQ.apk',browser_download_url:'https://github.com/rajeevp727/BullionIQ/releases/download/android-5/BullionIQ.apk'}]};
test('only newer stable Android builds offer updates',()=>{
  assert.equal(availableBuild(stable,4),5);
  assert.equal(availableBuild(stable,5),null);
  assert.equal(availableBuild(stable,6),null);
  for(const patch of [{draft:true},{prerelease:true},{assets:[]},{tag_name:'android-7'}])
    assert.throws(()=>availableBuild({...stable,...patch},4));
});


test('web build fingerprints use both deployed entry assets and reject invalid shells',()=>{
  const doc=(js,css)=>({querySelector:s=>({getAttribute:()=>s.startsWith('script')?js:css})});
  const a=doc('/assets/index-AbCd1234.js','/assets/index-1234AbCd.css');
  const b=doc('/assets/index-AbCd1234.js','/assets/index-3456wxyz.css');
  assert.notEqual(webBuild(a),webBuild(b));
  assert.throws(()=>webBuild(doc('/src/main.jsx','/assets/index-1234AbCd.css')));
});
