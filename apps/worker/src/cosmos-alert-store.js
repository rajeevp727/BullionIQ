import { createHash, createHmac } from 'node:crypto';
import { evaluateAlerts, pendingAlertDisposition } from './alerts.js';
import { isDeliveryMailbox } from './trisend-email.js';

const PREFERENCES = 'alert-preferences';
const HISTORY = 'alert-history';
const HOLD = 'recovery-hold';
const MAX_DOCUMENT_BYTES = 1_500_000;
const MAX_ACCOUNTS = 1000;
const MAX_PAGES = 40;
const exactIdentity = value => typeof value === 'string' && value.trim().length > 0;
export function auxiliaryId(userId, kind) {
  if (!exactIdentity(userId) || ![PREFERENCES, HISTORY, HOLD, 'ledger-backup', 'alert-preferences-backup'].includes(kind))
    throw new Error('Invalid Cosmos auxiliary identity');
  const id = '__bullioniq-v1-' + kind;
  return userId === id ? id + '-aux' : id;
}
export function claimId(userId, eventId) {
  if (![userId,eventId].every(v => exactIdentity(v) && v.length <= 256)) throw new Error('Invalid claim identity');
  const id = '__bullioniq-v1-claim-' + createHash('sha256').update(eventId, 'utf8').digest('hex');
  return id === userId ? id + '-aux' : id;
}
function envelope(userId, kind, extra) {
  return { id: auxiliaryId(userId, kind), userId, kind, ttl: -1, ...extra };
}
function assertIdentity(doc, userId, id, kind) {
  if (!doc || doc.userId !== userId || doc.id !== id || doc.kind !== kind) throw new Error('Invalid Cosmos document identity');
}
function validatePreferences(doc, userId) {
  assertIdentity(doc, userId, auxiliaryId(userId, PREFERENCES), PREFERENCES);
  const p = doc.preferences;
  if (typeof p?.monthlyReminder !== 'boolean' || !['gold','silver'].every(m =>
      typeof p[m]?.enabled === 'boolean' && Number.isFinite(p[m]?.dipPct) && p[m].dipPct > 0 && p[m].dipPct <= 100) ||
      typeof p.emailDelivery !== 'boolean') throw new Error('Invalid Cosmos preferences');
  return { id: userId, preferences: p, ...(p.emailDelivery === true && isDeliveryMailbox(doc.verifiedDeliveryEmail) ?
    { recipient: doc.verifiedDeliveryEmail } : {}) };
}
const base64 = /^[A-Za-z0-9+/]+={0,2}$/;
export function cosmosAuthorization(method, type, link, date, key) {
  // Name-based resource links preserve case; only method, type and date are lowercased.
  return encodeURIComponent('type=master&ver=1.0&sig=' + createHmac('sha256', key)
    .update(method.toLowerCase() + '\n' + type.toLowerCase() + '\n' + link + '\n' + date.toLowerCase() + '\n\n', 'utf8')
    .digest('base64'));
}

class CosmosConflict extends Error {}
const safeName = value => typeof value === 'string' && /^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/.test(value) && !value.endsWith('.');

// Small server-only REST adapter: no package changes, resource creation, container
// upgrades, automatic write retries, public workflow credentials or recipient logs.
export class CosmosAlertGateway {
  #key; #origin; #collection; #fetch; #strongReads; #sessions = new Map();
  constructor({ endpoint, key, database = 'BullionIQ', container = 'UserData', fetchImpl = globalThis.fetch, strongReads = false }) {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
        !/^[a-z0-9-]+\.documents\.azure\.com$/.test(url.hostname) || (url.port && url.port !== '443') ||
        !safeName(database) || !safeName(container) || typeof key !== 'string' || !base64.test(key))
      throw new Error('Valid private Azure Cosmos configuration required');
    this.#key = Buffer.from(key, 'base64');
    if (this.#key.length < 32 || this.#key.length > 128 || this.#key.toString('base64') !== key)
      throw new Error('Invalid Cosmos access credentials');
    this.#origin = url.origin;
    this.#collection = 'dbs/' + database + '/colls/' + container;
    this.#fetch = fetchImpl;
    this.#strongReads = strongReads === true;
  }

  async #request(method, type, link, path, { partition, body, revision, query, continuation } = {}) {
    const date = new Date().toUTCString();
    const headers = { 'x-ms-date': date, 'x-ms-version': '2018-12-31',
      authorization: cosmosAuthorization(method, type, link, date, this.#key), accept: 'application/json' };
    if (this.#strongReads && method === 'GET' && type === 'docs') headers['x-ms-consistency-level'] = 'Strong';
    if (partition !== undefined) {
      if (!exactIdentity(partition)) throw new Error('Invalid Cosmos partition');
      // JSON.stringify may emit literal non-ASCII; encode every non-ASCII code unit
      // so the HTTP header remains ASCII while preserving the exact partition value.
      headers['x-ms-documentdb-partitionkey'] = JSON.stringify([partition]).replace(/[^\x00-\x7F]/g,
        c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0'));
      if (!this.#strongReads && this.#sessions.has(partition)) headers['x-ms-session-token'] = this.#sessions.get(partition);
    }
    if (revision !== undefined) {
      if (typeof revision !== 'string' || !revision || revision === '*' || /[\r\n]/.test(revision)) throw new Error('Invalid Cosmos revision');
      headers['if-match'] = revision;
    }
    if (query) {
      headers['content-type'] = 'application/query+json';
      headers['x-ms-documentdb-isquery'] = 'true';
      headers['x-ms-documentdb-query-enablecrosspartition'] = 'true';
      headers['x-ms-max-item-count'] = '100';
      if (continuation) headers['x-ms-continuation'] = continuation;
    } else if (body !== undefined) headers['content-type'] = 'application/json';
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload !== undefined && Buffer.byteLength(payload) > MAX_DOCUMENT_BYTES) throw new Error('Cosmos document size limit reached');
    let response;
    try {
      response = await this.#fetch(this.#origin + '/' + path, { method, headers,
        ...(payload !== undefined ? { body: payload } : {}), redirect: 'error', cache: 'no-store',
        signal: AbortSignal.timeout(8000) });
    } catch { throw new Error('Cosmos request unavailable'); }
    if (partition !== undefined) {
      const token = response.headers.get('x-ms-session-token');
      if (token && token.length < 16384) this.#sessions.set(partition, token);
    }
    if (response.status === 404 && method === 'GET' && type === 'docs') { await response.body?.cancel(); return null; }
    if ([409,412].includes(response.status) || (response.status === 404 && method === 'PUT')) {
      await response.body?.cancel(); throw new CosmosConflict('Cosmos document changed');
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error('Cosmos request failed'); }
    const raw = await response.text();
    if (Buffer.byteLength(raw) > 2_000_000) throw new Error('Cosmos response exceeds safe size');
    let doc;
    try { doc = JSON.parse(raw); } catch { throw new Error('Invalid Cosmos response'); }
    return { doc, revision: response.headers.get('etag') || doc._etag, continuation: response.headers.get('x-ms-continuation') };
  }

  async probe() {
    const result = await this.#request('GET', 'colls', this.#collection, this.#collection);
    if (!result || result.doc.partitionKey?.paths?.length !== 1 || result.doc.partitionKey.paths[0] !== '/userId' ||
        (result.doc.defaultTtl !== undefined && result.doc.defaultTtl !== null && result.doc.defaultTtl !== -1))
      throw new Error('Cosmos private container must use /userId without default expiration');
  }

  async read(userId, id, kind) {
    if (id !== auxiliaryId(userId, kind) || ![PREFERENCES, HISTORY, HOLD].includes(kind))
      throw new Error('Invalid Cosmos read document kind');
    const link = this.#collection + '/docs/' + id;
    const result = await this.#request('GET', 'docs', link, link, { partition: userId });
    if (!result) return null;
    assertIdentity(result.doc, userId, id, kind);
    if (typeof result.revision !== 'string' || !result.revision || result.revision === '*') throw new Error('Missing Cosmos revision');
    return result;
  }

  async write(doc, revision = null) {
    if (doc?.kind === HISTORY) assertIdentity(doc, doc.userId, auxiliaryId(doc.userId, HISTORY), HISTORY);
    else if (doc?.kind === 'delivery-claim' && revision === null)
      assertIdentity(doc, doc.userId, claimId(doc.userId, doc.eventId), 'delivery-claim');
    else throw new Error('Invalid Cosmos worker write kind');
    const feed = this.#collection + '/docs';
    const link = revision === null ? this.#collection : feed + '/' + doc.id;
    const result = await this.#request(revision === null ? 'POST' : 'PUT', 'docs', link,
      revision === null ? feed : link, { partition: doc.userId, body: doc, ...(revision === null ? {} : { revision }) });
    assertIdentity(result.doc, doc.userId, doc.id, doc.kind);
    if (!result.revision || typeof result.revision !== 'string' || result.revision === '*') throw new Error('Missing Cosmos write revision');
    return result.revision;
  }

  async claim(userId, eventId) {
    const id = claimId(userId, eventId);
    try {
      await this.write({ id, userId, kind: 'delivery-claim', ttl: -1, eventId, claimedAt: new Date().toISOString() });
      return true;
    } catch (error) {
      if (!(error instanceof CosmosConflict)) throw error;
      return false; // Never assume a rejected create permits external delivery.
    }
  }

  async preferenceIds() {
    let continuation = null; const seenTokens = new Set(), ids = new Set();
    for (let page = 0; page < MAX_PAGES; page++) {
      const result = await this.#request('POST', 'docs', this.#collection, this.#collection + '/docs', {
        query: true, continuation, body: { query: 'SELECT c.id, c.userId, c.kind FROM c WHERE c.kind = @kind',
          parameters: [{name:'@kind',value:PREFERENCES}] }
      });
      const records = result.doc.Documents;
      if (!Array.isArray(records) || records.length > 100) throw new Error('Invalid Cosmos account page');
      for (const record of records) {
        assertIdentity(record, record.userId, auxiliaryId(record.userId, PREFERENCES), PREFERENCES);
        if (ids.has(record.userId) || ids.size >= MAX_ACCOUNTS) throw new Error('Cosmos alert account scan limit or duplicate');
        ids.add(record.userId);
      }
      continuation = result.continuation;
      if (!continuation) return [...ids];
      if (continuation.length > 16384 || seenTokens.has(continuation)) throw new Error('Invalid Cosmos continuation');
      seenTokens.add(continuation);
    }
    throw new Error('Cosmos alert account scan incomplete');
  }

  async requireRecoveryReviewed(userId) {
    const hold = await this.read(userId, auxiliaryId(userId, HOLD), HOLD);
    // A restored or migrated account may have stale consent or missing later claims.
    // Any hold (even malformed beyond its identity) blocks; no runtime auto-clear.
    if (hold) throw new Error('Cosmos recovery requires claim and consent reconciliation before real email');
  }

  async preference(userId) {
    const stored = await this.read(userId, auxiliaryId(userId, PREFERENCES), PREFERENCES);
    return stored ? validatePreferences(stored.doc, userId) : null;
  }
}

// Every mutation uses the current history ETag (or a create-only initial write).
// A concurrent conflict stops processing rather than retrying a side effect.
export class CosmosAlertHistory {
  constructor(gateway) { this.gateway = gateway; }
  async process(userId, input, simulate = false, delivery = null) {
    if (delivery && !simulate) await this.gateway.requireRecoveryReviewed(userId);
    const current = await this.gateway.preference(userId);
    if (!current) return { created: 0, simulated: 0, ...(delivery ? {accepted:0,uncertain:0} : {}) };
    const preferences = current.preferences;
    const stored = await this.gateway.read(userId, auxiliaryId(userId, HISTORY), HISTORY);
    const events = stored ? stored.doc.events : [];
    if (!Array.isArray(events) || events.some(event => !event || typeof event.id !== 'string' || !event.id) ||
        new Set(events.map(e => e.id)).size !== events.length) throw new Error('Invalid Cosmos alert history');
    let revision = stored?.revision ?? null;
    const persist = async () => { revision = await this.gateway.write(envelope(userId, HISTORY, { events }), revision); };
    const added = evaluateAlerts({ ...input, preferences, history: events });
    events.push(...added);
    let changed = added.length > 0, simulated = 0;
    for (const event of events) {
      if (event.deliveryStatus !== 'pending') continue;
      const disposition = pendingAlertDisposition(event, preferences, input.today);
      const status = disposition !== 'pending' ? disposition : simulate ? 'simulated' : 'pending';
      if (status === 'pending') continue;
      event.deliveryStatus = status;
      changed = true;
      if (status === 'simulated') simulated++;
    }
    if (changed) await persist();
    if (!delivery || simulate) return { created: added.length, simulated };
    let accepted = 0, uncertain = 0;
    for (const event of events) {
      if (event.deliveryStatus !== 'pending') continue;
      const account = await this.gateway.preference(userId);
      const disposition = pendingAlertDisposition(event, account?.preferences, input.today);
      if (disposition !== 'pending') { event.deliveryStatus = disposition; await persist(); continue; }
      if (account.preferences.emailDelivery !== true || !isDeliveryMailbox(account.recipient)) continue;
      const claimed = await this.gateway.claim(userId, event.id);
      event.deliveryStatus = 'delivery-uncertain';
      await persist(); // Never send unless both the create-only claim and uncertain write completed.
      if (!claimed) { uncertain++; continue; }
      await this.gateway.requireRecoveryReviewed(userId);
      const latest = await this.gateway.preference(userId);
      if (pendingAlertDisposition(event, latest?.preferences, input.today) !== 'pending' ||
          latest.preferences.emailDelivery !== true || latest.recipient !== account.recipient) { uncertain++; continue; }
      try { await delivery.send({ accountId: userId, recipient: latest.recipient, event }); }
      catch { uncertain++; continue; }
      event.deliveryStatus = 'provider-accepted';
      await persist();
      accepted++;
    }
    return { created: added.length, simulated, accepted, uncertain };
  }
}
