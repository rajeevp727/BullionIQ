import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { access, lstat, readdir, mkdtemp, readFile, writeFile, rm, link, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MARKER, filename, UnifiedAccountStore } from '../apps/worker/src/unified-account-store.js';
import { createUnifiedBackup, restoreUnifiedBackup } from './unified-backup.mjs';
import { initializeEmptyRoot } from './unified-initialize.mjs';

const HOST = '127.0.0.1';
const ALLOWED = 'https://app.example.test';
const DATA = '/api/me/data', BACKUP = '/api/me/backup', PREFS = '/api/me/alerts/preferences', HISTORY = '/api/me/alerts/history';
const ALICE = 'f80-alice-synthetic-token', BOB = 'f80-bob-synthetic-token';
const QUERY_MARKER = 'f80-sensitive-query-marker', PRIVATE_MARKER = 'f80-alice-private-marker';
const MAX_RESPONSE = 2 * 1024 * 1024;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
class CheckFailure extends Error {}
const check = (condition, code) => { if (!condition) throw new CheckFailure(code); };
const json = r => { try { return JSON.parse(r.body); } catch { throw new CheckFailure('INVALID_JSON_RESPONSE'); } };
const expect = (r, status) => { check(r.status === status, 'EXPECTED_' + status + '_ACTUAL_' + r.status); return r; };
const auth = token => ({ Authorization: 'Bearer ' + token });
function safeHeaders(r, privatePath = true) {
  if (privatePath) check(/\bno-store\b/i.test(r.headers['cache-control'] ?? ''), 'NO_STORE_MISSING');
  check(r.headers['server'] === undefined, 'SERVER_HEADER_EXPOSED');
  check(r.headers['x-content-type-options'] === 'nosniff', 'NOSNIFF_MISSING');
  check(r.headers['x-frame-options'] === 'DENY', 'FRAME_DENY_MISSING');
  check(r.headers['referrer-policy'] === 'no-referrer', 'REFERRER_POLICY_MISSING');
  check(/frame-ancestors 'none'/.test(r.headers['content-security-policy'] ?? ''), 'CSP_MISSING');
  check(/max-age=31536000/i.test(r.headers['strict-transport-security'] ?? ''), 'HSTS_MISSING');
  check(/^[0-9a-f]{32}$/.test(r.headers['x-correlation-id'] ?? ''), 'CORRELATION_ID_INVALID');
  return r;
}

export function parseListeningLine(line) {
  let message = line;
  try { const record = JSON.parse(line); message = record.Message ?? record.message ?? ''; } catch { /* raw lifetime log */ }
  const match = typeof message === 'string' && message.match(/^Now listening on: (https?):\/\/127\.0\.0\.1:(\d{1,5})\s*$/);
  if (!match) return null;
  const port = Number(match[2]);
  return port > 0 && port <= 65535 ? { protocol: match[1], port } : null;
}

// The transport has no host/origin/target argument, never follows redirects and only
// connects via the explicitly loopback-bound fixture port. Certificate validation stays enabled.
export function requestLoopback({ port, path, method = 'GET', headers = {}, body, cert, timeoutMs = 8000 }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//') || /[\r\n]/.test(path))
    return Promise.reject(new CheckFailure('INVALID_LOOPBACK_REQUEST'));
  return new Promise((resolve, reject) => {
    const buffer = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const requestHeaders = Array.isArray(headers) ? [...headers, 'Host', HOST + ':' + port] : { ...headers };
    if (buffer !== undefined) {
      if (Array.isArray(requestHeaders)) requestHeaders.push('Content-Length', String(buffer.length));
      else requestHeaders['Content-Length'] = String(buffer.length);
    }
    const perform = cert ? httpsRequest : httpRequest;
    const request = perform({ hostname: HOST, port, path, method, headers: requestHeaders, agent: false,
      ...(cert ? { ca: cert, minVersion: 'TLSv1.2' } : {}), signal: AbortSignal.timeout(timeoutMs) }, response => {
      let size = 0;
      const chunks = [];
      response.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_RESPONSE) { response.destroy(); reject(new CheckFailure('RESPONSE_LIMIT_EXCEEDED')); }
        else chunks.push(chunk);
      });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks).toString('utf8') }));
      response.on('error', () => reject(new CheckFailure('LOOPBACK_RESPONSE_FAILED')));
    });
    request.on('error', () => reject(new CheckFailure('LOOPBACK_REQUEST_FAILED')));
    request.end(buffer);
  });
}

export async function createIdentityStub() {
  const state = { health: true, authCalls: 0, redirectTrapCalls: 0, unexpectedCalls: 0 };
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, value) => { res.statusCode = status; res.end(JSON.stringify(value)); };
    if (req.method !== 'GET') { state.unexpectedCalls++; return send(405, {}); }
    if (req.url === '/health') return send(state.health ? 200 : 503, { status: state.health ? 'healthy' : 'down' });
    if (req.url === '/redirect-trap') { state.redirectTrapCalls++; return send(200, {}); }
    if (req.url !== '/auth/me') { state.unexpectedCalls++; return send(404, {}); }
    state.authCalls++;
    const token = req.headers.authorization;
    if (token === 'Bearer f80-redirect') {
      res.statusCode = 302;
      res.setHeader('Location', 'http://' + HOST + ':' + server.address().port + '/redirect-trap');
      return res.end();
    }
    if (token === 'Bearer f80-malformed-provider') { res.statusCode = 200; return res.end('{'); }
    if (token === 'Bearer f80-provider-unavailable') return send(503, { error: 'f80-provider-private-detail' });
    const id = token === 'Bearer ' + ALICE ? 'f80-alice' :
      token === 'Bearer ' + BOB ? 'f80-bob' :
      token === 'Bearer f80-wrong-app' || token === 'Bearer f80-wrong-role' ? 'f80-invalid' : null;
    if (!id) return send(401, {});
    return send(200, { userId: id, email: id + '@example.test',
      appId: token === 'Bearer f80-wrong-app' ? 'other-app' : 'bullioniq',
      role: token === 'Bearer f80-wrong-role' ? 'OtherRole' : 'BullionIQ',
      emailVerified: id === 'f80-alice' });
  });
  server.requestTimeout = 6000;
  server.headersTimeout = 5000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, HOST, resolve); });
  return {
    port: server.address().port, state,
    close: async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  };
}

function isolatedEnv(root) {
  const env = {};
  for (const key of ['PATH', 'Path', 'DOTNET_ROOT', 'DOTNET_ROOT_X64', 'DOTNET_ROOT_ARM64', 'LD_LIBRARY_PATH', 'SystemRoot', 'WINDIR', 'TMPDIR', 'TEMP', 'TMP'])
    if (process.env[key]) env[key] = process.env[key];
  return { ...env, HOME: root, USERPROFILE: root, DOTNET_CLI_HOME: root, DOTNET_NOLOGO: '1', DOTNET_CLI_TELEMETRY_OPTOUT: '1',
    DOTNET_ENVIRONMENT: 'Development', ASPNETCORE_ENVIRONMENT: 'Development' };
}

async function startFixture(root, dll, stub, existingStorage = null) {
  const runtime = await mkdtemp(join(root,'runtime-')), storage = existingStorage ?? join(root,'private');
  if (!existingStorage) {
    const initialized=await initializeEmptyRoot(storage,{apply:true,offline:true,confirmedNoData:true});
    check(initialized.initialized&&initialized.accounts===0,'CLEAN_INITIALIZATION_FAILED');
  }
  const key = join(runtime, 'key.pem'), certificate = join(runtime, 'certificate.pem'), pfx = join(runtime, 'certificate.pfx');
  const password = randomBytes(24).toString('hex');
  const env = isolatedEnv(root);
  // One-day, throwaway loopback certificate. No system trust-store modification.
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-sha256', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
    '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', certificate],
  { env, cwd: root, stdio: 'ignore', timeout: 15000 });
  execFileSync('openssl', ['pkcs12', '-export', '-inkey', key, '-in', certificate, '-out', pfx, '-passout', 'env:F80_CERT_PASSWORD'],
    { env: { ...env, F80_CERT_PASSWORD: password }, cwd: root, stdio: 'ignore', timeout: 15000 });
  const cert = await readFile(certificate);
  const child = spawn('dotnet', [dll], { cwd: runtime, stdio: ['ignore','pipe','pipe'], env: {
    ...env, Storage__Provider: 'UnifiedJson', Storage__JsonDirectory: storage,
    TriSend__BaseUrl: 'http://' + HOST + ':' + stub.port, Cors__AllowedOrigins__0: ALLOWED,
    Kestrel__Endpoints__Http__Url: 'http://' + HOST + ':0',
    Kestrel__Endpoints__Https__Url: 'https://' + HOST + ':0',
    Kestrel__Endpoints__Https__Certificate__Path: pfx,
    Kestrel__Endpoints__Https__Certificate__Password: password
  } });
  const ports = {};
  let log = '', pending = '', logOverflow = false, exited = false;
  child.on('error', () => { exited = true; });
  const exit = new Promise(resolve => child.once('close', () => { exited = true; resolve(); }));
  const collect = (chunk, parsePort) => {
    if (log.length + chunk.length > 2 * 1024 * 1024) { logOverflow = true; return; }
    const raw = chunk.toString('utf8');
    log += raw;
    if (parsePort) {
      pending += raw;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) {
        const result = parseListeningLine(line);
        if (result) ports[result.protocol] = result.port;
      }
    }
  };
  child.stdout.on('data', chunk => collect(chunk, true));
  child.stderr.on('data', chunk => collect(chunk, false));
  const stop = async () => {
    if (!exited) child.kill('SIGTERM');
    await Promise.race([exit, delay(3000)]);
    if (!exited) { child.kill('SIGKILL'); await Promise.race([exit, delay(3000)]); }
    check(exited, 'FIXTURE_PROCESS_CLEANUP_FAILED');
  };
  try {
    for (let i = 0; i < 150 && !(ports.http && ports.https); i++) {
      check(!exited && !logOverflow, 'FIXTURE_STARTUP_FAILED');
      await delay(100);
    }
    // These ports must be emitted by this child; no guessed ports or external fallback.
    check(ports.http && ports.https && ports.http !== ports.https, 'FIXTURE_LISTEN_TIMEOUT');
    return { ports, cert, stop, storage, logs: () => { check(!logOverflow, 'FIXTURE_LOG_LIMIT_EXCEEDED'); return log; } };
  } catch (error) { await stop(); throw error; }
}

const payload = (revision, name = PRIVATE_MARKER) => ({
  revision, id: 'f80-bob', userId: 'f80-bob', email: 'spoof@example.test',
  profile: { name, dob: '1996-01-01' }, targets: { gold: 2, silver: 200 },
  purchases: [{ id: 'f80-purchase', metal: 'gold', date: '2026-12-01', weightGrams: 1, totalPaid: 100 }]
});
const preference = (enabled, emailDelivery = false) => ({
  gold: { enabled, dipPct: 5 }, silver: { enabled: false, dipPct: 5 }, monthlyReminder: false, emailDelivery
});

export const GROUPS = Object.freeze([
  'https_transport_and_redirect', 'wire_headers_and_correlation', 'cors_exact_origin', 'anonymous_private_routes',
  'invalid_identity_and_redirect', 'two_account_data_isolation', 'invalid_payload_and_revision', 'request_size_limit',
  'backup_account_isolation', 'alert_consent_and_history_isolation', 'dependency_readiness', 'sensitive_log_redaction',
  'cross_runtime_concurrent_account_writes', 'private_file_integrity_and_restart', 'encrypted_backup_restore_restart',
  'clean_initialization_without_phantom_accounts'
]);

async function verifyFixture(fixture, stub, runGroup) {
  const call = (path, { method = 'GET', token, headers = {}, body } = {}) => {
    const requestHeaders = Array.isArray(headers) ? headers : { ...headers, ...(token ? auth(token) : {}), ...(body !== undefined && !Object.keys(headers).some(k => k.toLowerCase() === 'content-type') ? {'Content-Type':'application/json'} : {}) };
    return requestLoopback({ port: fixture.ports.https, cert: fixture.cert, path, method, headers: requestHeaders, body });
  };
  const put = (path, token, body, headers) => call(path, { method: 'PUT', token, body, headers });
  const getData = async token => json(safeHeaders(expect(await call(DATA, { token }), 200)));
  let first, current, bob;
  await runGroup(GROUPS[0], async () => {
    const r = await requestLoopback({ port: fixture.ports.http, path: '/health' });
    check([307, 308].includes(r.status), 'HTTPS_REDIRECT_REQUIRED');
    check(r.headers.location === 'https://' + HOST + ':' + fixture.ports.https + '/health', 'HTTPS_REDIRECT_DESTINATION_INVALID');
    safeHeaders(expect(await call('/health'), 200));
    // An unrelated trust store is not allowed to authenticate our synthetic certificate.
    let failed = false;
    try { await requestLoopback({ port: fixture.ports.https, cert: [], path: '/health', timeoutMs: 3000 }); } catch { failed = true; }
    check(failed, 'UNTRUSTED_CERTIFICATE_ACCEPTED');
  });
  await runGroup(GROUPS[1], async () => {
    const r = safeHeaders(expect(await call('/health?token=' + QUERY_MARKER, { headers: {'X-Correlation-ID': QUERY_MARKER, Origin: ALLOWED} }), 200));
    const missing = safeHeaders(expect(await call('/api/nonexistent'), 404));
    check(r.headers['x-correlation-id'] !== missing.headers['x-correlation-id'], 'CORRELATION_ID_REUSED');
    check(/x-correlation-id/i.test(r.headers['access-control-expose-headers'] ?? ''), 'CORRELATION_NOT_CORS_EXPOSED');
  });
  await runGroup(GROUPS[2], async () => {
    for (const origin of [ALLOWED, ALLOWED + '.evil.test', 'null', 'http://app.example.test']) {
      const r = await call(DATA, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers':'authorization,content-type' } });
      check(r.status === 204 || r.status === 200, 'PREFLIGHT_STATUS_INVALID');
      check(r.headers['access-control-allow-origin'] === (origin === ALLOWED ? ALLOWED : undefined), 'CORS_ORIGIN_POLICY_FAILED');
      check(r.headers['access-control-allow-credentials'] === undefined, 'CORS_CREDENTIALS_ENABLED');
    }
  });
  await runGroup(GROUPS[3], async () => {
    const calls = stub.state.authCalls;
    for (const path of [DATA, BACKUP, PREFS, HISTORY]) safeHeaders(expect(await call(path), 401));
    safeHeaders(expect(await put(DATA, undefined, payload('new')), 401));
    safeHeaders(expect(await put(BACKUP, undefined, {revision:'new', backupRevision:'new'}), 401));
    safeHeaders(expect(await put(PREFS, undefined, {revision:'new', preferences: preference(false)}), 401));
    safeHeaders(expect(await call(DATA, {headers: ['Authorization','Bearer ' + ALICE,'Authorization','Bearer ' + BOB]}), 401));
    safeHeaders(expect(await call(DATA, {headers: {Authorization:'Basic ZmFrZQ=='}}), 401));
    check(stub.state.authCalls === calls, 'MALFORMED_AUTH_FORWARDED');
  });
  await runGroup(GROUPS[4], async () => {
    for (const token of ['f80-invalid','f80-wrong-app','f80-wrong-role','f80-malformed-provider','f80-provider-unavailable','f80-redirect']) {
      const r = safeHeaders(expect(await call(DATA,{token}),401));
      check(!r.body.includes('f80-provider-private-detail') && !r.body.includes(token), 'AUTH_ERROR_LEAK');
    }
    check(stub.state.redirectTrapCalls === 0, 'UPSTREAM_REDIRECT_FOLLOWED');
  });
  await runGroup(GROUPS[15],async()=>{
    const root=fixture.storage, initial=await readdir(root);
    check(initial.length===1&&initial[0]===MARKER,'ROOT_NOT_PRISTINE_AT_STARTUP');
    check(((await lstat(root)).mode&0o7777)===0o700&&((await lstat(join(root,MARKER))).mode&0o7777)===0o600,'UNSAFE_GENESIS_PERMISSIONS');
    for(const token of [ALICE,BOB]) {
      const account=await getData(token);
      check(account.revision==='new'&&Array.isArray(account.purchases)&&account.purchases.length===0,'NEW_ACCOUNT_NOT_EMPTY');
      const prefs=json(safeHeaders(expect(await call(PREFS,{token}),200)));
      check(prefs.revision==='new'&&prefs.preferences.emailDelivery===false,'NEW_ACCOUNT_AUTO_DELIVERY');
      check(json(safeHeaders(expect(await call(HISTORY,{token}),200))).length===0,'NEW_ACCOUNT_HISTORY_NOT_EMPTY');
      safeHeaders(expect(await call(BACKUP,{token}),404));
    }
    const worker=new UnifiedAccountStore(root);
    check((await worker.preferenceIds()).length===0,'PHANTOM_WORKER_ACCOUNT');
    check(JSON.stringify(await readdir(root))===JSON.stringify([MARKER]),'READS_CREATED_PRIVATE_ACCOUNTS');
  });
  await runGroup(GROUPS[5], async () => {
    check((await getData(ALICE)).revision === 'new', 'ALICE_INITIAL_NOT_EMPTY');
    first = json(safeHeaders(expect(await put(DATA + '?userId=f80-bob', ALICE, payload('new'), {'X-User-Id':'f80-bob'}), 200)));
    check(first.userId === 'f80-alice' && first.email === 'f80-alice@example.test', 'SPOOFED_IDENTITY_ACCEPTED');
    const firstName=filename('f80-alice');
    check(JSON.stringify((await readdir(fixture.storage)).sort())===JSON.stringify([MARKER,firstName].sort()),'FIRST_WRITE_INVENTORY_INVALID');
    check(((await lstat(join(fixture.storage,firstName))).mode&0o7777)===0o600,'FIRST_WRITE_PERMISSIONS_INVALID');
    const initialAccount=await new UnifiedAccountStore(fixture.storage).read('f80-alice');
    check(initialAccount.ledger.revision===first.revision&&initialAccount.ledgerBackup===null&&initialAccount.preferences===null&&initialAccount.claims.length===0,'FIRST_WRITE_ENVELOPE_INVALID');
    const other = await getData(BOB);
    check(other.revision === 'new' && !JSON.stringify(other).includes(PRIVATE_MARKER), 'CROSS_ACCOUNT_DATA_EXPOSED');
    safeHeaders(expect(await put(DATA, BOB, payload(first.revision, 'cross-account-attempt')), 409));
    bob = json(safeHeaders(expect(await put(DATA, BOB, payload('new','f80-bob-private-marker')), 200)));
    check(bob.id === 'f80-bob' && (await getData(ALICE)).profile.name === PRIVATE_MARKER, 'ACCOUNT_WRITE_ISOLATION_FAILED');
    check(JSON.stringify((await readdir(fixture.storage)).sort())===JSON.stringify([MARKER,firstName,filename('f80-bob')].sort()),'TWO_ACCOUNT_INVENTORY_INVALID');
    current = json(safeHeaders(expect(await put(DATA, ALICE, payload(first.revision,'f80-alice-updated')), 200)));
    check(current.revision !== first.revision, 'REVISION_NOT_CHANGED');
  });
  await runGroup(GROUPS[6], async () => {
    safeHeaders(expect(await put(DATA,ALICE,payload(first.revision)),409));
    safeHeaders(expect(await put(DATA,ALICE,payload(undefined)),428));
    safeHeaders(expect(await put(DATA,ALICE,'{'),400));
    safeHeaders(expect(await put(DATA,ALICE,'not-json',{'Content-Type':'text/plain'}),415));
    const invalid = payload(current.revision); invalid.targets.gold = 100001;
    safeHeaders(expect(await put(DATA,ALICE,invalid),400));
    safeHeaders(expect(await call(DATA,{method:'DELETE',token:ALICE}),405));
    check((await getData(ALICE)).revision === current.revision, 'REJECTED_PAYLOAD_CHANGED_DATA');
  });
  await runGroup(GROUPS[7], async () => {
    const valid = JSON.stringify(payload(current.revision));
    const oversized = valid + ' '.repeat(1048577 - Buffer.byteLength(valid));
    const r = await put(DATA,ALICE,oversized);
    expect(r,413);
    check((await getData(ALICE)).revision === current.revision, 'OVERSIZED_REQUEST_CHANGED_DATA');
  });
  await runGroup(GROUPS[8], async () => {
    const backup = json(safeHeaders(expect(await call(BACKUP,{token:ALICE}),200)));
    check(backup.revision === first.revision && backup.profile.name === PRIVATE_MARKER, 'ALICE_BACKUP_INVALID');
    safeHeaders(expect(await call(BACKUP,{token:BOB}),404));
    safeHeaders(expect(await put(BACKUP,BOB,{revision:current.revision,backupRevision:first.revision}),409));
    safeHeaders(expect(await put(BACKUP,ALICE,{revision:first.revision,backupRevision:first.revision}),409));
    const restored = json(safeHeaders(expect(await put(BACKUP,ALICE,{revision:current.revision,backupRevision:first.revision}),200)));
    check(restored.profile.name === PRIVATE_MARKER && restored.revision !== current.revision, 'BACKUP_RESTORE_INVALID');
    check((await getData(BOB)).revision === bob.revision, 'BACKUP_CROSS_ACCOUNT_MUTATION');
  });
  await runGroup(GROUPS[9], async () => {
    const a = json(safeHeaders(expect(await call(PREFS,{token:ALICE}),200)));
    const b = json(safeHeaders(expect(await call(PREFS,{token:BOB}),200)));
    check(a.emailDeliveryAvailable === true && b.emailDeliveryAvailable === false, 'VERIFIED_EMAIL_CONTRACT_INVALID');
    safeHeaders(expect(await put(PREFS,BOB,{revision:'new',preferences:preference(true,true)}),400));
    const saved = json(safeHeaders(expect(await put(PREFS,ALICE,{revision:'new',preferences:preference(true,false)}),200)));
    check(saved.preferences.gold.enabled === true && saved.preferences.emailDelivery === false, 'PREFERENCE_SAVE_FAILED');
    safeHeaders(expect(await put(PREFS,ALICE,{revision:'new',preferences:preference(false)}),409));
    const unchanged = json(safeHeaders(expect(await call(PREFS,{token:BOB}),200)));
    check(unchanged.revision === 'new' && unchanged.preferences.gold.enabled === false, 'PREFERENCE_ISOLATION_FAILED');
    for (const token of [ALICE,BOB]) {
      const history = json(safeHeaders(expect(await call(HISTORY,{token}),200)));
      check(Array.isArray(history) && history.length === 0, 'UNEXPECTED_SYNTHETIC_ALERT_HISTORY');
    }
  });
  await runGroup(GROUPS[10], async () => {
    check(json(safeHeaders(expect(await call('/health/ready'),200))).status === 'ready', 'READINESS_INVALID');
    stub.state.health = false;
    try {
      const r = safeHeaders(expect(await call('/health/ready'),503));
      const result = json(r);
      check(result.dependencies.trisend === 'unavailable' && result.dependencies.storage === 'available', 'DEGRADED_READINESS_INVALID');
      check(!r.body.includes('127.0.0.1') && !r.body.includes('f80-provider-private-detail'), 'READINESS_DETAILS_EXPOSED');
    } finally { stub.state.health = true; }
    safeHeaders(expect(await call('/health/ready'),200));
  });
  await runGroup(GROUPS[11], async () => {
    await delay(150); // completion events are emitted after response delivery
    const logs = fixture.logs();
    check(logs.includes('ApiRequest') || logs.includes('API request'), 'REQUEST_MONITORING_NOT_OBSERVED');
    for (const marker of [ALICE, BOB, QUERY_MARKER, PRIVATE_MARKER, 'spoof@example.test','f80-provider-private-detail'])
      check(!logs.includes(marker), 'SYNTHETIC_SENSITIVE_MARKER_IN_LOGS');
    check(stub.state.unexpectedCalls === 0 && stub.state.redirectTrapCalls === 0, 'UNEXPECTED_FIXTURE_PROVIDER_CALL');
  });
}

// Extend the same isolated HTTPS fixture with the actual shared Node storage
// writer. A fresh Kestrel process is used after the original has stopped.
async function verifyDurability(fixture,root,dll,stub,runGroup) {
  const call = (f,path,token,body) => requestLoopback({port:f.ports.https,cert:f.cert,path,
    headers:{...auth(token),...(body?{'Content-Type':'application/json'}:{})},
    method:body?'PUT':'GET',body});
  const get=async(f,path,token)=>json(safeHeaders(expect(await call(f,path,token),200)));
  const account='f80-alice', store=new UnifiedAccountStore(fixture.storage);
  let expectedLedger,expectedPrefs,expectedHistory,expectedBob;
  await runGroup(GROUPS[12],async()=>{
    const [ledger,prefs,bob]=await Promise.all([get(fixture,DATA,ALICE),get(fixture,PREFS,ALICE),get(fixture,DATA,BOB)]);
    expectedBob=bob;
    let locked;const lockReady=new Promise(resolve=>{locked=resolve;});
    // Worker holds the real exclusive-create lock while independent authenticated
    // requests reach Kestrel. Same-revision writes must not both succeed.
    const mutation=store.mutate(account,async data=>{
      locked();await delay(500);
      data.events.push({id:'dip:gold:2026-12-05',type:'price-dip',metal:'gold',
        observationDate:'2026-12-05',createdDate:'2026-12-05',priceInrPerGram:12000,dipPct:5,deliveryStatus:'simulated'});
    });
    await Promise.race([lockReady,mutation.then(()=>{throw new CheckFailure('WORKER_LOCK_NOT_OBSERVED');})]);
    const results=await Promise.all([mutation,
      call(fixture,DATA,ALICE,payload(ledger.revision,'f89-concurrent-one')),
      call(fixture,DATA,ALICE,payload(ledger.revision,'f89-concurrent-two')),
      call(fixture,PREFS,ALICE,{revision:prefs.revision,preferences:preference(true,false)})]);
    const writes=results.slice(1,3).map(r=>r.status).sort();
    check(writes.join(',')==='200,409','CONCURRENT_REVISION_POLICY_FAILED');
    expect(results[3],200);
    expectedLedger=await get(fixture,DATA,ALICE);expectedPrefs=await get(fixture,PREFS,ALICE);
    expectedHistory=await get(fixture,HISTORY,ALICE);
    check(expectedLedger.revision!==ledger.revision&&expectedPrefs.revision!==prefs.revision,'CONCURRENT_SECTION_LOST');
    check(expectedHistory.length===1&&expectedHistory[0].deliveryStatus==='simulated','WORKER_HISTORY_LOST');
    check(JSON.stringify(await get(fixture,DATA,BOB))===JSON.stringify(bob)&&
      (await get(fixture,HISTORY,BOB)).length===0,'CONCURRENT_ACCOUNT_ISOLATION_FAILED');
    const envelope=await store.read(account);
    check(envelope.ledgerBackup&&JSON.parse(envelope.ledgerBackup.content).revision===ledger.revision&&
      envelope.preferencesBackup&&JSON.parse(envelope.preferencesBackup.content).revision===prefs.revision,'PREVIOUS_VERSION_LOST');
  });
  await runGroup(GROUPS[13],async()=>{
    const path=join(fixture.storage,filename(account)), alias=join(root,'synthetic-hardlink');
    await link(path,alias);
    try { expect(await call(fixture,DATA,ALICE),503); }
    finally { await unlink(alias); }
    const before=await readFile(path);
    await writeFile(path+'.lock','synthetic-orphan',{mode:0o600,flag:'wx'});
    try {
      expect(await call(fixture,DATA,ALICE,payload(expectedLedger.revision,'must-not-write')),503);
      check((await readFile(path)).equals(before),'STALE_LOCK_CHANGED_DATA');
    } finally { await unlink(path+'.lock'); }
    await fixture.stop();
    const restarted=await startFixture(root,dll,stub,fixture.storage);
    try {
      check(JSON.stringify(await get(restarted,DATA,ALICE))===JSON.stringify(expectedLedger),'LEDGER_RESTART_LOSS');
      check(JSON.stringify(await get(restarted,PREFS,ALICE))===JSON.stringify(expectedPrefs),'PREFERENCES_RESTART_LOSS');
      check(JSON.stringify(await get(restarted,HISTORY,ALICE))===JSON.stringify(expectedHistory),'HISTORY_RESTART_LOSS');
      check(JSON.stringify(await get(restarted,DATA,BOB))===JSON.stringify(expectedBob),'BOB_RESTART_LOSS');
      // Fresh Node process must see the same event and avoid duplicate simulation.
      const workerUrl=new URL('../apps/worker/src/run-alerts.js',import.meta.url).href;
      const code=`import {runConfiguredAlerts} from ${JSON.stringify(workerUrl)};
        const today='2026-12-05', report={asOfDate:today,gold:{status:'OK',signal:'BUY',asOf:today,priceInrPerGram:12000,drawdownFrom30dHighPct:-5}};
        const result=await runConfiguredAlerts(report,today,{BULLION_ALERTS_ENABLED:'true',BULLION_ALERT_UNIFIED_DIR:process.argv[1],BULLION_ALERT_SIMULATE:'true',BULLION_ALERT_EMAIL_ENABLED:'false'},()=>{throw Error('network forbidden');});
        if(result.created!==0||result.simulated!==0)process.exitCode=1;`;
      execFileSync(process.execPath,['--input-type=module','-e',code,fixture.storage],{env:isolatedEnv(root),stdio:'ignore',timeout:8000});
    } finally {await restarted.stop();}
  });
  await runGroup(GROUPS[14],async()=>{
    const archive=join(root,'synthetic-snapshot.enc'),target=join(root,'recovered'),key=randomBytes(32).toString('base64');
    const saved=await createUnifiedBackup(fixture.storage,archive,key,{offline:true});
    const recovered=await restoreUnifiedBackup(archive,target,key,{apply:true,offline:true});
    check(saved.accounts===2&&recovered.accounts===2&&recovered.manifestSha256===saved.manifestSha256&&recovered.liveDeliveryReviewRequired,'RECOVERY_MANIFEST_MISMATCH');
    const restarted=await startFixture(root,dll,stub,target);
    try {
      check(JSON.stringify(await get(restarted,DATA,ALICE))===JSON.stringify(expectedLedger),'RECOVERY_LEDGER_LOSS');
      check(JSON.stringify(await get(restarted,PREFS,ALICE))===JSON.stringify(expectedPrefs),'RECOVERY_PREFERENCES_LOSS');
      check(JSON.stringify(await get(restarted,HISTORY,ALICE))===JSON.stringify(expectedHistory),'RECOVERY_HISTORY_LOSS');
      check(JSON.stringify(await get(restarted,DATA,BOB))===JSON.stringify(expectedBob),'RECOVERY_ACCOUNT_LOSS');
      check((await get(restarted,HISTORY,BOB)).length===0,'RECOVERY_HISTORY_ISOLATION_FAILED');
    } finally {await restarted.stop();}
  });
}

export async function main(args = process.argv.slice(2)) {
  // Never accept a target, live credential, app URL or user storage path.
  if (args.length) {
    console.error(JSON.stringify({ status: 'blocked', reason: 'NO_EXTERNAL_TARGET_ARGUMENTS' }));
    return 1;
  }
  const results = [];
  let root, stub, fixture, failure;
  const runGroup = async (name, fn) => {
    try { await fn(); results.push({ name, status: 'passed' }); }
    catch (error) { results.push({ name, status: 'failed', reason: error instanceof CheckFailure ? error.message : 'UNEXPECTED_PROBE_FAILURE' }); throw new CheckFailure('PROBE_FAILED'); }
  };
  try {
    const dll = fileURLToPath(new URL('../apps/api/bin/Release/net10.0/BullionIQ.Api.dll', import.meta.url));
    await access(dll);
    root = await mkdtemp(join(tmpdir(), 'bullioniq-f80-'));
    stub = await createIdentityStub();
    fixture = await startFixture(root,dll,stub);
    await verifyFixture(fixture,stub,runGroup);
    await verifyDurability(fixture,root,dll,stub,runGroup);
  } catch (error) { failure = error instanceof CheckFailure ? error.message : 'FIXTURE_SETUP_OR_EXECUTION_FAILED'; }
  finally {
    try { if (fixture) await fixture.stop(); } catch { failure = 'FIXTURE_PROCESS_CLEANUP_FAILED'; }
    try { if (stub) await stub.close(); } catch { failure = 'FIXTURE_STUB_CLEANUP_FAILED'; }
    try { if (root) await rm(root,{recursive:true,force:true}); } catch { failure = 'FIXTURE_FILES_CLEANUP_FAILED'; }
  }
  for (const name of GROUPS) if (!results.some(result => result.name === name)) results.push({ name, status:'not_run' });
  const passed = results.filter(result => result.status === 'passed').length;
  const report = { version: 1, scope: 'isolated_loopback_kestrel_https_unified_json_synthetic_identity',
    status: !failure && passed === GROUPS.length ? 'passed_targeted_dynamic_checks' : 'blocked',
    passed, total: GROUPS.length, liveDeploymentVerified: false, ...(failure ? { failure } : {}), results };
  // No request/response bodies, tokens, certificate secrets, URLs, raw subprocess output or paths.
  console.log(JSON.stringify(report,null,2));
  return report.status === 'passed_targeted_dynamic_checks' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main();
