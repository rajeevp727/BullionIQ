// Check the shared web and installed mobile entry point, without a live deployment.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
export async function verifyMobileFiles(directory, publicDirectory = directory) {
  const html=await readFile(resolve(directory,'index.html'),'utf8');
  const read=p=>readFile(resolve(publicDirectory,p));
  const manifest=JSON.parse(await read('manifest.webmanifest'));
  const config=JSON.parse(await read('staticwebapp.config.json'));
  assert.equal(manifest.id,'/');
  assert.equal(manifest.start_url,'/');
  assert.equal(manifest.scope,'/');
  assert.equal(manifest.display,'standalone');
  assert.equal(manifest.name,'BullionIQ');
  assert.match(html,/rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html,/rel="apple-touch-icon" sizes="180x180" href="\/icons\/bullion-180\.png"/);
  assert.match(html,/name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html,/viewport-fit=cover/);
  assert.deepEqual(manifest.icons,[192,512].map(size=>({src:'/icons/bullion-'+size+'.png',sizes:size+'x'+size,type:'image/png',purpose:'any'})));
  for(const size of [180,192,512]){
    const bytes=await read('icons/bullion-'+size+'.png');
    assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16),size);
    assert.equal(bytes.readUInt32BE(20),size);
  }
  assert(config.navigationFallback.exclude.includes('/manifest.webmanifest'));
  assert(config.navigationFallback.exclude.includes('/icons/*'));
  assert.equal(config.mimeTypes['.webmanifest'],'application/manifest+json');
  assert(!('shortcuts' in manifest) && !('share_target' in manifest));
  return {status:'passed_mobile_install_assets',physicalDeviceVerified:false};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await verifyMobileFiles(process.argv[2]||'apps/web/dist')));
