// The Android app exposes a save-only channel to the exact BullionIQ origin.
// Browser builds retain the original Blob/anchor export mechanism.
export function saveInAndroid(name, text, context = globalThis) {
  const bridge = context.BullionIQFiles;
  if (!bridge || typeof bridge.postMessage !== 'function') return false;
  if (!['bullioniq-purchases.csv','bullioniq-purchases.xlsx','bullioniq-purchases.pdf', 'bullioniq-private-account.json', 'bullioniq-private-cache-recovery.json'].includes(name) ||
      typeof text !== 'string' || text.length > 64000000) throw new Error('Unsupported export.');
  bridge.postMessage(JSON.stringify({ action: 'begin', name }));
  for (let offset = 0; offset < text.length; offset += 24000) {
    bridge.postMessage(JSON.stringify({ action: 'chunk', text: text.slice(offset, offset + 24000) }));
  }
  bridge.postMessage(JSON.stringify({ action: 'finish' }));
  return true;
}
export function isAndroidWorkspace(context = globalThis) {
  return /(?:^|\s)BullionIQAndroid\/1(?:\s|$)/.test(context.navigator?.userAgent || '');
}
