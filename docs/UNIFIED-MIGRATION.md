# Offline non-destructive migration to unified account JSON (F87)

No live migration or deployment was performed. Keep the existing Cosmos account, legacy JSON root, authenticated backup archive and independent encryption keys. Only an operator with the actual authorized data can execute this runbook. Stop all source writers and keep them stopped through capture, migration, verification and any later separately authorized cutover. Do not enable live email.

## Source choices

1. **Split JSON:** use the F75 offline encrypted private snapshot from the existing account root. The conversion preserves all original ledger and preference revisions, prior-version digest/content, complete event history, exact decimal tokens and every known delivery claim (including partial/empty claim bytes). Keep the F75 archive as the independent original. Unmatched claim hashes, missing terminal claims, identity conflicts, invalid prior digests or orphan prior versions fail the entire conversion without activating a target.
2. **Cosmos:** use the authenticated F85 Strong-read, two-complete-scan private recovery capsule using a separately known source record count. Do not use the normalized F84 JSON-origin capsule for split JSON; it discarded original revisions. The F85 capsule does not contain original ETags. The migration preserves normalized ledger, prior ledger, preference records, histories and claims, generating deterministic **new** local revisions so clients holding old ETags must reload. A manually constructed/unbound Cosmos capsule is refused; do not treat a fixture as production evidence.

Use a canonical absolute source archive and a new, nonexistent target directory under a private, service-owned 0700 parent outside the repository/application/public assets, on a durable Linux filesystem. Supply the archive decryption key only via the operator's secret environment `BULLION_UNIFIED_SOURCE_KEY_BASE64`. No GitHub Actions private data. The script does not reach Cosmos or TriSend.

## Commands

Dry-run (no destination created):
```sh
node scripts/unified-migration.mjs migrate legacy /private/vault/source.biq /private/roots/unified
# or migrate cosmos with the authenticated F85 capsule
```

After the operator confirms stopped writers and reviews the dry-run count/digest:
```sh
node scripts/unified-migration.mjs migrate legacy /private/vault/source.biq /private/roots/unified --apply --offline
node scripts/unified-migration.mjs verify legacy /private/vault/source.biq /private/roots/unified --offline
```

Use the same source kind, archive and key for verification. Commands return aggregate account count, bytes and manifest digest only. Every imported account has a permanent recovery hold to prevent live email until claims/consent are reconciled.

- The destination is exclusively created; each account file is exclusively written and synced. A complete inventory and exact byte/hash readback must succeed **before** the format marker is published. A second readback checks the initialized root. Snapshot/capsule remains immutable.
- A failed or interrupted apply may leave an incomplete **unmarked** destination; do not reuse it, insert a marker manually, or start the API/worker there. Inspect offline and choose another new destination, keeping all originals.
- After approved cutover, ordinary account mutations change the destination bytes; this exact migration verification is only for the offline pre-cutover state. The original archive remains a rollback/recovery source, but never automatically fall back to stale Cosmos or split JSON after accepting unified writes.
- The unified root must be backed up with the new unified encrypted backup support before any production use (F89). Actual user data count, real capture, filesystem durability, recovery, billing and live provider approval remain external acceptance. No paid resource, delete, migration or deploy action is performed by this repository PR.
