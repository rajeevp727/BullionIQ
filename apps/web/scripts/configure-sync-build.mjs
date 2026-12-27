// React-only account storage. Never silently activate the retired shared API.
if(process.env.VITE_BULLIONIQ_SYNC_ORIGIN)throw new Error('Shared account API is disabled in the React-only build. Remove VITE_BULLIONIQ_SYNC_ORIGIN.');
