import {cities} from '../../worker/src/cities.js';
const key = 'bullioniq.market-city';
export const defaultCity = 'hyderabad';
export const validCityId = id => typeof id === 'string' && Object.hasOwn(cities,id);
export function storedCity(context = globalThis) {
  try { const id = context.localStorage.getItem(key); return validCityId(id) ? id : null; }
  catch { return null; }
}
export function rememberCity(id, context = globalThis) {
  if (!validCityId(id)) return false;
  try { context.localStorage.setItem(key,id); } catch {}
  return true;
}
