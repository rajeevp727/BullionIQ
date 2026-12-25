# Cosmos DB user-data API and alert worker (F83/F84)

**Code preparation only.** No deployment, account/container creation, throughput/consistency change, actual email or migration is authorized by this feature. Synthetic contract tests do not prove live Cosmos behavior or zero billing.

## Data model and transactional account backup

Use an existing database named BullionIQ and container named UserData with exact single partition key /userId and no default positive TTL. Startup reads container metadata and refuses an incompatible partition or expiration default. New private documents use ttl=-1; keep the container and existing ledger retention/unique-key configuration compatible. The existing ledger's ID remains the verified TriSend user ID, containing profile, independent gold/silver monthly targets and up to 5,000 purchase records.

In the same logical user partition, F83 stores these auxiliary documents:
- `__bullioniq-v1-ledger-backup`, kind ledger-backup: previous ledger in content. The ID suffix -aux resolves an exact collision with a verified user ID. It contains only ledger fields, not preferences or claims.
- `__bullioniq-v1-alert-preferences`, kind alert-preferences: normalized settings and private verified-delivery mailbox binding, if explicitly opted in. API only writes preferences.
- `__bullioniq-v1-alert-history`, kind alert-history: events in chronological append order; the API returns the latest 200 in reverse order and only public event fields.
- `__bullioniq-v1-claim-<SHA256(event ID)>`, kind delivery-claim: one create-only claim per account and event. Same collision rule; claims never automatically expire or get deleted/retried.

The first account write creates the current ledger; when an existing ledger changes the API reads the current and previous records, verifies identities and revisions, and atomically replaces the current ledger plus creates/conditionally replaces the previous version using a Cosmos transactional batch. Restore requires **both** the current and previewed backup ETags; the transaction swaps the previous version to current and preserves the former current version as backup. It retains the authenticated email rather than reverting to a prior email and updates the timestamp. Concurrent mutation, missing/changed backup, orphan state or failed transaction fails closed. The 1,800,000 UTF-8-byte combined-body guard preserves margin below the Cosmos transactional-batch limit; it rejects a save rather than losing atomic backup protection. Larger ledgers require export/review or an explicitly designed storage revision, never a bypass. See [transactional batch limits](https://learn.microsoft.com/en-us/azure/cosmos-db/transactional-batch). Old Cosmos ledger items lacking F83 auxiliary records remain readable; the previous-version backup only appears after the next successful edit.

## Security boundary

- Every public data, backup and alert request verifies the in-memory TriSend bearer with GET /auth/me, appId=bullioniq, role=BullionIQ and stable verified user ID. Never use caller-supplied partition or account ID. Storage envelopes verify document ID and partition owner before returning data.
- Exact approved frontend CORS and HTTPS origins are required. Return the existing web contract (including opaque Cosmos ETags as revision); do not expose resource metadata, recipient binding or claim records.
- Keep Cosmos account keys private to the API and a separate authorized private worker. Never place them in Vite, public GitHub Actions, a repository, logs or command history. Prefer least-privilege managed identity in a future reviewed rollout. The private REST worker currently supports Azure public-cloud HTTPS account origins matching *.documents.azure.com, conservative database/container IDs, signed name-based REST requests, and no redirect or automatic write retry. Azure portal/network and consistency behavior remain to be tested.
- Positive default TTL and incompatible unique-key policies can undermine retention or multi-document writes; verify these before staging. Do not reconfigure an existing account just to pass acceptance.

## API configuration (manual after approval)

Use .NET 10; run with Storage__Provider=Cosmos and existing Cosmos__Endpoint, Cosmos__Key, Cosmos__DatabaseId=BullionIQ, Cosmos__ContainerId=UserData. Configure TriSend__BaseUrl and Cors__AllowedOrigins__0 to approved HTTPS origins. Set frontend VITE_BULLIONIQ_DATA_API_URL and public TriSend variables before building.

- GET/PUT /api/me/data: ledger/profile/targets with revision-safe writes.
- GET /api/me/backup: preview previous version (404 when absent).
- PUT /api/me/backup: restore with current revision and backupRevision; 409 for conflicts.
- GET/PUT /api/me/alerts/preferences: normalized per-user preferences, revision checks and server-only verified-recipient binding.
- GET /api/me/alerts/history: latest 200 events without internal fields.
- GET /health and /health/ready: liveness and container metadata/TriSend readiness, not proof of authenticated CRUD.

## Private Cosmos alert worker (inactive)

The public market workflow remains unchanged, with private alerts disabled and no Cosmos secrets. On an approved private host, review deploy/cloud-staging/private-worker.env.example; configure BULLION_ALERT_STORAGE_PROVIDER=Cosmos, BULLION_COSMOS_ENDPOINT, BULLION_COSMOS_KEY, optional BULLION_COSMOS_DATABASE_ID and BULLION_COSMOS_CONTAINER_ID. Do not mix JSON paths with Cosmos. Keep BULLION_ALERTS_ENABLED=false until synthetic staging is authorized; then run the existing private collection command with BULLION_ALERT_SIMULATE=true and BULLION_ALERT_EMAIL_ENABLED=false. Market files are public-only and separately published. No cloud scheduler or host is provisioned.

Worker enumerates only preference document identities using a paginated parameterized query (up to 1,000 accounts and 40 pages, 100 items per page), rereads account preferences, and persists history using conditional create/replace. If a limit, malformed document, throttling, ambiguity or concurrency conflict occurs, processing fails closed; no extra RU retry loops, no deletion/truncation of history to evade size limits. History writes cap at 1.5 MB for safe single-document operations. At capacity, design an approved partitioned event storage/archival scheme preserving deduplication; do not purge claims. RUs for cross-partition discovery, reads, ETags and batches are not free merely because limits exist.

F84 adds durable per-account recovery holds (see [offline migration and recovery](COSMOS-MIGRATION-RECOVERY.md)); live processing refuses an existing hold even with reviewed environment settings. Real delivery is not part of the cloud staging deployment. Code requires explicit non-simulation, BULLION_ALERT_EMAIL_ENABLED=true, BULLION_COSMOS_DELIVERY_REVIEWED=true (private operator reconciliation of current consent, mailboxes and all historical claims), and a validated TriSend messaging origin/key. It requests Strong consistency on document reads; an account unable to honor Strong must fail closed. Do not change consistency or pay for it to bypass the gate. Immediately before sending, it rereads consent/binding and creates a durable unique claim, then conditionally records delivery-uncertain before external I/O. A second worker, rejected/ambiguous creation, concurrent history update or prior claim cannot cause another send. After a claim, read the latest preferences again and suppress send on withdrawal or recipient change. A race after the final read is still possible; real provider/consent acceptance and reconciliation are mandatory. Provider-accepted is not proof of inbox delivery. No automatic retries, no real sends in tests.

## Migration, recovery and cost

The JSON adapter remains the existing-host pathway. F84 prepares authenticated encrypted migration/recovery archives and create-only offline restore rehearsal, including prior preferences and mapped legacy claims, with durable per-account delivery holds. See [the runbook](COSMOS-MIGRATION-RECOVERY.md). No actual cloud migration, export/import adapter, provider backup configuration or recovery acceptance is performed. Never run JSON and Cosmos workers on the same users during migration; pause both, reconcile consent, current/previous ledgers, all history and claims, use an independently verified protected backup, and verify two-account isolation and revisions on synthetic staging first. Account previous-version restore is not an independent disaster-recovery backup. Review actual Cosmos backup, retention, restore-to-isolated-account, key custody, failover, quotas, unique keys and recovery objectives; do not provision or change paid resources without explicit approval. The F75 encrypted JSON filesystem archive applies only to JSON mode. Keep actual cost evidence and deployment acceptance external under F78/F81. No Azure services or real account data are used by the F83 automated synthetic tests.
