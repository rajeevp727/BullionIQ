export const THEME_KEY = 'bullioniq.theme';
export function resolveTheme(preference, prefersDark = true) {
  return preference === 'light' || preference === 'dark' ? preference : prefersDark ? 'dark' : 'light';
}
export function readTheme(storage, prefersDark = true) {
  try { return resolveTheme(storage?.getItem(THEME_KEY), prefersDark); }
  catch { return resolveTheme(null, prefersDark); }
}
export function saveTheme(storage, theme) {
  if (!['light','dark'].includes(theme)) return false;
  try { storage?.setItem(THEME_KEY, theme); return true; }
  catch { return false; }
}
export function initialTheme() {
  try { return readTheme(window.localStorage, window.matchMedia('(prefers-color-scheme: dark)').matches); }
  catch { return 'dark'; }
}
