const base = (process.env.BULLIONIQ_API_URL ?? '').replace(/\/$/, '');
const tokenA = process.env.BULLIONIQ_USER_A_TOKEN;
const tokenB = process.env.BULLIONIQ_USER_B_TOKEN;

if (!base || !tokenA || !tokenB) {
  throw new Error('Set BULLIONIQ_API_URL and both dedicated test-account tokens.');
}
if (process.env.BULLIONIQ_ALLOW_TEST_DATA_OVERWRITE !== '1') {
  throw new Error('Use disposable test accounts and set BULLIONIQ_ALLOW_TEST_DATA_OVERWRITE=1. This test replaces their profile, targets and purchases.');
}

async function request(path, token, method = 'GET', body) {
  const response = await fetch(base + path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!response.ok) {
    throw new Error(`${method} ${path} returned HTTP ${response.status}: ${JSON.stringify(data)}`);
  }
  return data;
}

const marker = `acceptance-${Date.now()}`;
const payload = owner => ({
  profile: { name: `BullionIQ acceptance ${owner} ${marker}`, dob: null },
  targets: { gold: owner === 'A' ? 2 : 3, silver: owner === 'A' ? 200 : 300 },
  purchases: [{
    id: `acceptance-${owner}-${marker}`,
    metal: owner === 'A' ? 'gold' : 'silver',
    date: new Date().toISOString().slice(0, 10),
    weightGrams: 1,
    totalPaid: owner === 'A' ? 10000 : 2000
  }]
});

const aSaved = await request('/api/me/data', tokenA, 'PUT', payload('A'));
const bSaved = await request('/api/me/data', tokenB, 'PUT', payload('B'));
const aRead = await request('/api/me/data', tokenA);
const bRead = await request('/api/me/data', tokenB);

function assertOwnData(data, owner, other) {
  if (!data.purchases?.some(x => x.id === `acceptance-${owner}-${marker}`)) {
    throw new Error(`Account ${owner} cannot read its own acceptance purchase.`);
  }
  if (data.purchases.some(x => x.id === `acceptance-${other}-${marker}`)) {
    throw new Error(`Account ${owner} can read account ${other}'s purchase: isolation failure.`);
  }
  if (data.profile?.name !== `BullionIQ acceptance ${owner} ${marker}`) {
    throw new Error(`Account ${owner} profile read-back mismatch.`);
  }
}

assertOwnData(aRead, 'A', 'B');
assertOwnData(bRead, 'B', 'A');
if (aSaved.userId !== aRead.userId || bSaved.userId !== bRead.userId || aRead.userId === bRead.userId) {
  throw new Error('Verified identities were not stable and distinct.');
}
console.log('PASS: two dedicated test accounts completed independent PUT/GET round trips with no cross-account data leakage.');
console.log('WARNING: test accounts were overwritten with acceptance data; disposable accounts only.');
