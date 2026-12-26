# Unified private account JSON (F86, inactive)

**F92 supersession:** Historical retired backend reference only. The active static React application requires no .NET API or server-side private storage. See [React-only hosting and acceptance](REACT-ONLY.md). Do not deploy the profiles below for F92.

F86 introduced `UnifiedJson` on Linux; F88 makes it the sole runtime provider. This is **not a live cutover**. Never point the API at an existing split JSON directory or enable real delivery during migration. Use F87 to produce a separately verified root from existing data; F89 supplies encrypted backup, process-restart and recovery checks. A temporary or ephemeral container filesystem is not a durable host.

## Format and writers

The API resolves the account through the existing TriSend identity endpoint. The worker takes the identity only from owner-only private records. The account file name is uppercase SHA-256 of the exact UTF-8 account ID plus `.json`; the file contains one envelope:

- `version: 1`, `accountId` — format and owner.
- `ledger`, `ledgerBackup` — current ledger with its original API revision contract and prior version with SHA-256 of the exact serialized JSON.
- `preferences`, `preferencesBackup` — current opt-in/verified recipient, independent revision and previous version.
- `events`, `claims` — history and permanent no-retry delivery claims.
- `recoveryHold` — migrated/restored accounts must block live delivery until independently reconciled.

Absent sections are null; absent arrays are empty. File size is bounded at 32 MiB without lossy truncation. API responses remain the original public ledger/backup/preferences/history contracts, never the full envelope. The worker retains untouched numeric tokens rather than converting .NET ledger amounts through binary floating point.

Only a canonical dedicated storage directory outside Git, application and public assets is accepted. Use the same service user for the API and private worker, mode 0700 directory and 0600 files, with no linked ancestors. A private `.unified-format` marker with exact UTF-8 bytes `bullioniq-unified-v1\n` is mandatory. **Do not manually add this marker to an existing or partially migrated directory.** For an owner-confirmed no-data start, use the guarded [clean initializer](CLEAN-INITIALIZATION.md) on a new nonexistent child directory; never manually mark a directory. API configuration: `Storage__Provider=UnifiedJson`, `Storage__JsonDirectory=<absolute-verified-root>`. Worker configuration: `BULLION_ALERT_STORAGE_PROVIDER=UnifiedJson`, `BULLION_ALERT_UNIFIED_DIR=<same-root>` with legacy path settings absent. Node 22 or newer with JSON.rawJSON and Linux are required. No GitHub Actions private worker.

Both writers acquire the exact same exclusive-create `<account>.json.lock` before read/modify/write. A stale lock times out; never automatically steal it. They write a new owner-only file on the same filesystem, flush content, atomically rename over the authoritative account JSON and sync the directory before success. The previous version and revision change in the same commit; no separate backup write can leave a changed backup with an unchanged current record. Worker claim creation and the uncertain status are one commit before any possible side effect. Consent/recipient and recovery hold are reread before delivery. A failed send or preexisting claim never permits automatic retry. In-flight opt-out/provider ambiguity still requires operator reconciliation.

A killed writer can leave a lock or temporary file. Stop **all** API/worker writers and verify the account state, filesystem and prior snapshots before an operator removes a confirmed orphaned lock/temp file; do not delete authoritative account JSON or claims. A failure after the atomic rename but before acknowledgement is an ambiguous commit: reread revisions before retrying. This protocol requires a local persistent filesystem supporting exclusive create, atomic rename and directory fsync; it is not certification for NFS, network shares, ephemeral disks or multi-host replicas.

## Acceptance

F86 provides the unified runtime path and synthetic API/worker tests. F87 supplies complete create-only migration; F88 retires legacy runtime dependencies with unified parity tests. F89 adds [encrypted unified backup and recovery](UNIFIED-BACKUP.md), cross-runtime concurrency and isolated process restart checks. Actual durable-host acceptance remains required. F90 must re-run repository security/provenance gates. No actual migration, host change, email, cloud resource change, deployment or cost certification is authorized by F86.
