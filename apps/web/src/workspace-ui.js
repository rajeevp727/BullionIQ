const KEY = 'bullioniq.theme';
export function readTheme(env) {
  try { const saved = env.localStorage.getItem(KEY); if (saved === 'light' || saved === 'dark') return saved; } catch {}
  try { return env.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch { return 'dark'; }
}
export function persistTheme(env, theme) {
  if (theme !== 'light' && theme !== 'dark') return;
  try { env.localStorage.setItem(KEY, theme); } catch {}
}
export const nextTheme = theme => theme === 'dark' ? 'light' : 'dark';
export function installDialogKeyboard(doc, close) {
  const dialog = doc.querySelector('[role="dialog"], .purchase-overlay');
  if (!dialog) return;
  const previous = doc.activeElement;
  const background = [...doc.querySelectorAll('.sidebar, .main, .skip-link')];
  const inertStates = background.map(el => el.inert);
  background.forEach(el => { el.inert = true; });
  const focusable = () => [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')].filter(el => !el.hidden && el.getClientRects().length);
  (focusable()[0] || dialog).focus();
  function keydown(event) {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'Tab') return;
    const items = focusable(), first = items[0], last = items.at(-1);
    if (!first) { event.preventDefault(); dialog.focus(); return; }
    if (!dialog.contains(doc.activeElement) || (event.shiftKey && doc.activeElement === first) || (!event.shiftKey && doc.activeElement === last)) {
      event.preventDefault(); (event.shiftKey ? last : first).focus();
    }
  }
  doc.addEventListener('keydown', keydown);
  return () => { doc.removeEventListener('keydown', keydown); background.forEach((el,i) => { el.inert = inertStates[i]; }); if (previous?.isConnected) previous.focus(); };
}

// Keep previously shared workspace links working after the bottom-tab redesign.
export function workspacePageFromHash(hash) {
  const id = String(hash || '').replace(/^#/, '');
  const legacy = { overview: 'home', market: 'prices', history: 'prices', purchases: 'portfolio', more: 'settings' };
  if (Object.hasOwn(legacy, id)) return legacy[id];
  return ['home', 'prices', 'portfolio', 'alerts', 'settings'].includes(id) ? id : 'home';
}
