import { readFile, readdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createHash } from 'node:crypto';
import { AlertHistory } from './alert-history.js';
import { pendingAlertDisposition } from './alerts.js';

export async function runAlerts({ report, accounts, history, today, simulate = false }) {
  if (!Array.isArray(accounts)) throw new Error('Expected private account configuration array');
  const ids = new Set();
  for (const account of accounts) {
    if (!account || typeof account.id !== 'string' || !account.id.trim() || ids.has(account.id))
      throw new Error('Invalid or duplicate account configuration');
    ids.add(account.id);
  }
  let created = 0, simulated = 0;
  for (const account of accounts) {
    created += (await history.evaluate(account.id, { report, preferences: account.preferences, today })).length;
    for (const event of await history.read(account.id)) {
      if (event.deliveryStatus !== 'pending') continue;
      const disposition = pendingAlertDisposition(event, account.preferences, today);
      if (disposition !== 'pending') {
        await history.transitionPending(account.id, event.id, disposition);
      } else if (simulate) {
        await history.simulateDelivery(account.id, event.id);
        simulated++;
      }
    }
  }
  return { accounts: accounts.length, created, simulated };
}

export async function readPreferenceAccounts(directory) {
  if (!isAbsolute(directory)) throw new Error('Private absolute preferences directory required');
  const files = await readdir(directory, { withFileTypes: true });
  const accounts = [];
  for (const entry of files) {
    if (!entry.isFile() || !/^[0-9A-F]{64}\.json$/.test(entry.name)) continue;
    const doc = JSON.parse(await readFile(join(directory, entry.name), 'utf8'));
    if (typeof doc.userId !== 'string' || !doc.userId.trim() || doc.id !== doc.userId ||
        typeof doc.revision !== 'string' || !doc.revision ||
        createHash('sha256').update(doc.userId).digest('hex').toUpperCase() + '.json' !== entry.name)
      throw new Error('Invalid private alert preferences identity');
    const p = doc.preferences;
    if (typeof p?.monthlyReminder !== 'boolean' || !['gold','silver'].every(m =>
        typeof p[m]?.enabled === 'boolean' && Number.isFinite(p[m]?.dipPct) && p[m].dipPct > 0 && p[m].dipPct <= 100))
      throw new Error('Invalid private alert preferences');
    accounts.push({ id: doc.userId, preferences: p });
  }
  return accounts;
}

export async function runConfiguredAlerts(report, today, env = process.env) {
  if (env.BULLION_ALERTS_ENABLED !== 'true') return null;
  const config = env.BULLION_ALERT_ACCOUNTS_FILE;
  const directory = env.BULLION_ALERT_HISTORY_DIR;
  const preferencesDirectory = env.BULLION_ALERT_PREFERENCES_DIR;
  if (Boolean(config) === Boolean(preferencesDirectory) || !isAbsolute(config || preferencesDirectory || '') || !directory || !isAbsolute(directory))
    throw new Error('Private absolute alert configuration and history paths required');
  const accounts = preferencesDirectory ? await readPreferenceAccounts(preferencesDirectory) : JSON.parse(await readFile(config, 'utf8'));
  return runAlerts({ report, accounts, history: new AlertHistory(directory), today,
    simulate: env.BULLION_ALERT_SIMULATE === 'true' });
}
