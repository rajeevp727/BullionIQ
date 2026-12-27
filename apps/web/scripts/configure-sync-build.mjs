import { validateSyncOrigin } from '../src/sync-api.js';
// GitHub storage is accessed only from the existing TriSend API. The default
// hosting CSP already allows that exact HTTPS origin; never add another host.
const origin=process.env.VITE_BULLIONIQ_SYNC_ORIGIN;
if(origin) {
  validateSyncOrigin(origin);
  if(process.env.VITE_TRISEND_API_URL?.replace(/\/$/,'')!==origin)throw new Error('Sync requires the exact registered TriSend API.');
}
