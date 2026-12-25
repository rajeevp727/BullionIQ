import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { UnifiedAccountStore, UnifiedAlertHistory } from './unified-account-store.js';
import { createTriSendEmailSender } from './trisend-email.js';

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
  const provider = env.BULLION_ALERT_STORAGE_PROVIDER ?? 'UnifiedJson';
  if (provider !== 'UnifiedJson') throw new Error('Only UnifiedJson is supported; complete offline migration first');
  if (env.GITHUB_ACTIONS === 'true' || Object.keys(env).some(k=>k.startsWith('BULLION_COSMOS_')&&env[k]) ||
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
