# Clean UnifiedJson initialization (no legacy account data)

**F92 supersession:** Historical retired backend reference only. The active static React application requires no .NET API or server-side private storage. See [React-only hosting and acceptance](REACT-ONLY.md). Do not deploy the profiles below for F92.

Use this path **only when the owner has confirmed there are no existing BullionIQ account records to preserve**. The owner reported no existing account data on 26 December 2026; this is an operator statement, not an independent scan of the former provider. If any legacy records or archived account data are discovered, stop and use [non-destructive migration](UNIFIED-MIGRATION.md) instead. Do not delete the old cloud account or any archives.

The command is offline, does not connect to Cosmos or TriSend, creates no cloud resource, and does not start or deploy the app. It requires Linux, Node 22+ with raw JSON support, a pre-existing owner-only (0700), service-owned parent directory on a verified persistent local filesystem outside Git/application/public roots, and a **new nonexistent child path**. Do not initialize a pre-existing mount directory, even if it appears empty. Instead initialize a new child on the mounted volume, or initialize the host source directory before binding it into a container. Both future writers must use the same service UID. Do not acquire storage or incur cost merely to run these checks.

Run the following as that service identity with both API and private worker stopped, substituting the approved private destination, e.g. /var/lib/bullioniq/private-unified if its existing parent satisfies the requirements:

```sh
# Dry run: validate the destination, no files created.
node scripts/unified-initialize.mjs initialize /private/storage/new-root

# Explicitly confirm the absence of legacy account data and stopped writers.
node scripts/unified-initialize.mjs initialize /private/storage/new-root --apply --offline --confirm-no-existing-data

# Before the first write, verify exact marker, mode and empty inventory.
node scripts/unified-initialize.mjs verify /private/storage/new-root --offline
```

Successful apply/verify returns `status: empty_root_verified`, `initialized: true`, `accounts: 0` and `storageProvider: UnifiedJson`. The root is created exclusively with mode 0700 and contains only the owner-only 0600 `.unified-format` marker, exact bytes `bullioniq-unified-v1\n`. No account is pre-created, no fake production account is inserted, and no legacy fallback is available. The marker is published after durable write and then read back, and the parent directory is synced. Existing empty/populated/linked roots, unsafe permissions, relative or repository paths, and concurrent initialization attempts fail closed. Private CLI execution is prohibited in GitHub Actions; CI calls functions only against synthetic isolated temporary roots.

Verification of a pristine root intentionally fails once any account has been saved or unexpected files appear. Never reinitialize a used directory. If an interrupted initialization leaves a directory without the exact marker, preserve and inspect it offline, select another new destination, and never add a marker manually.

In later separately authorized use, the first verified TriSend account read returns a new empty ledger/default alert preferences without creating a file. The first successful account write creates its own hashed private JSON envelope. A second account gets a different file and cannot read or change the first. The isolated API checks also exercise stale revision handling, worker interoperability, process restart and encrypted recovery. Actual TriSend identity, final-host durability and billing are not certified by these fixtures. For future private root recovery use [unified backup](UNIFIED-BACKUP.md), with retained off-volume archives and separate keys. Restores keep the delivery-review latch on until independent reconciliation. Keep email disabled until separately approved and verified.
