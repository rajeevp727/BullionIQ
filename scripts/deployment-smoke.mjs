const base = (process.env.BULLIONIQ_API_URL ?? '').replace(/\/$/, '');
if (!base) throw new Error('Set BULLIONIQ_API_URL to the deployed API origin.');

const requiredHeaders = [
  'x-content-type-options',
  'referrer-policy',
  'permissions-policy',
  'content-security-policy'
];
const failures = [];
async function get(path, token) {
  const response = await fetch(base + path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return response;
}

for (const path of ['/health', '/health/ready']) {
  const response = await get(path);
  if (!response.ok) failures.push(`${path} returned HTTP ${response.status}`);
  const body = await response.json().catch(() => ({}));
  if (path === '/health/ready' && body.status !== 'ready') failures.push('Readiness response is not ready');
  for (const header of requiredHeaders) {
    if (!response.headers.get(header)) failures.push(`${path} missing ${header}`);
  }
  if (new URL(base).protocol === 'https:' && !response.headers.get('strict-transport-security')) {
    failures.push(`${path} missing HSTS on HTTPS`);
  }
}

const anonymous = await get('/api/me/data');
if (anonymous.status !== 401) failures.push(`Unauthenticated data request expected 401, got ${anonymous.status}`);

const tokenA = process.env.BULLIONIQ_USER_A_TOKEN;
const tokenB = process.env.BULLIONIQ_USER_B_TOKEN;
if (tokenA) {
  const a = await get('/api/me/data', tokenA);
  if (!a.ok) failures.push(`User A data request returned HTTP ${a.status}`);
  else {
    const dataA = await a.json();
    if (!dataA.userId) failures.push('User A response is missing userId');
    if (tokenB) {
      const b = await get('/api/me/data', tokenB);
      if (!b.ok) failures.push(`User B data request returned HTTP ${b.status}`);
      else {
        const dataB = await b.json();
        if (!dataB.userId) failures.push('User B response is missing userId');
        if (dataA.userId === dataB.userId) failures.push('Two test tokens resolved to the same user ID');
      }
    }
  }
} else if (tokenB) {
  failures.push('Provide BULLIONIQ_USER_A_TOKEN when using BULLIONIQ_USER_B_TOKEN');
}

if (failures.length) {
  console.error('BullionIQ deployment smoke test FAILED');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log('BullionIQ deployment smoke test passed.');
  console.log(tokenA && tokenB
    ? 'Both authenticated identities returned distinct user IDs; read-only partition boundary smoke check passed.'
    : 'Health, readiness, security headers and anonymous API rejection passed. Set two test tokens for the two-account check.');
}
