# BullionIQ — final repository-validation and production acceptance boundary (F90)

**F92 supersession:** Historical retired backend reference only. The active static React application requires no .NET API or server-side private storage. See [React-only hosting and acceptance](REACT-ONLY.md). Do not deploy the profiles below for F92.

**Current F90 architecture:** UnifiedJson on a private durable Linux volume is the only runtime provider. Cosmos and split JSON are retired runtime profiles; F75/F85 source capture and F87 offline migration remain available for real-data preservation. All external production gates remain unverified; see [current deployment](JSON-DEPLOYMENT.md). Historical tables below describe the original gate at F81.

**Status at F81 implementation:** The original functional roadmap closed 54/54 at F54; F65–F80 production-readiness packages are merged. F81 adds the CI certification gate. Its own merge and passing CI must be verified independently; no deployment, live integration, actual cost, user acceptance, or comprehensive security certification is claimed.

## Historical merge reconciliation (25 December 2026)

The following merge records were independently read from GitHub on 25 December. F66 has two merged PRs for the same feature package. F55–F64 are intermediate engineering improvements, not part of the separate 17-package F65–F81 tally. Counts refer to implementation packages, not external acceptance.

| Feature | Pull request | Merge commit | Code status |
|---|---|---|---|
| F54 (original MVP close) | [#75](https://github.com/rajeevp727/BullionIQ/pull/75) | `965f9e8e839e2db648043e333d06b8575a7061fc` | Merged |
| F65 | [#88](https://github.com/rajeevp727/BullionIQ/pull/88) | `6489eb6189140cc7a6cc926d6d04ff42b6e828c1` | Merged |
| F66 — offline | [#89](https://github.com/rajeevp727/BullionIQ/pull/89) | `a33f04828baddd4ccf6015fa6d17597d5c5022f8` | Merged |
| F66 — cross-tab | [#90](https://github.com/rajeevp727/BullionIQ/pull/90) | `7e9f1b4fcef789b4b0ae4eb80874f90e42a2d2b3` | Merged |
| F67 | [#91](https://github.com/rajeevp727/BullionIQ/pull/91) | `a29968578337d026d914d205db14d8783c69ae28` | Merged |
| F68 | [#92](https://github.com/rajeevp727/BullionIQ/pull/92) | `a2e77386008c3e73fcc16b2ef3d1ed317b91be46` | Merged |
| F69 | [#93](https://github.com/rajeevp727/BullionIQ/pull/93) | `bf829db94f4be829e09c5641fecc2778e7776c5c` | Merged |
| F70 | [#94](https://github.com/rajeevp727/BullionIQ/pull/94) | `29139971e9a46aa853fc5881d27af6d8c5b0da7f` | Merged |
| F71 | [#95](https://github.com/rajeevp727/BullionIQ/pull/95) | `d2a1e19a5ed45bfaa6d648cf918d4fcc53f340f0` | Merged |
| F72 | [#96](https://github.com/rajeevp727/BullionIQ/pull/96) | `bfb36a2d55b112f6d87d0509c3b79ee9854192f1` | Merged |
| F73 | [#97](https://github.com/rajeevp727/BullionIQ/pull/97) | `ea0f5056b35ea1435f888e022ebfc6c59f6c1691` | Merged |
| F74 | [#98](https://github.com/rajeevp727/BullionIQ/pull/98) | `bf468e0a179bf9b05431fadf2bedc1375a24f4fa` | Merged |
| F75 | [#99](https://github.com/rajeevp727/BullionIQ/pull/99) | `44e20c17135b899871b1c5bb6ff550bfe92615be` | Merged |
| F76 | [#100](https://github.com/rajeevp727/BullionIQ/pull/100) | `13261f3aba9816c60c18144894b953a9a1e35398` | Merged |
| F77 | [#101](https://github.com/rajeevp727/BullionIQ/pull/101) | `a64ca76752cd8fd1af9a0b26b7a7d80a726b841c` | Merged |
| F78 | [#102](https://github.com/rajeevp727/BullionIQ/pull/102) | `021742a1d40738c2774872dede1e3083aa857021` | Merged |
| F79 | [#103](https://github.com/rajeevp727/BullionIQ/pull/103) | `4b0d82e8f31994dc715d4aabbbed99bc12963322` | Merged |
| F80 | [#104](https://github.com/rajeevp727/BullionIQ/pull/104) | `b7c00fc92745bfd91268289eb2822026c1a17818` | Merged |

F80 PR CI 51755092842 passed 449 regression tests (143 API, 87 worker, 168 web, 51 ops), zero failures and all 12 targeted isolated HTTPS dynamic groups. Static scan zero findings within its limited scope, builds and dependency gates passed. PR frontend 51755092904, daily validation 51755092886 and dependency 51755092822 passed. Post-merge CI 51755292271 and daily validation 51755292406 passed. Initial F80 duplicate-authorization harness omitted Host; correction preserved both Authorization fields and the fresh dynamic suite passed. F76 Android PR CI 51012366157 verified the configuration-pending APK and synthetic emulator launcher; no configured physical-device acceptance, production signing or real OAuth proven.

## Unified JSON implementation reconciliation (25 December 2026)

| Feature | PR | Verified merge | PR CI / regressions |
|---|---|---|---|
| F86 — Unified account JSON | [#110](https://github.com/rajeevp727/BullionIQ/pull/110) | `745db835662728c2424ccc0e9b1880d2f1660ae6` | 51793186985 / 571 |
| F87 — Non-destructive migration | [#111](https://github.com/rajeevp727/BullionIQ/pull/111) | `a4d7c7ff25d1f8aa6d708a56eb2ad6f3f7ed1149` | 51793863628 / 580 |
| F88 — Retire runtime dependencies | [#112](https://github.com/rajeevp727/BullionIQ/pull/112) | `62a4981981c7d2f7d939c41bb2404fb5cea32c9e` | 51795094693 / 587 |
| F89 — Durability and recovery | [#113](https://github.com/rajeevp727/BullionIQ/pull/113) | `2849ae3129d787f80f11a38653a10ceaa3526101` | 51795779113 / 597 |
| F90 — Final repository certification | [#114](https://github.com/rajeevp727/BullionIQ/pull/114) | `82451a145a400e98874e002e02e8738c457c824e` | 51796372082 / 605 |

All listed PRs passed their applicable workflows before merge, with zero failures/skips.
F90 adds the explicit runtime dependency/layout gate, actual restored NuGet graph evidence,
private path ignore safeguards, and refuses residual retired provider configuration. The final PR and
[main push CI 51796566931](https://github.com/rajeevp727/BullionIQ/actions/runs/51796566931) independently confirmed
605/605 passing regressions, 15/15 targeted dynamic groups, zero targeted static findings, both
JSON-only policy checks and both dependency/build gates. Main daily validation 51796566899 passed.
F86–F90 repository implementation is complete, not production-certified. Real data,
auth provider, durable hosting and cost remain external. No deployment.

## Same-run repository gate

The main BullionIQ CI workflow runs on pull requests and main pushes. The web job must complete installation, high/critical npm audit, all three Node TAP suites, production build, static source scan, benchmark and syntax checks. The API job performs strict all-transitive NuGet audit restore (high/critical and audit availability warnings fail), Release build with security analyzers, all API tests, and 15 isolated Kestrel HTTPS dynamic groups, including cross-runtime contention, process restart and encrypted backup recovery. The web job verifies tracked runtime sources, templates and absence of recognizable private account/archive paths; the API job verifies the actual restored API dependency graph has no retired SDK. Both results are mandatory same-run evidence. The independent PR dependency audit and other applicable workflows remain in place; no external source uploads or paid scanners are used.

Each successful job captures the actual test summary and sanitized source/dynamic reports, validates minimum suite/source coverage (the latest F89 baseline and F90 regression coverage), and records evidence stamped with the **checked-out Git SHA**, GitHub run ID, attempt and trigger. PR checkouts may be GitHub's test merge commit rather than the PR head; the evidence identifies what actually ran. A required downstream repository-certification job verifies both jobs succeeded, the same checkout/run/attempt is used, all regression tests pass with none skipped, static findings are zero, all 15 DAST groups ran, and both dependency/build gates passed. Missing, malformed, stale, reduced, cross-run evidence or changed context fails closed. Rerun all jobs rather than only failed jobs if evidence attempts differ. It publishes the small `bullioniq-repository-validation` artifact for 14 days, containing counts, commit/run context, limited security scope and the external gates below. This is CI-backed evidence, not a signed attestation or independent audit. The gate validates job outputs, not screenshots, manually edited manifests or historical run assertions.

It deliberately always reports `productionStatus: blocked_external_acceptance`, `productionCertified: false`, `liveDeploymentVerified: false`, `actualCostVerified: false`. No arguments, credentials or private evidence can override these fields. Do not interpret passing checks as absence of vulnerabilities. Current high/critical audit passes are not a claim of zero lower-severity advisories. The separate release/production acceptance must be observed on the authorized deployed system.

## External production acceptance checklist

| Gate | State | Evidence required before production acceptance |
|---|---|---|
| Deployed web/API HTTPS and proxy headers | Unverified | Verified URLs, TLS/redirect, hosting CSP, exact CORS, readiness, rate limits, actual deployment smoke. |
| TriSend live email OTP / session | Unverified | Approved synthetic mailbox; request, verify, login, expiry/resend/reuse, stable app/role, refresh/logout and revocation; confirm session invalidation. |
| Google/Microsoft OAuth | Unverified | Real authorized app setup, redirect/state/PKCE/consent, login-CSRF and binding; F71 marker is not cryptographic initiation binding. |
| Durable private JSON | Unverified | Correct private mount, permissions, one writer and restart recovery; two-account CRUD with isolated dedicated synthetic accounts. |
| Live market feed/08:00 IST | Unverified | Provider validity, actual start/completion and delay, independently validated fresh/holiday behavior; schedule observation below. |
| Private worker / alert delivery | Unverified | Approved deployment, verified TriSend email-send contract, consent, claim/idempotency and opt-out recovery; no unsolicited emails. |
| Independent backup restore | Unverified | Encrypted off-volume backup, separate keys and retention, isolated restore drill and recovery timing, consent/claim reconciliation. |
| Android | Unverified | Configure actual approved HTTPS URL, build verified APK, device/browser/OAuth, release signing/distribution only if requested. |
| Browser and deployed security | Unverified | Execute responsive/theme/accessibility/privacy/navigation on actual browsers and authorized deployment-specific security checks; targeted SAST/loopback DAST only. |
| Live monitoring | Unverified | Health/5xx/provider and scheduler alerts, retention and access, real operational exercise. |
| Actual INR costs | Unverified | Review private actual statements and plan/overage limits for all relevant components; F78 only structural verification. |
| Owner end-to-end acceptance | Unverified | User verifies final integrated MVP against the approved environment. |
| Authenticated legacy data migration | Unverified | Non-destructive source capture, exact migration manifest, independent recovery and consent/claim reconciliation. No legacy runtime, paid resources or cloud deletion. |

### Schedule evidence, not a recording

Primary schedule 08:00 IST, conditional recovery 08:30 IST. Repository report at F80 main records a **24 Dec 2026** scheduled-primary start 09:05:36 UTC (14:35:36 IST), target 02:30 UTC, delay **395 minutes**, completion 09:05:38 UTC (approximately two seconds after start). Latest observed scheduled runs 51551741393 and 51558953588 succeeded on Dec 24, but the requested time was not met; no Dec 25 scheduled run was visible at the 25 Dec check. GitHub schedule delay remains an external blocker; do not claim exact timing or a continuous recording. No audio/video recording exists.

## Hand-off and scope

Use [functional acceptance](MVP-ACCEPTANCE.md), [operations acceptance](MVP-OPERATIONS-ACCEPTANCE.md), [JSON deployment](JSON-DEPLOYMENT.md), [monitoring](MONITORING.md), [static security](STATIC-SECURITY.md), [dynamic security](DYNAMIC-SECURITY.md), [zero-cost evidence](ZERO-COST-VERIFICATION.md), and the Android guide. Do not send real emails, purchase infrastructure, run destructive live operations or enable external services just to make the gate green. User may choose/configure a verified staging or production environment later. Do not mark production certified until the listed gates have real, authorized evidence.


**F83 follow-up:** Cosmos account-level backup/restore, preferences, history and private-worker claim storage are implemented for synthetic verification. Real account/emulator CRUD, atomic rollback, migration, independent disaster recovery, worker delivery/consistency, cost and production acceptance remain external. See [Cosmos setup](COSMOS-SETUP.md). The F82 deployment profiles remain inactive.

**F84 follow-up:** [Offline migration and independent recovery preparation](COSMOS-MIGRATION-RECOVERY.md) verifies F75 JSON and complete Cosmos exports, creates encrypted per-document/manifest-checksummed capsules, rehearses create-only recovery and complete read-back, and adds per-account delivery holds. Unknown legacy claims fail closed. Live export/import, provider disaster recovery, current consent reconciliation, cost and production acceptance remain unverified; no deployment.

**F85 follow-up:** [Private Cosmos transfer adapter](COSMOS-TRANSFER.md) implements bounded Strong-consistency full source capture, encrypted capture provenance and 15-minute target import plan, create-only hold-first restoration and complete two-scan target readback. 28 new synthetic tests; live Azure authorization, source-count and stopped-writers attestations, actual provider recovery, current consent, cost and production acceptance still unverified. No cloud operation, deployment or real email.


**F91 clean initialization follow-up (26 December 2026):** The owner reports no existing account data, so migration is not required for the reported situation. This does not independently establish that the legacy source is empty. The guarded [clean initialization procedure](CLEAN-INITIALIZATION.md) creates an exclusive new private root with one exact marker, tests empty default account reads without phantom files and verifies first authenticated persistence, isolation, restart and encrypted recovery in synthetic CI. The new gate requires 614 regressions and 16 dynamic groups. No actual host initialization, deployment, legacy deletion or paid provisioning. Real durable-host, live identity and cost acceptance remain unverified; if legacy records are discovered, use the migration workflow.
