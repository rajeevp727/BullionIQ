// Public shell only. Never cache account traffic, callbacks, token-bearing requests or exports.
const CACHE='bullioniq-public-v1';
const publicData=['/data/report.json','/data/observations.json','/icons/bullion-192.png'];
const bundle=/^\/assets\/[a-zA-Z0-9_-]+-[a-zA-Z0-9_-]{8,}\.(?:js|css)$/;
async function warm(existing) {
  const cache=await caches.open(CACHE);
  const index=existing || await fetch('/',{cache:'no-store',credentials:'omit',redirect:'error'});
  if(!index.ok)return;
  const html=await index.clone().text();
  const paths=[...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(m=>m[1]).filter(p=>bundle.test(p));
  if(!paths.some(p=>p.endsWith('.js')))return;
  await cache.addAll([...new Set([...paths,publicData[0],publicData[2]])].map(path=>new Request(path,{credentials:'omit',cache:'reload',redirect:'error'})));
  await cache.put('/',index);
}
self.addEventListener('install',event=>event.waitUntil(warm()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==self.location.origin||url.search||request.headers.has('authorization'))return;
  const path=url.pathname;
  if(path!=='/'&&!publicData.includes(path)&&!bundle.test(path))return;
  event.respondWith((async()=>{
    try {
      const response=await fetch(request);
      if(response.ok&&!response.redirected) {
        const copy=response.clone();
        try {
          const cache=await caches.open(CACHE);
          if(path==='/')await warm(copy);
          else await cache.put(path,copy);
        } catch { /* Cache failure must not block an online visit. */ }
      }
      return response;
    } catch(error) {
      const saved=await (await caches.open(CACHE)).match(path);
      if(!saved)throw error;
      if(path!==publicData[0])return saved;
      const headers=new Headers(saved.headers);
      headers.set('X-BullionIQ-Offline','true');
      return new Response(saved.body,{headers});
    }
  })());
});
