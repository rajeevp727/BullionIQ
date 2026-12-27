# BullionIQ — Enterprise improvement plan

**Historical requirements/evidence (pre-F93):** backend-specific instructions, benchmarking and external acceptance no longer describe the active architecture. Use [React-only](REACT-ONLY.md) and [current readiness](FINAL-READINESS.md). Retired server implementation is recoverable from the F92 Git snapshot.

Owner-approved scope: professional fintech UI/UX, functional completeness, secure JSON persistence, real TriSend authentication, optional future Cosmos DB. Budget objective ₹0/month. Live provider and deployment acceptance separate from functional MVP. Browser testing waived; do not record it as passed.

## Delivery rules
Up to two improvement tickets per PR (owner-approved), with separate acceptance checks; sequential Feature{N}/description branches, focused positive/negative/boundary tests and full CI before automatic merge. Parallelize independent reads/tests within a feature. Record PR, commit, CI links, limitations and dates here after each milestone. Coordinate with MVP-FEATURE-TRACKER.md; never duplicate feature work or advance before required automated checks pass. Numbering below is a work-package ID, not a reserved branch number.

## Improvement backlog

| ID | Work package | Status | Acceptance criteria |
|---|---|---|---|
| IMP-01 | Account partition contract | Merged / automated verified | Exact /userId Cosmos partition path verified; identity isolation regression tests |
| IMP-02 | JSON persistence adapter | Merged / automated verified | Atomic writes, isolated user files, revision conflicts, restart persistence; private directory; optional Cosmos |
| IMP-03 | API security and readiness | Merged / automated verified | Exact CORS, security headers, fail-closed auth, dependency readiness and safe errors |
| IMP-04 | Backup and restore | Merged / automated verified | Validated private backups, restore dry run, rollback and isolation |
| IMP-05 | Alerts and notification history | Core merged / automated verified; integration pending | Independent dip rules, preferences, deduplication, scheduled evaluation, mock delivery tests |
| IMP-06 | TriSend integration and connector configuration | CI pending | Real auth contract preserved, configuration validation, mocked tests, live acceptance tracked separately |
| IMP-07 | Monitoring and reliability | CI pending | Actionable errors, retry bounds, health and collector monitoring |
| IMP-08 | Design system and themes | Merged / automated verified | Consistent tokens, typography, light/dark preference, contrast and responsive layout |
| IMP-09 | Navigation and accessibility | Merged / automated verified | Working navigation, semantic controls, focus management, keyboard operation |
| IMP-10 | Dashboard and market intelligence | CI pending | KPI clarity, provenance, chart ranges, loading/empty/error states |
| IMP-11 | Purchase and portfolio workflow | CI pending | Search, filters, sorting, pagination, safe export, delete confirmation and accurate totals |
| IMP-12 | Settings and account experience | Pending | Consistent validation, status feedback, preferences and session lifecycle |
| IMP-13 | Performance and resilience | Pending | Measured build/runtime budgets, lazy loading where useful, no unnecessary fetches |
| IMP-14 | Functional MVP certification | Pending | All internal criteria tested and merged; demo instructions and external connector checklist |

## Work log

- 13 Dec 2026: Created improvement backlog. IMP-01 started on Feature32/cosmos-user-partitioning. Feature31 PR #52 merged after all three CI workflows passed. No live integration or browser acceptance claimed.

## Status definitions
Pending, In progress, CI pending, Merged / automated verified, Blocked / external acceptance. Functional completion requires evidence for every in-scope criterion. Production readiness additionally requires live acceptance and billing verification.

- 13 Dec 2026: Added exact partition path validation at API startup and six positive/negative test cases. CI and live acceptance pending.

- 13 Dec 2026: IMP-01 PR #53 merged as 64de8e34f54583e925f66330b7c57084afb029cd after CI runs 49071371621, 49071371628 and 49071371590 passed. IMP-02 adds opt-in authenticated JSON persistence, hashed account filenames, atomic replacements, process-local revision locking, conflict responses, restart/isolation/corruption/concurrency/cancellation tests and configuration instructions. CI pending; live API acceptance, filesystem backup and readiness checks separate.

- 13 Dec 2026: IMP-02 PR #54 merged as 1906831407fcb7a81b2378ef8e3ed5ea8690e6c3 after CI runs 49071827948, 49071827970 and 49071827959 passed. IMP-03 implements exact HTTPS origins (development loopback exception), restricted CORS methods and headers, no-store for unauthorized and authorized data responses, bounded storage readiness probes and 20 regression cases. CI pending; live provider and endpoint acceptance remain separate.

- 13 Dec 2026: IMP-03 PR #55 merged as 71e73ca0e6a66989527333c4ddee88a928092377 after all three CI workflows passed. IMP-04 implements previous-version backup, checksum and account validation, authenticated preview and revision-safe restoration/rollback, with four additional store regression tests. CI pending. Same-volume single-version recovery only; independent disaster recovery and UI integration deferred. Corrupt current documents require operator recovery; no automatic overwrite.

- 13 Dec 2026: IMP-04 PR #56 merged as 0f54a05791addeae26689424492a79c44c22137b after CI runs 49073018789, 49073018795 and 49073018800 passed. IMP-05 adds deterministic alert rules, private per-account history, opt-in daily worker integration, simulated delivery and seven test groups. Configure BULLION_ALERTS_ENABLED=true, BULLION_ALERT_ACCOUNTS_FILE and BULLION_ALERT_HISTORY_DIR as absolute private paths outside the repository and web root on durable storage. BULLION_ALERT_SIMULATE=true enables simulation only; no real sends. Account configuration is operator-managed; authenticated preference UI/API, durable scheduler deployment, real delivery, retention and multi-process coordination remain pending; do not certify end-to-end alerts yet.

- 13 Dec 2026: IMP-05 PR #57 merged as bcfe3a397d0afed437b98dd6d414a613c0b88dc7 after CI runs 49073428491, 49073428469 and 49073428461 passed. Owner approved two tickets per PR. IMP-06/07: hardened TriSend origin/callback/identity validation, disabled backend redirects and cookies, parallel storage/auth readiness, route-level request timing, bounded collector retry attempts/backoff, and five additional test groups. CI pending. Live authentication, operational monitoring deployment and alert preference integration not certified.

- 13 Dec 2026: Feature38 adds theme tokens, persistent theme toggle, responsive layout, semantic dashboard navigation, skip link, focus management and keyboard regression tests. CI pending; visual contrast and real browser accessibility acceptance not verified.

- 13 Dec 2026: Feature38 PR #59 merged c4544bfb8306409973531366994849069e64a1bd after CI runs 49077206341, 49077206324, 49077206390 passed. Browser acceptance waived, not passed. Feature39 implements portfolio KPIs, dashboard loading/error states, chart range high/low, purchase search/filter/sort/pagination, integer-unit totals, explicit deletion confirmation and formula-neutralized full CSV export. Four new test groups; CI pending. Browser and live integrations remain unverified.
