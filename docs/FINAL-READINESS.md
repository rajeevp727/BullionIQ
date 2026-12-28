# BullionIQ production readiness — F115

## Repository scope and current architecture

React/Vite static frontend (web, Android WebView, and iOS installable web app), direct TriSend authentication, local encrypted IndexedDB account documents and historical recovery vault. The optional owner-only React GitHub encrypted shared storage targets the same repository data branch; it is not live verified or activated. The previous Worker/D1 design is retired from the active browser path. Public Node worker collects IBJA benchmarks on GitHub Actions; no BullionIQ .NET backend or Cosmos runtime. See [architecture](REACT-ONLY.md), [encryption](ACCOUNT-ENCRYPTION.md), [feature tracker](MVP-FEATURE-TRACKER.md), [static](STATIC-SECURITY.md) and [browser checks](DYNAMIC-SECURITY.md).

## Repository certification (not production certification)

The F115 minimum active regression inventory is 339: 58 worker, 194 web and 87 operational tests (all must pass, no skipped/failed/cancelled tests). CI requires strict high-severity npm audit, exact same-commit/run/attempt evidence, full build, 29 isolated real Chromium account groups, four compiled desktop/mobile UI groups, mobile install asset checks, targeted SAST with zero findings, and static-only source/bundle checks. Prior retired-backend test totals are not comparable.

The new release artifact gate permits only the expected HTML, manifest, hosting configuration, three icons, the two public market JSON files and hashed JS/CSS bundles. It rejects unexpected files, source maps, symlinks/hardlinks, arbitrary private JSON names, missing assets, inconsistent public source bytes and weakened hosting policy. It validates exact public observation fields, recomputes the report and collection metadata using the worker rules, and checks the actual gzip budgets. Evidence contains a SHA-256 digest of the sorted file inventory (paths, sizes, file digests), market report date/status, collection timing, mobile assets and build sizes. A historical but internally consistent market snapshot is not evidence of a current live feed. Reports and logs do not include private account records or provider secrets.

After GitHub CI succeeds, the repository certification artifact still declares production and actual cost unverified. It does not prove a comprehensive penetration test, the safety of a compromised origin/browser, the physical device, owner token permissions or the state of production.

## Approval and release safety

Normal pushes, PRs and schedules cannot publish to Azure. All existing collection slots and data persistence remain unchanged. The manual **BullionIQ CI** main-branch verification-only workflow defaults to publication false. F104 fixes the former certification rejection of workflow_dispatch: it binds release intent, ref, commit, run and attempt into same-run evidence. A manually checked publication input on main is required before the CI release job can run; it also requires the successful repository job's explicit approval output and certified artifact digest. The reusable publisher rechecks the current main commit, complete build policy and isolated Chromium account/backup tests before upload; the CI release rebuild must reproduce the certified artifact digest. A mismatch stops the upload. Live post-upload probes now check all configured security headers and exact static artifact bytes, including the approved sync origin. No manual production release was invoked by F104.

The previously owner-approved manual daily-collection publication route is still separate: schedule never publishes, explicit main manual publication requires a newly persisted market commit, and its reusable publisher reruns the artifact, security and browser gates on the exact market commit. It does not have a preexisting CI artifact digest because the collector creates a new commit during that run. Prefer the full CI manual release route for software releases. The manual workflows must be verified in an authorized controlled release session; passing synthetic/repository checks is not actual delivery.

## Production acceptance matrix (external)

| Area | Repository evidence | External acceptance still required |
|---|---|---|
| Static web and Azure security | Complete artifact allowlist, CSP/header contract, exact publication probe and manual release gates | Verify latest approved release, origin, headers and live rendering; do not deploy without approval |
| TriSend authentication | Existing synthetic identity, OTP/OAuth/session tests | Real OTP delivery/expiry, Google and Microsoft OAuth redirect/CORS and logout/revocation on authorized accounts |
| Device local encrypted JSON | AES-GCM, nonextractable keys, isolation, CAS, tamper/missing-key rejection and restart | Physical Android, iOS and browser persistence, same-account key and recovery acceptance |
| Historical plaintext | Archive-first, byte readback, scope checks, interrupted-cleanup tests | Actual data review and encrypted archive export/verification; prior exports and guest data untouched, no secure erasure guarantee |
| Optional shared JSON | Owner-only GitHub client, account-scoped encryption, ordered requests, ambiguous-write reconciliation and cross-account backup tests | Verify same-repository branch marker, user-scoped token, recovery key, migration and two-device live sync; no automatic fallback or paid upgrades |
| Market feed | Report/observations consistency, F101 historical signals suppressed, primary/recovery policy | Current market snapshot publication remains separate from source merges; verify live data and 08:00/08:30 IST run timing; GitHub scheduler has no exact-minute SLA |
| Alerts | Local account preferences, deduplication and history | Private background email delivery is not enabled in static mode; actual user acceptance or separately approved provider design |
| Android | Configured debug APK pipeline and prior emulator smoke, shared web install assets | Stable release signing and physical-device WebView/OTP/document-picker test; native Google/Microsoft OAuth callback pending |
| iOS | Manifest and install assets | Real Safari Add to Home Screen and physical-device acceptance; no App Store IPA |
| Cost and operations | Offline zero-cost evidence validator | Actual INR invoices, shared domain/identity allocation, free plan limits, operator-approved monitoring and rollback |
| Accessibility and security | Targeted runtime/static checks and compiled UI | Actual-device accessibility and authorized penetration/security acceptance; user end-to-end sign-off |

## F110–F115 release scope

- F110 exercises two isolated client instances in Chromium with an in-memory GitHub API. It verifies create, read, edit, delete and duplicate suppression. Node tests cover separate encrypted backup recovery and conflicting writes.
- F111 pauses polling in hidden tabs and during reported outages. Reconnection or focus refreshes the shared account. An unsaved draft remains in memory while open. A user retry of the same draft preserves the purchase ID. There is no offline write queue. Check the shared ledger after an interrupted save before starting another draft.
- F112 signs out after ten minutes without trusted interaction, including time spent in the background. Resume checks the deadline. Unsaved drafts can be lost at sign-out. Remote session revocation requires connectivity.
- F113 loads chart code on demand, coalesces overlapping refresh requests, preserves unchanged ledger references and improves mobile form sizing.
- F114 requires the full regression, browser, audit, source and artifact checks above.
- F115 ties repository evidence to the tested commit. Release through the approved main workflow and verify the published bytes, headers and UI. Record live authentication, token permissions and physical-device checks separately.

## Recovery

If live verification fails, inspect the published artifact before another upload. For a software rollback, revert the release through a reviewed PR, run full CI and obtain approval for the replacement release. Preserve account-data history and local backups. Never reset the data branch as a software rollback. See [GitHub storage operations](GITHUB-ACCOUNT-STORAGE.md).
