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
const workspaceTabs = ['home', 'prices', 'portfolio', 'settings'];
export function workspacePageFromHash(hash) {
  const id = String(hash || '').replace(/^#/, '');
  const legacy = { overview: 'home', market: 'prices', history: 'prices', purchases: 'portfolio', more: 'settings' };
  if (Object.hasOwn(legacy, id)) return legacy[id];
  return id === 'alerts' || workspaceTabs.includes(id) ? id : 'home';
}

/** Touch-only circular navigation; opt out of controls with their own gestures. */
export function installTabSwipe(root, getHash, navigate, viewport = globalThis.visualViewport) {
  let start;
  const clear = () => { start = null; };
  const zoomed = () => (viewport?.scale ?? 1) > 1.01;
  const syncZoom = () => { if (zoomed()) clear(); root.classList?.toggle('zoomed',zoomed()); };
  viewport?.addEventListener('resize',syncZoom);
  syncZoom();
  const modalOpen = () => [...root.querySelectorAll('[role="dialog"],.purchase-overlay')].some(el=>el.getClientRects().length && !el.closest('[hidden]'));
  const listeners = {
    touchstart(e) {
      clear();
      if (zoomed() || e.touches.length !== 1 || !e.target.closest('.main, .workspace-nav') ||
          e.target.closest('input:focus,select,textarea,[contenteditable],[role="dialog"],.purchase-overlay,.city-rate-viewport,.chart-explorer,.purchase-table-wrap') ||
          modalOpen()) return;
      const t = e.touches[0];
      start = { id:t.identifier, x:t.clientX, y:t.clientY, page:workspacePageFromHash(getHash()) };
    },
    touchmove(e) {
      if (!start) return;
      const t = e.touches[0];
      if (zoomed() || e.touches.length !== 1 || t.identifier !== start.id) { clear(); return; }
      const x=Math.abs(t.clientX-start.x), y=Math.abs(t.clientY-start.y);
      if (y > 20 && y >= x) { clear(); return; }
      if (x > 12 && x > y*1.5 && e.cancelable) e.preventDefault();
    },
    touchend(e) {
      if (!start) return;
      const s = start, t = e.changedTouches[0]; clear();
      if (zoomed() || !t || t.identifier !== s.id || e.touches.length || s.page !== workspacePageFromHash(getHash()) || modalOpen()) return;
      const dx=t.clientX-s.x, dy=t.clientY-s.y;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy)*1.3) {
        if (e.cancelable) e.preventDefault();
        navigate(s.page==='alerts'?(dx<0?'settings':'portfolio'):workspaceTabs[(workspaceTabs.indexOf(s.page)+(dx<0?1:3))%4]);
      }
    },
    touchcancel:clear
  };
  for (const [type, fn] of Object.entries(listeners)) root.addEventListener(type, fn, {passive:type!=='touchmove' && type!=='touchend'});
  return () => { viewport?.removeEventListener('resize',syncZoom); root.classList?.remove('zoomed'); for (const [type, fn] of Object.entries(listeners)) root.removeEventListener(type, fn); };
}
