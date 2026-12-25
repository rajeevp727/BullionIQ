import { readFile, readdir, lstat, mkdir } from 'node:fs/promises';
import { isAbsolute, join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { AlertHistory } from './alert-history.js';
import { UnifiedAccountStore, UnifiedAlertHistory } from './unified-account-store.js';
import { DeliveryClaims } from './delivery-claims.js';
import { CosmosAlertGateway, CosmosAlertHistory } from './cosmos-alert-store.js';
import { createTriSendEmailSender, isDeliveryMailbox } from './trisend-email.js';

export async function runAlerts({ report, accounts, history, today, simulate = false, delivery = null }) {
  if (!Array.isArray(accounts)) throw new Error('Expected private account configuration array');
  const ids = new Set();
  for (const account of accounts) {
    if (!account || typeof account.id !== 'string' || !account.id.trim() || ids.has(account.id))
      throw new Error('Invalid or duplicate account configuration');
    ids.add(account.id);
  }
  let created = 0, simulated = 0, accepted = 0, uncertain = 0;
  for (const account of accounts) {
    const result = await history.process(account.id, { report, preferences: account.preferences, today }, simulate, delivery);
    created += result.created;
    simulated += result.simulated;
    accepted += result.accepted ?? 0;
    uncertain += result.uncertain ?? 0;
  }
  return { accounts: accounts.length, created, simulated, ...(delivery && !simulate ? {accepted, uncertain} : {}) };
}

export async function readPreferenceAccounts(directory, live = false) {
  if (!isAbsolute(directory)) throw new Error('Private absolute preferences directory required');
  if (live) await requirePrivateDirectory(directory);
  const files = await readdir(directory, { withFileTypes: true });
  const accounts = [];
  for (const entry of files) {
    if (!entry.isFile() || !/^[0-9A-F]{64}\.json$/.test(entry.name)) continue;
    const path = join(directory, entry.name);
    if (live) {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink() || (process.platform !== 'win32' && (stat.mode & 0o077)))
        throw new Error('Private preference file required');
    }
    const doc = JSON.parse(await readFile(path, 'utf8'));
    if (typeof doc.userId !== 'string' || !doc.userId.trim() || doc.id !== doc.userId ||
        typeof doc.revision !== 'string' || !doc.revision ||
        createHash('sha256').update(doc.userId).digest('hex').toUpperCase() + '.json' !== entry.name)
      throw new Error('Invalid private alert preferences identity');
    const p = doc.preferences;
    if (typeof p?.monthlyReminder !== 'boolean' || !['gold','silver'].every(m =>
        typeof p[m]?.enabled === 'boolean' && Number.isFinite(p[m]?.dipPct) && p[m].dipPct > 0 && p[m].dipPct <= 100))
      throw new Error('Invalid private alert preferences');
    if (p.emailDelivery !== undefined && typeof p.emailDelivery !== 'boolean')
      throw new Error('Invalid email delivery preference');
    accounts.push({ id: doc.userId, preferences: p, ...(live && p.emailDelivery === true &&
      isDeliveryMailbox(doc.verifiedDeliveryEmail) ? { recipient: doc.verifiedDeliveryEmail } : {}) });
  }
  return accounts;
}

async function requirePrivateDirectory(directory, create = false) {
  if (create) await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (process.platform !== 'win32' && (stat.mode & 0o077)))
    throw new Error('Private alert directory required');
}

// A disaster-recovered root may contain stale consent and omit claims made after
// the snapshot. Reconcile with the authoritative provider before permitting real sends.
async function requireDeliveryReviewComplete(root) {
  try {
    await lstat(join(root, '.restore-review-required'));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error('Restored storage requires delivery-claim and consent reconciliation before real email');
}

export async function runConfiguredAlerts(report, today, env = process.env, fetchImpl = globalThis.fetch) {
  if (env.BULLION_ALERTS_ENABLED !== 'true') return null;
  const provider = env.BULLION_ALERT_STORAGE_PROVIDER ?? 'Json';
  if (provider === 'UnifiedJson') {
    if (env.GITHUB_ACTIONS === 'true' ||
        [env.BULLION_ALERT_ACCOUNTS_FILE, env.BULLION_ALERT_HISTORY_DIR, env.BULLION_ALERT_PREFERENCES_DIR, env.BULLION_ALERT_CLAIMS_DIR].some(Boolean))
      throw new Error('Unified alerts require a private worker with one unified storage root');
    const simulate = env.BULLION_ALERT_SIMULATE === 'true';
    const live = env.BULLION_ALERT_EMAIL_ENABLED === 'true';
    if (live && (simulate || env.BULLION_ALERT_SIMULATE !== 'false'))
      throw new Error('Email delivery requires explicit non-simulation');
    const store = new UnifiedAccountStore(env.BULLION_ALERT_UNIFIED_DIR);
    const ids = await store.preferenceIds();
    if (live) {
      await requireDeliveryReviewComplete(store.root);
      for (const id of ids) if ((await store.read(id)).recoveryHold)
        throw new Error('Account requires recovery reconciliation');
    }
    const sender = live ? createTriSendEmailSender({origin:env.BULLION_TRISEND_MESSAGING_ORIGIN,
      apiKey:env.BULLION_TRISEND_MESSAGING_API_KEY,fetchImpl}) : null;
    const delivery = sender ? {send:async message=>{
      await requireDeliveryReviewComplete(store.root);
      await sender(message);
    }} : null;
    return runAlerts({report,accounts:ids.map(id=>({id})),history:new UnifiedAlertHistory(store),today,simulate,delivery});
  }
  if (provider === 'Cosmos') {
    if (env.GITHUB_ACTIONS === 'true' ||
        [env.BULLION_ALERT_ACCOUNTS_FILE, env.BULLION_ALERT_HISTORY_DIR, env.BULLION_ALERT_PREFERENCES_DIR, env.BULLION_ALERT_CLAIMS_DIR].some(Boolean))
      throw new Error('Cosmos alerts require a private worker without JSON paths');
    const simulate = env.BULLION_ALERT_SIMULATE === 'true';
    const live = env.BULLION_ALERT_EMAIL_ENABLED === 'true';
    if ((!simulate && !live) || (live && (simulate || env.BULLION_ALERT_SIMULATE !== 'false' ||
        env.BULLION_COSMOS_DELIVERY_REVIEWED !== 'true')))
      throw new Error('Cosmos alerts require simulation or explicitly reconciled delivery');
    const gateway = new CosmosAlertGateway({ endpoint: env.BULLION_COSMOS_ENDPOINT, key: env.BULLION_COSMOS_KEY,
      database: env.BULLION_COSMOS_DATABASE_ID, container: env.BULLION_COSMOS_CONTAINER_ID, fetchImpl, strongReads: live });
    await gateway.probe();
    const ids = await gateway.preferenceIds();
    if (live) for (const id of ids) await gateway.requireRecoveryReviewed(id);
    const accounts = ids.map(id => ({ id }));
    const delivery = live ? { send: createTriSendEmailSender({ origin: env.BULLION_TRISEND_MESSAGING_ORIGIN,
      apiKey: env.BULLION_TRISEND_MESSAGING_API_KEY, fetchImpl }) } : null;
    return runAlerts({ report, accounts, history: new CosmosAlertHistory(gateway), today, simulate, delivery });
  }
  if (provider !== 'Json') throw new Error('Unsupported alert storage provider');
  const config = env.BULLION_ALERT_ACCOUNTS_FILE;
  const directory = env.BULLION_ALERT_HISTORY_DIR;
  const preferencesDirectory = env.BULLION_ALERT_PREFERENCES_DIR;
  if (Boolean(config) === Boolean(preferencesDirectory) || !isAbsolute(config || preferencesDirectory || '') || !directory || !isAbsolute(directory))
    throw new Error('Private absolute alert configuration and history paths required');
  const simulate = env.BULLION_ALERT_SIMULATE === 'true';
  const live = env.BULLION_ALERT_EMAIL_ENABLED === 'true';
  let delivery = null;
  if (live) {
    if (simulate || env.BULLION_ALERT_SIMULATE !== 'false' || !preferencesDirectory || config)
      throw new Error('Email delivery requires explicit non-simulation and API-owned preferences');
    const claimsDirectory = env.BULLION_ALERT_CLAIMS_DIR;
    if (!claimsDirectory || !isAbsolute(claimsDirectory)) throw new Error('Private claims path required');
    const paths = [preferencesDirectory, directory, claimsDirectory].map(p => resolve(p));
    if (new Set(paths).size !== 3 || !paths.every(p => dirname(p) === dirname(paths[0])))
      throw new Error('Email delivery requires distinct sibling directories on a private durable root');
    const storageRoot = dirname(paths[0]);
    await requirePrivateDirectory(storageRoot);
    await requireDeliveryReviewComplete(storageRoot);
    await requirePrivateDirectory(preferencesDirectory);
    await requirePrivateDirectory(directory, true);
    await requirePrivateDirectory(claimsDirectory, true);
    const send = createTriSendEmailSender({ origin: env.BULLION_TRISEND_MESSAGING_ORIGIN,
      apiKey: env.BULLION_TRISEND_MESSAGING_API_KEY, fetchImpl });
    delivery = { send, claims: new DeliveryClaims(claimsDirectory), validRecipient: isDeliveryMailbox,
      currentAccount: async id => {
        await requireDeliveryReviewComplete(storageRoot);
        return (await readPreferenceAccounts(preferencesDirectory, true)).find(a => a.id === id);
      } };
  }
  const accounts = preferencesDirectory ? await readPreferenceAccounts(preferencesDirectory, live) : JSON.parse(await readFile(config, 'utf8'));
  return runAlerts({ report, accounts, history: new AlertHistory(directory), today, simulate, delivery });
}
