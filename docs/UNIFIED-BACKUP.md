# Unified JSON private backup and recovery

This is an offline operator procedure, not a deployed service or scheduled production task.
It requires a Linux host, a service-owned private root (0700, account files 0600),
Node 22+, and a private backup destination outside the repo and storage root. Stop
**all** API and worker writers before backup/restore; do not run on GitHub Actions.
Keep the key independently protected from the archive, and never commit either.
Supply a securely generated 32-byte base64 key via the secret environment variable
`BULLION_BACKUP_KEY_BASE64` (not as a command-line argument).

```sh
node scripts/unified-backup.mjs create /private/bullioniq /private/archives/snapshot.enc --offline
node scripts/unified-backup.mjs verify /private/archives/snapshot.enc
node scripts/unified-backup.mjs restore /private/archives/snapshot.enc /private/recovered
node scripts/unified-backup.mjs restore /private/archives/snapshot.enc /private/recovered --apply --offline
```

The first restore command performs a dry run only. Both archive and applied restore
are exclusive create-only operations; neither replaces any source or backup.
A backup checks the exact directory inventory before/after reading every account,
verifies filenames, identities, revisions, prior-version digests, legacy claim
digests and required claims. Unexpected locks, temporary files, links, ownership
or permission problems fail closed. Exact account bytes are encrypted using
AES-256-GCM with a unified-specific authenticated domain and manifest SHA-256.
The archive is reread and verified after durable publication. Snapshot limit is
32 MiB total, 1,000 accounts plus metadata, and 64 MiB encrypted archive; larger
sets fail, not truncate. Retain older independent snapshots and the original
legacy migration archive if applicable. No actual backup has been taken here.

A restore writes a root-level permanent delivery-review marker first, writes
accounts as exact bytes, validates readback, then publishes the unified format
marker and syncs the new root and parent. Any interruption before publication leaves
an unpublished root; inspect it offline, never overwrite it and never manually
add a format marker. An original account recovery hold is preserved. Before any
real email, reconcile post-snapshot delivery claims, uncertain/provider-accepted
events and latest verified consent; do not automatically clear either hold or
marker. A snapshot cannot cover sends after its creation. Test an isolated
restored API and worker, verify two-account isolation and revisions, and compare
all originals before approving any private host cutover.

Crash/restart: stale exclusive-create locks deliberately block writes rather
than risk overlapping writers. Stop both processes, verify no writer remains,
check the authoritative account and previous backup, and inspect the orphaned
temporary data before removing only a confirmed orphan. Never remove the account
or delivery claims. A response interruption after rename is ambiguous: reread
the current revision before retry. The local Linux filesystem must honor fsync,
exclusive create and atomic rename; network shares, ephemeral filesystems and
multiple hosts are not supported.

CI exercises only synthetic data, including shared API/Node concurrency, stale
lock and hard-link rejection, actual process restart, encrypted backup/restore,
and restored two-account visibility. This is not acceptance of real account
data, disaster recovery on the actual host or production email.
