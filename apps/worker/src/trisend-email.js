import { createHash } from 'node:crypto';

const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

// Simple, deliberately conservative mailbox contract: no display names, multiple recipients,
// whitespace, control characters, or recipient addresses supplied from a client payload.
export function isDeliveryMailbox(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const parts = value.split('@');
  return parts.length === 2 && parts[0].length > 0 && parts[0].length <= 64 &&
    /^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~.]+$/.test(parts[0]) &&
    !parts[0].startsWith('.') && !parts[0].endsWith('.') && !parts[0].includes('..') &&
    /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(parts[1]);
}

function messageFor(event) {
  if (event?.type === 'monthly-reminder' && validDate(event.createdDate) &&
      event.id === 'monthly:' + event.createdDate.slice(0, 7))
    return { subject: 'BullionIQ: monthly purchase reminder',
      body: 'Your monthly precious-metals purchase reminder is due. Review your targets and recorded purchases in BullionIQ.' };
  if (event?.type === 'price-dip' && ['gold', 'silver'].includes(event.metal) && validDate(event.observationDate) &&
      event.id === 'dip:' + event.metal + ':' + event.observationDate &&
      Number.isFinite(event.priceInrPerGram) && event.priceInrPerGram > 0 &&
      Number.isFinite(event.dipPct) && event.dipPct > 0 && event.dipPct <= 100)
    return { subject: 'BullionIQ: ' + event.metal + ' price-dip alert',
      body: 'Recorded ' + event.metal + ' observation (' + event.observationDate + '): INR ' +
        event.priceInrPerGram.toFixed(2) + '/g, ' + event.dipPct.toFixed(2) +
        '% below the recent high. Review the latest report before making any purchase decision.' };
  throw new Error('Invalid alert event for email delivery');
}

export function createTriSendEmailSender({ origin, apiKey, fetchImpl = globalThis.fetch, timeoutMs = 15_000 }) {
  let url;
  try { url = new URL(origin); } catch { throw new Error('Invalid TriSend messaging origin'); }
  if (url.protocol !== 'https:' || url.origin !== origin)
    throw new Error('An exact HTTPS TriSend messaging origin is required');
  if (typeof apiKey !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(apiKey))
    throw new Error('TriSend messaging API key is required');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000 || typeof fetchImpl !== 'function')
    throw new Error('Invalid messaging transport configuration');

  return async function sendAlert({ accountId, recipient, event }) {
    if (typeof accountId !== 'string' || !accountId.trim() || accountId.length > 256 ||
        !isDeliveryMailbox(recipient)) throw new Error('Invalid verified delivery identity');
    const message = messageFor(event);
    // Same account + event produces the same key even across restarts or recipient changes.
    const idempotencyKey = 'bullioniq-' + createHash('sha256').update(JSON.stringify([accountId, event.id])).digest('hex');
    let response, result;
    try {
      response = await fetchImpl(origin + '/v1/messages', {
        method: 'POST', redirect: 'error', cache: 'no-store',
        headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ channel: 'email', recipient, ...message, idempotencyKey }),
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) throw new Error('Rejected');
      result = await response.json();
    } catch {
      // A transport or response failure can occur after provider acceptance. No retry or
      // response/body logging here; the caller must persist and reconcile uncertain outcomes.
      throw new Error('TriSend email acceptance could not be confirmed');
    }
    if (result?.status !== 'sent' || result.channel !== 'email' ||
        typeof result.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result.id) ||
        typeof result.providerMessageId !== 'string' || !result.providerMessageId.trim() ||
        result.providerMessageId.length > 256 || /[\x00-\x1f\x7f]/.test(result.providerMessageId))
      throw new Error('TriSend email acceptance could not be confirmed');
    // Accepted by provider is not proof of recipient inbox delivery.
    return { messageId: result.id, providerMessageId: result.providerMessageId };
  };
}
