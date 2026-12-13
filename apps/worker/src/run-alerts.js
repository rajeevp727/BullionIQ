import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { AlertHistory } from './alert-history.js';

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
    if (simulate) {
      for (const event of await history.read(account.id)) {
        if (event.deliveryStatus !== 'pending') continue;
        await history.simulateDelivery(account.id, event.id);
        simulated++;
      }
    }
  }
  return { accounts: accounts.length, created, simulated };
}

export async function runConfiguredAlerts(report, today, env = process.env) {
  if (env.BULLION_ALERTS_ENABLED !== 'true') return null;
  const config = env.BULLION_ALERT_ACCOUNTS_FILE;
  const directory = env.BULLION_ALERT_HISTORY_DIR;
  if (!config || !isAbsolute(config) || !directory || !isAbsolute(directory))
    throw new Error('Private absolute alert configuration and history paths required');
  const accounts = JSON.parse(await readFile(config, 'utf8'));
  return runAlerts({ report, accounts, history: new AlertHistory(directory), today,
    simulate: env.BULLION_ALERT_SIMULATE === 'true' });
}
