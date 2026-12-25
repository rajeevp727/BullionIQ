# Cosmos migration, independent recovery and integrity (F84)

**F88 runtime retired:** retained solely as historical schema and explicitly authorized offline legacy capture/recovery documentation. Do not enable or deploy a Cosmos runtime profile. Use [unified migration](UNIFIED-MIGRATION.md); no cloud data deletion or live transfer is authorized.

**Offline code preparation.** F84 does not connect to, create, modify or deploy any Cosmos account, call TriSend, run a real migration, change consistency, activate an alert worker, or certify costs. The live Azure export/import and recovery acceptance boundary remains external. F85 now supplies a separately approved operator adapter; see [private transfer runbook](COSMOS-TRANSFER.md). Both F82 profiles stay inactive.

## What is supported

- Authenticate and inventory the F75 encrypted JSON snapshot, including current/previous ledgers, active/previous alert preferences, complete histories, claims and the restore marker. Preserve the current authenticated user ID as the existing Cosmos item ID and partition on /userId. Old JSON revisions are not transferred as Cosmos ETags; new actual Cosmos revisions will be issued by the service. Do not upload old ETags, SDK metadata or JSON revision tokens.
- Validate the structured complete Cosmos export contract described below, preserving every recognized record and verifying relationships. Remove only the top-level Cosmos service metadata fields (_rid, _self, _etag, _attachments, _ts). Document IDs, user IDs, profile, targets, purchase order/amounts, previous ledger, consent/mailbox, event IDs/statuses and claims are retained. Legacy missing email opt-in becomes explicitly false. Unrecognized fields/kinds, unsupported IDs, invalid purchase/date/consent, orphan backups, duplicate identities, precision-changing numbers, missing claims for terminal events, bad partitions and expiration defaults fail closed. Some unusual previously accepted legacy values may need manual review; no silent coercion or deletion.
- Legacy preference backups become private archive-only auxiliary items of kind alert-preferences-backup (id __bullioniq-v1-alert-preferences-backup, with -aux on a collision); no API or worker reads historical preferences as active consent. Legacy claims are keyed on SHA-256 of the JSON account/event pair. Match each to the full history before converting to the F83 per-event Cosmos claim ID. Empty/partial claims are preserved as non-retry evidence using a digest and null timestamp if no valid timestamp exists; keep the original encrypted F75 archive for the exact bytes and historical revision provenance. **An unmatched legacy claim blocks the entire migration**; never drop it. A native Cosmos claim already contains the event ID and remains protected even if the corresponding history is absent. Terminal uncertain/accepted events must have a durable claim.
- Each account receives a private permanent recovery-hold item with id __bullioniq-v1-recovery-hold (same -aux collision rule), kind recovery-hold, ttl=-1, reason recovery-reconciliation-required. Both active and archive-only accounts receive a hold. The live worker checks holds for all enumerated accounts before any live run, again before account processing, and after a successful claim/uncertain update immediately before final preference verification. Presence, identity mismatch or read failure blocks sends even if the environment says reviewed. Simulation remains available; no runtime auto-clear. A stale snapshot can omit claims made after capture. Hold reconciliation is mandatory, and keep workers stopped until that step; a race after the last check is still possible.
- The capsule is versioned, AES-256-GCM authenticated with a separate Cosmos-recovery domain and independent 32-byte key, includes a source digest, sorted per-document SHA-256 and manifest digest. Every verify/rehearse step revalidates schema and record/manifest hashes; no account identifiers, paths, emails, keys or record hashes in CLI reports. Use exact owner-only paths outside the working repository. Private CLI commands refuse public GitHub Actions.
- Limits: 1,000 accounts, 20,000 destination items, 32 MiB cumulative normalized document bytes, 1.5 MB item limit, 1.8 MB ledger-plus-prior backup pair, 64 MiB encrypted/file limit. The F75 source has its own 10,000-file and 32 MiB limits. A failed gate means review/redesign; do not split or discard claims to bypass it. The tooling rejects positive TTL and uses ttl=-1; compatible Cosmos unique-key policy and actual service limits still need operator verification.

## Local commands (Unix, private operator only)

Use the existing F75 process to pause all API writers and both workers and create and verify a private encrypted JSON backup. Set the original F75 backup key using your private secret environment, BULLION_BACKUP_KEY_BASE64. Set a **different** randomly generated 32-byte Base64 key using BULLION_COSMOS_RECOVERY_KEY_BASE64; never use command arguments, copy secrets into the repo, store them in logs, or print them. Store keys in approved separate recovery custody. Use canonical absolute owner-only paths, directories mode 0700 and files mode 0600; no symlinks, hardlinks, repository files, overwrites or permissions bypass.

```sh
# After backup verification and all writers stopped:
node scripts/cosmos-recovery.mjs migrate-json /private/vault/json.biq /private/vault/migration.biq --offline
node scripts/cosmos-recovery.mjs verify /private/vault/migration.biq
node scripts/cosmos-recovery.mjs rehearse /private/vault/migration.biq
```

The script takes an authenticated snapshot in memory; creates a new protected encrypted capsule (exclusive publication); and rehearses a restore using only an isolated in-memory create-only target. It checks empty target/partition, imports all recovery holds first, creates every record, then compares the **full** read-back set and content to the expected canonical documents. A partial failure or nonempty target is not a successful restore and is not automatically retried, deleted or overwritten. The operation does not execute cloud requests.

For an already authorized, independently captured **complete** offline Cosmos export, use the exact private input envelope:

```json
{"version":1,"partitionKey":"/userId","documents":[]}
```

The empty array above demonstrates the shape only. Include **all** documents across all partitions, all auxiliary records, all claims and all holds (if present); this is not the public application projection or the worker preference query. Ensure an approved export process stops writes, exhausts pagination, verifies the expected total, source identity and consistency, and preserves precise JSON numbers. The offline command cannot know whether an operator-supplied export omitted entire accounts or post-snapshot changes. Never treat a partial export as a backup. F84 offline commands have no cloud transport or credentials. F85 provides the separate [private transfer adapter](COSMOS-TRANSFER.md) with authenticated capture provenance.

```sh
node scripts/cosmos-recovery.mjs backup-cosmos-export /private/export/full.json /private/vault/cosmos.biq --offline
node scripts/cosmos-recovery.mjs verify /private/vault/cosmos.biq
node scripts/cosmos-recovery.mjs rehearse /private/vault/cosmos.biq
```

Optional **private plaintext handoff**, from a verified capsule, for a later separately approved import. Only use this after reviewing the exposure of decrypted data; it produces a new owner-only file, not a cloud import, with every hold first:

```sh
node scripts/cosmos-recovery.mjs prepare-import /private/vault/cosmos.biq /private/import/new-target.json --offline --private-plaintext
```

It verifies and rehearses before exclusive publication. The output includes private records and mailbox bindings: keep it on approved private encrypted storage, not the repo, browser, logs or shared locations. Limit access and dispose according to the approved retention policy after import. Use encrypted capsules for durable backups.

## Live import/recovery gate (separate explicit approval)

1. Confirm target and source ownership, exact HTTPS identity, free eligibility and quotas. Keep source/target APIs and private workers stopped. Review Cosmos partition key, TTL, unique keys, pricing, permissions and consistency. Do not create infrastructure or change tiers to pass acceptance. Keep a protected independent source archive and its keys in separate failure domains.
2. Choose an existing approved, **empty isolated** target; not production. The F84 create-only adapter contract is exercised by a synthetic memory target. F85 provides a separately approved private Azure export/import adapter, tested with synthetic transport, not a live account; actual provider execution still requires authorization. Never upsert, delete claims or overwrite current target items; create recovery holds first and verify each before importing remaining documents. After interruption, stop and review the isolated target, do not automatically resume or erase. Read back the entire target, with all pages, independent count and content/digest comparison, excluding only service metadata. Compare a complete privately captured target export to the original encrypted capsule using:

   `node scripts/cosmos-recovery.mjs verify-target /private/vault/cosmos.biq /private/export/target.json --offline`

   The verifier requires every hold and explicit ttl=-1 on all target items before comparing. It rejects missing/extra accounts or records, mismatched financial values, duplicate identities and malformed documents. It ignores only native service metadata and order. Offline comparison proves exact supplied target contents, not live export completeness or provenance.
3. Verify real SDK transaction/ETag behavior, conflict and rollback, API readiness/identity, cross-account read/write isolation, all ledger and backup records, preference/history response contract and worker simulation. Verify the existing JSON source hasn't changed during cutover; retain source and roll back host routing only by explicit approved procedure. No automatic cutover. 
4. Reconcile any post-snapshot claims, historical uncertainty, provider acceptance, recipient binding and **current independently verified consent**. Review actual account Strong reads and TTL. Never turn off a hold just to make a test pass. The repository has no command to release holds; removal requires a separate authorized operator change after reconciliation, with durable evidence. Do not run both JSON and Cosmos workers for the same accounts. Perform real delivery only with explicit approval after all safety gates.
5. Review independent backup copies, key access/recovery, retention, restore timing (RPO/RTO), natural outage and failure-domain scenarios, and actual zero-budget evidence. The F83 single previous-ledger version is not disaster recovery. Record real acceptance separately; synthetic tests do not establish live availability, Cosmos service-level behavior, actual cost, or disaster-recovery objectives.

## Regression

F84 adds 26 offline migration/recovery operations tests and four worker recovery-hold tests, including precision loss, cross-account identity, partial/missing/unknown claims, tamper/ciphertext failure, no write on invalid source, target conflicts, read-back corruption, private file permissions and hold timing. The existing repository certification gate requires all 105 worker, 168 web, 103 operations and 152 API regressions (528 in total), plus its existing builds, audits and 12 isolated HTTPS groups. No private data or credentials in CI; tests generate fixtures only.
