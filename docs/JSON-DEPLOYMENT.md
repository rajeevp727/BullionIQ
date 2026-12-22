# JSON-first deployment and acceptance

BullionIQ uses the real TriSend identity service and the .NET 10 data API. Cosmos is optional, not a prerequisite. The API and alert worker must share a private durable storage volume; run only one API instance and one alert worker against a JSON directory. Free hosting, persistent storage and scheduler availability must be checked against the operator's actual plan; no provider is provisioned by this guide.

## Configuration
Server environment:
```sh
Storage__Provider=Json
Storage__JsonDirectory=/var/lib/bullioniq
TriSend__BaseUrl=https://identity.example.test
Cors__AllowedOrigins__0=https://app.example.test
```
Replace example origins with actual exact HTTPS origins, without a trailing slash. Provision the directory separately, owned by the API/worker service identity, with restricted permissions (0700 on Linux where a shared service identity is used). Never choose a repository, application content root, public web directory or symlinked path. The API rejects overlapping roots and existing directory links at startup. The operator must keep all parent directories, file permissions, volume mounts and backup copies private. Files are not encrypted by the application. From F72, the API creates new JSON directories with owner-only permissions (0700 on Unix) and temporary ledger/backup files with owner-only permissions (0600). Existing JSON roots, including `alert-preferences`, must not grant group or other access; unsafe permissions fail closed at startup or access. During a maintenance window, verify ownership and restrict existing directories/files to the service account (0700/0600); do not delete or recreate stored data. The API does not automatically change existing permissions. Windows ACLs remain operator-managed. Existing account and backup symbolic links are rejected; these checks do not protect against malicious local administrators or filesystem races. Process-wide bounded locks protect same-account revision writes across API adapter instances in a single process, not across processes or replicas. The worker must remain a separate read-only consumer of account/preference documents. Real durable volume restart, permissions/ACLs, independent backup and power-loss recovery still require deployment evidence.

Frontend build environment:
```sh
VITE_TRISEND_API_URL=https://identity.example.test
VITE_TRISEND_APP_ID=bullioniq
VITE_BULLIONIQ_DATA_API_URL=https://api.example.test
```
Vite values are public; never put keys or credentials there. Configure exact frontend CORS and OAuth redirects in TriSend; live email OTP and OAuth must be verified separately. No demo identity is enabled in production.

## Local development and deployment checks
- Install Node 20+ and .NET 10 SDK, run npm install, npm test, npm run build, and dotnet test apps/api/tests/BullionIQ.Api.Tests.csproj --configuration Release.
- Run the API with the configured private directory and actual TriSend origin. Use loopback HTTP only in Development; deploy behind HTTPS.
- Run the web app from apps/web with the public frontend variables. Verify real sign-in and two account isolation.
- Check GET /health (process liveness) and GET /health/ready (storage and TriSend availability; 503 if unavailable). Neither endpoint is a substitute for an authenticated round trip.
- Verify account data persists across API restart, and previous-version backup preview and restore work using a test account.
- Configure a single durable private worker job at 08:00 IST (02:30 UTC). Use the existing `npm run collect` local mode on the private host (do not set the public GitHub trigger variables); private alert completion must not depend on the public market report marker. The public GitHub market workflow has an 08:30 IST conditional recovery slot and records actual collection timing, but scheduled jobs can be delayed or skipped. The public collector explicitly disables private alerts and must never receive account files. The private worker reads shared storage using the configuration below. Do not publish private history artifacts or commit private data.
```sh
BULLION_ALERTS_ENABLED=true
BULLION_ALERT_SIMULATE=true
BULLION_ALERT_PREFERENCES_DIR=/var/lib/bullioniq/alert-preferences
BULLION_ALERT_HISTORY_DIR=/var/lib/bullioniq/alert-history
```
Simulation never sends email. F73 implements gated live delivery; leave it disabled until TriSend adds a trustworthy Boolean `emailVerified` to authenticated `GET /auth/me`. The reviewed TriSend contract currently returns an email but does not attest verification. Never substitute a profile or browser-supplied address. The API will refuse email opt-in until verification is available; no existing account is opted in automatically.

For authorized staging only, once verification is supported and a dedicated test account has opted in, use the shared private root and explicitly configure:
```sh
BULLION_ALERT_SIMULATE=false
BULLION_ALERT_EMAIL_ENABLED=true
BULLION_ALERT_CLAIMS_DIR=/var/lib/bullioniq/alert-claims
BULLION_TRISEND_MESSAGING_ORIGIN=https://identity.example.test
# Supply BULLION_TRISEND_MESSAGING_API_KEY through the private worker secret store.
```
Use separate sibling directories on a service-owned durable volume (0700 directories/0600 files), never public Actions or a repository path. Only the API writes recipient bindings and consent; the private worker rereads them before each claim. A concurrent opt-out cannot recall a request already in flight; account email changes/revocation must be reconciled with TriSend before production enablement. Claims are durable and intentionally never retried automatically, including crashes and ambiguous provider outcomes. A provider-accepted status is not proof of inbox delivery. Reconcile uncertain sends against private TriSend records using the stable per-account/event idempotency key; do not delete claims or retry blindly. Preserve claims alongside history in backups. No production enablement, actual send, cost or inbox acceptance has been verified. Keep independent, protected off-volume backups; the previous-version backup is not disaster recovery.

## Cost acceptance
Use existing free allocations only if they include required runtime, durable storage, scheduling and network usage. Verify actual billing and quotas before enabling resources; a zero spending target is not a guarantee. Do not switch to ephemeral disk merely to meet the budget. If durable zero-cost hosting cannot be confirmed, retain local/private testing and mark production deployment pending.
