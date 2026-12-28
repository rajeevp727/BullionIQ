import test from 'node:test';
import assert from 'node:assert/strict';
import {availableBuild} from './android-version.js';
const stable={tag_name:'android-5',draft:false,prerelease:false,assets:[{state:'uploaded',name:'BullionIQ.apk',browser_download_url:'https://github.com/rajeevp727/BullionIQ/releases/download/android-5/BullionIQ.apk'}]};
test('only newer stable Android builds offer updates',()=>{
  assert.equal(availableBuild(stable,4),5);
  assert.equal(availableBuild(stable,5),null);
  assert.equal(availableBuild(stable,6),null);
  for(const patch of [{draft:true},{prerelease:true},{assets:[]},{tag_name:'android-7'}])
    assert.throws(()=>availableBuild({...stable,...patch},4));
});
