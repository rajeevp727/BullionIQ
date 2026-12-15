import { pathToFileURL } from 'node:url';

export function origin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.href !== url.origin + '/') throw new Error('Expected exact HTTPS origin');
  return url.origin;
}
export async function verifyDeployment(web, api, request = fetch) {
  web = origin(web); api = origin(api);
  const checks = [];
  async function probe(name, url, validate, headers = {}, method = 'GET') {
    try {
      const response = await request(url, { method, headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000) });
      const passed = Boolean(validate(response));
      await response.body?.cancel();
      checks.push({ name, passed });
    } catch { checks.push({ name, passed: false }); }
  }
  const secure = r => r.status === 200 && /(?:^|,)\s*no-store\s*(?:,|$)/i.test(r.headers.get('cache-control') || '') && r.headers.get('x-frame-options')?.toUpperCase() === 'DENY' && !r.headers.has('server') ;
  await probe('web HTTPS and CSP', web, r => r.status === 200 && Boolean(r.headers.get('content-security-policy')));
  await probe('API liveness', api + '/health', secure);
  await probe('API readiness', api + '/health/ready', secure);
  await probe('allowed CORS', api + '/health', r => r.status === 200 && r.headers.get('access-control-allow-origin') === web, { Origin: web });
  await probe('denied CORS', api + '/health', r => r.status === 200 && !r.headers.has('access-control-allow-origin'), { Origin: 'https://untrusted.invalid' });
  return checks;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const checks = await verifyDeployment(process.argv[2], process.argv[3]);
    console.log(JSON.stringify(checks, null, 2));
    if (checks.some(c => !c.passed)) process.exitCode = 1;
  } catch { console.error('Provide exact HTTPS web and API origins'); process.exitCode = 1; }
}
