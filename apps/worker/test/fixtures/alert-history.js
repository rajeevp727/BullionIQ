// Historical split JSON test fixture; not imported by runtime.
import { mkdir, readFile, writeFile, rename, rm, lstat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { evaluateAlerts, pendingAlertDisposition } from '../../src/alerts.js';

export class AlertHistory {
  #tail = Promise.resolve();
  constructor(directory) {
    if (!directory || !isAbsolute(directory)) throw new Error('Absolute private alert directory required');
    this.directory = directory;
  }
  #path(accountId) {
    if (typeof accountId !== 'string' || !accountId.trim()) throw new Error('Verified account ID required');
    return join(this.directory, createHash('sha256').update(accountId).digest('hex') + '.alerts.json');
  }
  async read(accountId) {
    const path = this.#path(accountId);
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Invalid alert history file');
      const data = JSON.parse(await readFile(path, 'utf8'));
      if (data.accountId !== accountId || !Array.isArray(data.events)) throw new Error('Invalid alert history');
      return data.events;
    } catch (error) {
      if (error.code === 'ENOENT') return [];
      throw error;
    }
  }
  #serialize(operation) {
    const result = this.#tail.then(operation);
    this.#tail = result.catch(() => {});
    return result;
  }
  async #save(accountId, events) {
    const path = this.#path(accountId);
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const directoryStat = await lstat(this.directory);
    if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink() || (process.platform !== 'win32' && (directoryStat.mode & 0o077)))
      throw new Error('Private alert history directory required');
    const tmp = path + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(tmp, JSON.stringify({ accountId, events }), { flag: 'wx', mode: 0o600 });
      await rename(tmp, path);
    } finally { await rm(tmp, { force: true }); }
  }
  evaluate(accountId, input) {
    return this.#serialize(async () => {
      const history = await this.read(accountId);
      const added = evaluateAlerts({ ...input, history });
      if (added.length) await this.#save(accountId, [...history, ...added]);
      return added;
    });
  }
  // Evaluate and finalize pending events in a single serialized read/write cycle.
  process(accountId, input, simulate = false, delivery = null) {
    return this.#serialize(async () => {
      const events = await this.read(accountId);
      const added = evaluateAlerts({ ...input, history: events });
      events.push(...added);
      let changed = added.length > 0, simulated = 0;
      for (const event of events) {
        if (event.deliveryStatus !== 'pending') continue;
        const disposition = pendingAlertDisposition(event, input.preferences, input.today);
        const status = disposition !== 'pending' ? disposition : simulate ? 'simulated' : 'pending';
        if (status === 'pending') continue;
        event.deliveryStatus = status;
        changed = true;
        if (status === 'simulated') simulated++;
      }
      if (changed) await this.#save(accountId, events);
      if (!delivery || simulate) return {created:added.length,simulated};
      let accepted = 0, uncertain = 0;
      for (const event of events) {
        if (event.deliveryStatus !== 'pending') continue;
        // Reread the private API-owned preference document immediately before claiming.
        const current = await delivery.currentAccount(accountId);
        if (pendingAlertDisposition(event, current?.preferences, input.today) !== 'pending') {
          event.deliveryStatus = pendingAlertDisposition(event, current?.preferences, input.today);
          await this.#save(accountId, events);
          continue;
        }
        if (current.preferences.emailDelivery !== true || !delivery.validRecipient(current.recipient)) continue;
        const claimed = await delivery.claims.claim(accountId, event.id);
        // Record uncertainty before external I/O. A crash or existing claim never permits a retry.
        event.deliveryStatus = 'delivery-uncertain';
        await this.#save(accountId, events);
        if (!claimed) { uncertain++; continue; }
        try {
          await delivery.send({ accountId, recipient: current.recipient, event });
        } catch {
          uncertain++;
          continue;
        }
        event.deliveryStatus = 'provider-accepted';
        await this.#save(accountId, events);
        accepted++;
      }
      return {created:added.length,simulated,accepted,uncertain};
    });
  }
  transitionPending(accountId, eventId, status) {
    if (!['simulated','cancelled','expired'].includes(status)) throw new Error('Invalid delivery status');
    return this.#serialize(async () => {
      const events = await this.read(accountId);
      const event = events.find(item => item.id === eventId);
      if (!event) throw new Error('Unknown alert');
      if (event.deliveryStatus === status) return event;
      if (event.deliveryStatus !== 'pending') throw new Error('Invalid delivery transition');
      event.deliveryStatus = status;
      await this.#save(accountId, events);
      return event;
    });
  }
  simulateDelivery(accountId, eventId) {
    return this.transitionPending(accountId, eventId, 'simulated');
  }
}
