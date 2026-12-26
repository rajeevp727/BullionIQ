# Unified JSON deployment and acceptance (inactive)

**F92 supersession:** Historical retired backend reference only. The active static React application requires no .NET API or server-side private storage. See [React-only hosting and acceptance](REACT-ONLY.md). Do not deploy the profiles below for F92.

No deployment, real migration or paid provisioning performed. The only runtime provider is UnifiedJson. The legacy split JSON source layout and F75 encrypted capture runbook are preserved [here](LEGACY-SPLIT-JSON-BACKUP.md) for migration. Keep the original data and archives untouched; follow [UNIFIED-MIGRATION](UNIFIED-MIGRATION.md), verify exact readback and complete the independent [encrypted unified recovery drill](UNIFIED-BACKUP.md) before changing any live paths.

## Configuration

```sh
Storage__Provider=UnifiedJson
Storage__JsonDirectory=/var/lib/bullioniq/private-unified
TriSend__BaseUrl=https://identity.example.test
Cors__AllowedOrigins__0=https://app.example.test
```

Replace example origins with actual exact HTTPS origins. Use Linux, a durable local filesystem and a single private API/worker service identity; root 0700, files 0600, outside repository/application/web roots. Marker must be published only by verified isolated migration or the guarded [clean initialization procedure](CLEAN-INITIALIZATION.md) when the owner confirms no existing account records. Never mark a legacy or partial root. No automatic fallback to old data. See [format and commit protocol](UNIFIED-JSON.md).

Frontend public build configuration:
```sh
VITE_TRISEND_API_URL=https://identity.example.test
VITE_TRISEND_APP_ID=bullioniq
VITE_BULLIONIQ_DATA_API_URL=https://api.example.test
```

Keep credentials server-only; configure real TriSend and exact CORS/OAuth redirects separately. Node 22+ with raw JSON support and .NET 10 are required. Validate `npm test`, `npm run build`, `dotnet test apps/api/tests/BullionIQ.Api.Tests.csproj --configuration Release`, and isolated HTTPS security checks; real provider login, two-account CRUD, readiness, restart, backup restore and current signed-in user acceptance remain external.

## Worker

```sh
BULLION_ALERT_STORAGE_PROVIDER=UnifiedJson
BULLION_ALERT_UNIFIED_DIR=/var/lib/bullioniq/private-unified
BULLION_ALERTS_ENABLED=true
BULLION_ALERT_SIMULATE=true
BULLION_ALERT_EMAIL_ENABLED=false
```

No legacy split directories, Cosmos credentials, public GitHub Actions private data or live delivery. One private worker at 08:00 IST (02:30 UTC); public market collection remains separate with 08:30 recovery and best-effort scheduling. Use the same filesystem and service identity as the API. Live delivery additionally requires verified TriSend email consent, explicit non-simulation, protected server credential, no account/root recovery holds, and authorized separate acceptance; claims are committed before send, uncertainty is terminal, and an in-flight opt-out cannot recall a sent request.

## Cost and recovery gates

Never place the root on ephemeral disks merely to satisfy the ₹0 target; if no durable free volume is confirmed, leave deployment blocked. Previous versions in an account file do not replace independent backups. A real [encrypted off-volume recovery drill](UNIFIED-BACKUP.md), key custody and retention, provider reconciliation, user acceptance and actual billing verification remain required. No cloud data, keys or existing service configuration were changed by the repository migration.
