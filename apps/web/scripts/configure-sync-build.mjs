// Refuse the retired TriSend shared-store build setting. The owner-only
// GitHub integration is configured interactively, never via build-time secrets.
if(process.env.VITE_BULLIONIQ_SYNC_ORIGIN)throw new Error('Remove obsolete VITE_BULLIONIQ_SYNC_ORIGIN; configure GitHub storage in Settings.');
