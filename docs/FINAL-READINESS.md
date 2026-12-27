# BullionIQ production readiness — F106

## Repository scope and current architecture

React/Vite static frontend (web, Android WebView, and iOS installable web app), direct TriSend authentication, local encrypted IndexedDB account documents and historical recovery vault. The optional encrypted GitHub-only shared storage via the existing TriSend API is prepared but not live verified or activated. The previous Worker/D1 design is retired from the active browser path. Public Node worker collects IBJA benchmarks on GitHub Actions; no BullionIQ .NET backend or Cosmos runtime. See [architecture](REACT-ONLY.md), [encryption](ACCOUNT-ENCRYPTION.md), [feature tracker](MVP-FEATURE-TRACKER.md), [static](STATIC-SECURITY.md) and [browser checks](DYNAMIC-SECURITY.md).

## Repository certification (not production certification)

The F106 minimum active regression inventory is 318: 58 worker, 172 web and 88 operational tests (all must pass, no skipped/failed/cancelled tests). CI requires strict high-severity npm audit, exact same-commit/run/attempt evidence, full build, 27 isolated real Chromium account groups, four compiled desktop/mobile UI groups, mobile install asset checks, targeted SAST with zero findings, and static-only source/bundle checks. Prior retired-backend test totals are not comparable.

The new release artifact gate permits only the expected HTML, manifest, hosting configuration, three icons, the two public market JSON files and hashed JS/CSS bundles. It rejects unexpected files, source maps, symlinks/hardlinks, arbitrary private JSON names, missing assets, inconsistent public source bytes and weakened hosting policy. It validates exact public observation fields, recomputes the report and collection metadata using the worker rules, and checks the actual gzip budgets. Evidence contains a SHA-256 digest of the sorted file inventory (paths, sizes, file digests), market report date/status, collection timing, mobile assets and build sizes. A historical but internally consistent market snapshot is not evidence of a current live feed. Reports and logs do not include private account records or provider secrets.

After GitHub CI succeeds, the repository certification artifact still declares production and actual cost unverified. It does not prove a comprehensive penetration test, the safety of a compromised origin/browser, the physical device, the cloud keyring or the state of production.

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
| Optional shared JSON | TriSend-only client, ordered requests, ambiguous-write reconciliation, cross-account backup tests; separate backend PR | Verify same-repository data-only branch, explicit public ciphertext risk decision, branch protections and TriSend API keyring, migration and two-device live sync; no automatic fallback or paid upgrades |
| Market feed | Report/observations consistency, F101 historical signals suppressed, primary/recovery policy | Current market snapshot publication remains separate from source merges; verify live data and 08:00/08:30 IST run timing; GitHub scheduler has no exact-minute SLA |
| Alerts | Local account preferences, deduplication and history | Private background email delivery is not enabled in static mode; actual user acceptance or separately approved provider design |
| Android | Configured debug APK pipeline and prior emulator smoke, shared web install assets | Stable release signing and physical-device WebView/OTP/document-picker test; native Google/Microsoft OAuth callback pending |
| iOS | Manifest and install assets | Real Safari Add to Home Screen and physical-device acceptance; no App Store IPA |
| Cost and operations | Offline zero-cost evidence validator | Actual INR invoices, shared domain/identity allocation, free plan limits, operator-approved monitoring and rollback |
| Accessibility and security | Targeted runtime/static checks and compiled UI | Actual-device accessibility and authorized penetration/security acceptance; user end-to-end sign-off |

## Decision

Repository-ready once all same-run checks pass. **Production acceptance remains blocked by external verification and explicit owner release approval.** No new resources, paid upgrades, secrets, production deployment or actual private-data migration are performed here. No percentage of production readiness is invented.

F106 supersedes the Cloudflare activation checklist with [GitHub storage operations](GITHUB-ACCOUNT-STORAGE.md). Recommended next steps: verify the data-only branch protections and safe TriSend release settings; separately design public-data-only publication that cannot deploy application code (if requested); review actual auth and device acceptance; run approved release only after external blockers are resolved or explicitly accepted.
