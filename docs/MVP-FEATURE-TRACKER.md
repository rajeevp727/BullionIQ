# BullionIQ — MVP Feature Tracker

**Repository:** `rajeevp727/BullionIQ`  
**Product:** Personal gold and silver buying intelligence for India  
**Current stack (repository baseline):** React + Vite, JavaScript market-data worker, .NET 10 data API, TriSend authentication, unified private account JSON; legacy Cosmos/split JSON capture and migration tooling retained (runtime retired in F88).
**Budget objective:** ₹0/month. This is a target, not a verified billing guarantee.  
**Last updated:** 26 December 2026

## 1. Working agreement

1. Work on exactly one feature at a time.
2. Inspect the current implementation before changing it.
3. Implement the feature, run relevant tests, fix failures, and run regression tests before starting the next feature.
4. The assistant owns feature-level testing. The project owner does not need to test individual features.
5. The project owner will verify the complete MVP once all features are ready.
6. A feature is **Verified complete** only after the assistant has actually run and passed its acceptance tests. If a required live service, credential, deployment, or device is unavailable, record the limitation as **Blocked / external acceptance**. Never claim an unrun test passed.
7. Update this tracker after every feature milestone with implementation notes, test commands/results, blockers, and date.
8. Preserve existing working functionality, data, and security controls. Never expose Cosmos DB keys, TriSend secrets, provider credentials, or tokens in browser code or Git.
9. Each feature uses its own branch. No unrelated features are bundled together.
10. Merge a feature PR into `main` after required automated checks pass and no known critical regression remains. Deployment, live-provider and end-to-end acceptance are tracked separately; never mark a feature Verified complete or production-ready until those external checks pass. The project owner has authorized automatic merging for all feature PRs once required automated checks pass; external acceptance may remain pending and must be recorded separately.

## 2. Branch naming convention

Use this exact pattern:

`Feature{N}/description-of-feature`

Examples:
- `Feature1/mvp-feature-tracker`
- `Feature2/email-otp-authentication`
- `Feature3/cosmos-user-data-isolation`
- `Feature4/market-history-validation`
- `Feature5/gold-silver-dashboard`

Use the next sequential feature number for the next feature started. Keep the description short, lowercase, and hyphen-separated.

## 3. Feature delivery and automatic merge workflow

For every feature:

1. Create `Feature{N}/description` from the latest `main`.
2. Inspect existing code and define acceptance criteria.
3. Implement only that feature and its directly related tests/docs.
4. Run focused tests.
5. Run the full relevant regression suite (repository CI currently runs frontend/worker tests, frontend build, deployment/restore script syntax checks, .NET restore/build, and .NET API tests).
6. Fix failures and repeat tests until passing.
7. Deploy the feature to the configured test/staging environment, where deployment is supported.
8. Verify deployment health and the feature's relevant live behaviour. External checks requiring unavailable credentials or human-operated OAuth/email accounts must be marked blocked, not passed.
9. Open a PR from the feature branch to `main`.
10. Enable GitHub auto-merge for every PR as soon as it is eligible. If GitHub auto-merge is unavailable, merge immediately after all required automated checks pass. Never bypass failing checks or merge a known critical regression. Record external acceptance separately and do not call the feature production-ready until it passes.
11. Confirm the merge commit and update this tracker before starting the next feature.

**Release safety:** Auto-merge is the default for every PR. It must remain conditional on successful required automated checks; never bypass failing checks or merge a known critical regression. Live-provider/deployment acceptance is tracked separately and may remain pending under the project owner's standing merge authorization.

## 4. Status definitions

| Status | Meaning |
|---|---|
| Not started | Work has not begun |
| In progress | Currently being implemented |
| Implemented — verification pending | Code exists or is reported to exist, but current acceptance tests have not been run and passed |
| Blocked / external acceptance | Requires a live service, secret, provider account, deployment, device, or operator action unavailable to the assistant |
| Verified complete | Assistant ran the stated acceptance tests successfully and recorded evidence |
| Failed | Acceptance test failed; fix before moving on |

**Baseline note:** The initial statuses below reflect the repository documentation inspected on 7 December 2026. They are not fresh test results. No feature is marked Verified complete by this tracker until tests are actually run and evidence is recorded.

## 5. MVP feature inventory

### A. Authentication and account

| ID | Feature | Initial status | Acceptance criteria |
|---|---|---|---|
| AUTH-01 | Email OTP sign-in through TriSend | Implemented — external acceptance pending | Request and verify OTP; invalid, expired, reused and throttled OTPs are rejected |
| AUTH-02 | Google sign-in through TriSend OAuth | Implemented — external acceptance pending | Complete state/PKCE flow with configured provider credentials and registered redirect URI |
| AUTH-03 | Microsoft sign-in through TriSend OAuth | Implemented — external acceptance pending | Complete state/PKCE flow with configured provider credentials and registered redirect URI |
| AUTH-04 | Session refresh and logout | Implemented — external acceptance pending | Valid refresh works; invalid/expired session is rejected; logout clears session |
| AUTH-05 | Browser token handling | Implemented — verification pending | Access/refresh tokens are memory-only; none in localStorage/sessionStorage |
| AUTH-06 | Server-validated identity | Implemented — external acceptance pending | Data API derives user ID from TriSend validation, not client-supplied identity |

### B. Dashboard and market intelligence

| ID | Feature | Initial status | Acceptance criteria |
|---|---|---|---|
| MKT-01 | Gold 24K/999 benchmark | Implemented — external acceptance pending | Validated INR/gram observation, source and observation date are shown |
| MKT-02 | Silver 999 benchmark | Implemented — external acceptance pending | Validated INR/gram observation, source and observation date are shown |
| MKT-03 | Independent gold BUY/WAIT signal | Implemented — verification pending | Gold signal calculated independently with explainable reasons |
| MKT-04 | Independent silver BUY/WAIT signal | Implemented — verification pending | Silver signal calculated independently with explainable reasons |
| MKT-05 | Insufficient-history safeguard | Verified complete | BUY suppressed when fewer than required observations exist |
| MKT-06 | Stale-data safeguard | Implemented — verification pending | BUY suppressed when latest observation is stale |
| MKT-07 | Missing/invalid market data handling | Implemented — verification pending | No fabricated fallback prices or false BUY signal |
| MKT-08 | Historical price charts | Implemented — verification pending | Charts use stored observations; insufficient data has a clear empty state |
| MKT-09 | Data source and freshness labels | Implemented — external acceptance pending | Source, observation date and freshness are visible |

### C. Market history collection and operations

| ID | Feature | Initial status | Acceptance criteria |
|---|---|---|---|
| DATA-01 | Historical observation import | In progress | Imports valid history from configured start date |
| DATA-02 | Daily scheduled collection | Implemented — verification pending | GitHub Actions schedule runs at 08:00 Asia/Kolkata |
| DATA-03 | Idempotent observation persistence | Implemented — verification pending | Repeated collection does not duplicate observations |
| DATA-04 | Provider retry/failure handling | Implemented — verification pending | Transient failures retry within bounds; persistent failures fail visibly |
| DATA-05 | Market data backup artifact | Verified complete | Dated artifact contains observation/report files |
| DATA-06 | Market data restore tooling | Implemented — verification pending | Dry-run validates backup; apply restores only after explicit command |

### D. Purchase records, profile and user data

| ID | Feature | Initial status | Acceptance criteria |
|---|---|---|---|
| USER-01 | User profile persistence | Implemented — verification pending | Authenticated profile is stored and retrieved for the correct user |
| USER-02 | Monthly gold/silver accumulation targets | Implemented — verification pending | Targets persist and remain isolated by authenticated user |
| USER-03 | Gold purchase records | Implemented — verification pending | Create/read/update/delete behaviour works as defined by current UI/API |
| USER-04 | Silver purchase records | Implemented — verification pending | Create/read/update/delete behaviour works as defined by current UI/API |
| USER-05 | Existing browser ledger migration | Implemented — verification pending | First sign-in migrates existing ledger safely and retains local backup |
| USER-06 | User data isolation | Implemented — verification pending | Two accounts cannot read or mutate each other's profile, targets or purchases |
| USER-07 | Settings/profile editing | Implemented — verification pending | Editable profile values persist and reload correctly |

### E. Data API, database and security

| ID | Feature | Initial status | Acceptance criteria |
|---|---|---|---|
| SEC-01 | Authenticated .NET data API | Implemented — verification pending | Anonymous data access rejected; authenticated access succeeds |
| SEC-02 | Cosmos DB user partitioning | Implemented — verification pending | Documents use authenticated user ID and configured `/userId` partition key |
| SEC-03 | Cosmos CRUD integration | Blocked / external acceptance | Real/emulator-backed create/read/update/delete tests pass |
| SEC-04 | CORS and security headers | Implemented — verification pending | Deployed HTTPS responses enforce exact origins and required headers |
| SEC-05 | Readiness and health checks | Implemented — verification pending | Readiness accurately reports unavailable database dependency |
| SEC-06 | Secrets protection | Implemented — verification pending | Cosmos keys and provider secrets remain server-side and out of source control |
| SEC-07 | Backup/restore for user data | Blocked / external acceptance | Cosmos backup policy and restore are configured and verified in a non-production environment |

### F. Notifications and production readiness

| ID | Feature | Initial status | Acceptance criteria |
|---|---|---|---|
| NOTIFY-01 | Email alerts | Not started / disabled | Opt-in alert types are implemented and sent through server-side TriSend without exposing tenant secrets |
| PROD-01 | Frontend deployment | Blocked / external acceptance | Production URL serves the tested build over HTTPS |
| PROD-02 | API deployment and cloud sync | Blocked / external acceptance | Deployed API connects to provisioned Cosmos and TriSend; end-to-end sync passes |
| PROD-03 | OAuth and email provider configuration | Blocked / external acceptance | Google/Microsoft callbacks and real OTP delivery work on production origin |
| PROD-04 | Monitoring and failure alerts | Blocked / external acceptance | Collector/API/readiness failures generate actionable alerts |
| PROD-05 | Cost verification | Blocked / external acceptance | Actual Azure, hosting and messaging billing is checked against the ₹0 target |

## 6. Non-goals for this MVP

Unless explicitly approved as a scope change:
- Multi-user SaaS subscriptions and payments.
- Automated trading.
- SMS/WhatsApp notifications.
- AI forecasting or chatbot.
- Native Android APK and Play Store release.
- Retail/jeweller quote capture and GST/making-charge comparison.
- Official IBJA commercial API credentials.

## 7. Feature work log

| Date | Feature ID | Branch | Implementation / test evidence | Result / next action |
|---|---|---|---|---|
| 7 Dec 2026 | TRACKER-01 | `Feature1/mvp-feature-tracker` | Added MVP inventory and delivery policy. PR #20 passed all three Actions workflows and was squash-merged as `408d959aa5ace4354c29d5640bfa6855942da89f`; tracker verified on `main`. | Complete; documentation-only, deployment not applicable. |
| 11 Dec 2026 | AUTH-01 | `Feature2/email-otp-authentication` | Extracted OTP request and verify→exchange into testable auth-client functions; React AuthPanel now uses them. Session-validation failures remain visible instead of closing the sign-in panel. Focused OTP tests cover accepted request, payload shape, validation, invalid/expired/reused/throttled responses, exchange ordering and incomplete sessions. Latest GitHub Actions frontend CI run #53: 25 Node tests and Vite production build passed. Main CI run #35: frontend tests/build/script checks and .NET 10 restore/build/API tests passed. Daily analysis run #65 passed. PR #21 squash-merged as `688addb09f364c9acec5181f8ca3f8665194c481`. | Code + automated CI verified and merged. External acceptance still pending: live TriSend email delivery, real OTP expiry/reuse/rate limits, deployed frontend CORS/origin and end-to-end sign-in have not been verified. Not production-accepted yet. |
| 12 Dec 2026 | AUTH-02 | `Feature3/google-oauth-authentication` | Hardened OAuth launch URL validation, extracted callback parsing and added focused Google OAuth launch/callback/exchange tests. PR #22: all three GitHub Actions workflows passed — BullionIQ CI #48785479433, daily market analysis #48785479593 and frontend CI #48785479506. PR #22 squash-merged as `5a525f4d4e5eb29e20c9dd9090828e0c5ccd4390`. | Code + automated CI verified and merged. External acceptance remains pending: Google credentials, exact registered TriSend callback, BullionIQ redirect allow-list, deployed frontend origin/CORS and real Google sign-in. Not production-accepted yet. |
| 12 Dec 2026 | AUTH-03 | `Feature4/microsoft-oauth-authentication` | Inspected existing BullionIQ sign-in panel and TriSend OAuth implementation. Microsoft provider button and `/auth/microsoft/login` endpoint already exist; TriSend builds the Microsoft identity-platform authorization URL with OpenID/profile/email/User.Read scopes, PKCE S256 challenge and expiring state record, then performs server-side callback/code exchange and returns a short-lived one-time BullionIQ auth code. Strengthened Microsoft-specific tests for exact launch endpoint/query parameters, app/redirect validation, callback success and provider denial; callback session exchange verifies access/refresh tokens and user identity shape. CI pending. | Implementation in progress. Live Microsoft sign-in still requires registered Entra application credentials, exact TriSend callback URL, BullionIQ redirect allow-list, deployed origin/CORS and an actual provider round trip. |
| 12 Dec 2026 | AUTH-03 | `Feature4/microsoft-oauth-authentication` | Confirmed the existing Microsoft sign-in UI and TriSend Microsoft OAuth implementation; strengthened Microsoft-specific launch/callback/exchange tests. PR #23: frontend CI #48949788587 passed, daily market analysis #48949788598 passed, and main CI #48949788562 passed including Node tests/build/script checks and .NET restore/build/API tests. PR #23 squash-merged as `c5018288d87484d39739b4317eea43327bb448e5`. | Code + automated CI verified and merged. External acceptance pending: Entra app credentials, registered TriSend callback, BullionIQ redirect allow-list, deployed origin/CORS and live Microsoft sign-in. Not production-accepted yet. |


| 12 Dec 2026 | AUTH-04 | `Feature5/session-refresh-logout` | Extracted TriSend session validation/refresh rotation and logout into independently testable auth-client functions. The app now validates the current identity, rotates access/refresh tokens after a 401, rejects failed/incomplete refreshes and invalid user identity, and always clears local session state on sign-out while surfacing server logout failures. Added focused tests for valid session, refresh success, invalid/expired refresh, incomplete rotation, final 401, missing identity, logout bearer payload and logout failures. CI pending. | Implementation in progress. Live TriSend refresh/logout acceptance and deployed session behavior remain external checks. |
| 12 Dec 2026 | AUTH-04 | `Feature5/session-refresh-logout` | Extracted session validation/refresh rotation and logout into tested auth-client functions; app now uses these helpers and clears local state on sign-out even if remote logout fails. PR #24: frontend CI #48950002582 passed (Node tests, Vite build, deployment/restore script checks); main CI #48950002560 passed (web + .NET 10 restore/build/API tests); daily analysis #48950002477 passed. PR #24 squash-merged as `e1ab16918951138658552c6003dbf4b9b8898946`. | Code + automated CI verified and merged. External acceptance pending: live TriSend refresh/logout, token rotation under real sessions, and deployed session lifecycle. Not production-accepted yet. |


| 12 Dec 2026 | AUTH-05 | `Feature6/browser-token-handling` | Reviewed the full React auth session lifecycle and browser data persistence. Access/refresh tokens are held in React component state; app code does not write them to localStorage/sessionStorage. OAuth callback query is removed with history.replaceState before exchanging the one-time auth code. Existing `normalizeUserData` persists only profile, targets and purchases, excluding token fields. Added regression tests proving access/refresh tokens are not serialized into account browser storage and the React auth session remains memory-only with callback URL cleanup. CI pending. | Implementation in progress; automated verification pending. Live browser inspection and provider round trip remain external acceptance. |
| 12 Dec 2026 | AUTH-05 | `Feature6/browser-token-handling` | Confirmed access/refresh tokens remain in React component memory, callback auth_code is removed from the URL before exchange, and normalized local/account persistence stores only profile/targets/purchases. Regression tests prove token fields are not persisted and App.jsx has no localStorage/sessionStorage auth writes. PR #25: frontend CI #48950213614 initially exposed a missing test import; fixed it and reran. Latest frontend CI #48950213614 rerun on head `751f76a67beed7148576a9554f9a435840d92602`: 39/39 Node tests passed, Vite build and operational script checks passed. Main CI #48950286901 passed web + .NET 10 restore/build/API tests. Daily analysis #48950287070 passed. PR #25 squash-merged as `932a18391fdc42ff2c102577c3559a66affd0ab4`. | Implementation + automated regression verified and merged. Browser/device live inspection and deployed OAuth acceptance remain external. |


| 12 Dec 2026 | AUTH-06 | `Feature7/server-validated-identity` | Reviewed .NET `BullionIqIdentityResolver` and API routes: API forwards the bearer token to TriSend `/auth/me`, requires exact `appId=bullioniq` and `role=BullionIQ`, and derives Cosmos user/partition IDs only from the validated response. Added tests that spoof `X-User-Id` and query `userId` while asserting the resolver uses only TriSend's identity, accept supported nested/sub response shapes, and reject network failure or missing app binding. CI pending. | Implementation in progress; automated verification pending. Live TriSend and Cosmos-backed end-to-end acceptance remain external. |
| 12 Dec 2026 | AUTH-06 | `Feature7/server-validated-identity` | Hardened .NET identity resolver tests for spoofed client user ID/query values, supported nested/sub identity shapes, upstream network failure and missing app binding. First CI attempt caught C# JSON fixture escaping errors; corrected using compatible verbatim string literals. Latest CI on head `f54d7385468026fbb390f10fd90249aae02cef48`: .NET build passed and all 25 API tests passed; frontend CI and daily market analysis passed. PR #26 squash-merged as `bc1c5b303bac9565d2d47a2ec883a04f8dce8bdd`. | Code + automated tests verified and merged. External acceptance remains pending: real TriSend `/auth/me` validation and Cosmos-backed two-account isolation end-to-end. Not production-accepted yet. |


| 12 Dec 2026 | MKT-01 | `Feature8/gold-benchmark-validation` | Inspected the existing India API history collector and gold analysis pipeline. Added strict provider-history envelope handling, ISO calendar-date validation, optional explicit purity validation (999/24K only), and gold 10g-to-gram conversion/source metadata regression coverage. Added tests for 999 per-10g rates, direct INR/gram rates, invalid dates, zero/negative prices, non-999 purity and malformed payloads. CI pending. | Implementation in progress; automated verification pending. Live provider payload shape and current IBJA benchmark freshness still require provider acceptance. |
| 12 Dec 2026 | MKT-01 | `Feature8/gold-benchmark-validation` | Added provider envelope/date/purity validation and regression tests for gold 999 per-10g conversion, direct INR/gram values, invalid dates/prices/purity and malformed payloads. PR #27: worker tests 11/11 passed, web tests 39/39 passed, frontend Vite build passed, .NET 10 restore/build/API tests passed, daily workflow passed. PR #27 squash-merged as `b7f9c9f1f5e5961ded38789aaa3013af9d128a49`. | Code + automated regression verified and merged. External acceptance pending: real upstream provider payload, current 24K/999 quote, source freshness and live collection. Not production-accepted yet. |


| 12 Dec 2026 | MKT-02 | `Feature9/silver-benchmark-validation` | Reused the validated provider normalization path and added silver-specific tests for 999 per-kg to INR/gram conversion, direct INR/gram rates, silver999 aliases, source unit metadata, explicit non-999 purity and invalid prices. CI pending. | Implementation in progress; automated verification pending. Live provider payload and current silver 999 freshness remain external acceptance. |
| 12 Dec 2026 | MKT-02 | `Feature9/silver-benchmark-validation` | Added silver-specific provider regression tests for 999 per-kg to INR/gram conversion, direct INR/gram and `silver999` alias rates, source unit metadata, non-999 purity and invalid prices. PR #28: worker tests 14/14 passed, web tests 39/39 passed, frontend Vite build passed, .NET 10 restore/build/API tests passed, daily analysis passed. PR #28 squash-merged as `6669ffbe883c5cc0bf1d47d88bfd0140ad32a2a2`. | Code + automated regression verified and merged. External acceptance pending: real upstream silver payload, current 999 quote, source freshness and live collection. Not production-accepted yet. |


| 12 Dec 2026 | MKT-03 | `Feature10/gold-buy-wait-signal` | Inspected the rule-based `analyseMetal` implementation and report composition. Added acceptance tests for a discount-driven gold BUY with explainable reasons, isolation from extreme silver observations, and independently composed gold/silver report outputs. CI pending. | Implementation in progress; automated verification pending. Signal quality remains rule-based, not a guaranteed forecast. |
| 12 Dec 2026 | MKT-03 | `Feature10/gold-buy-wait-signal` | Added deterministic acceptance coverage for discount-driven gold BUY with explainable reasons, silver-series isolation, and separate gold/silver report outputs. PR #29: daily analysis workflow passed (worker/web tests and build), frontend CI passed, and main CI passed including .NET 10 restore/build/API tests. PR #29 squash-merged as `20a0b6d69d9df29d7834cef6b621073067dc1663`. | Automated code verification passed and merged. Rule-based signal is not a guaranteed forecast; current source freshness remains external acceptance. |


| 12 Dec 2026 | MKT-04 | `Feature11/silver-buy-wait-signal` | Added deterministic acceptance tests for discount-driven silver BUY with explainable reasons, isolation from extreme gold observations, and report-level independent gold/silver calculations. CI pending. | Implementation in progress; automated verification pending. Signal quality remains rule-based and current provider freshness is an external acceptance item. |
| 12 Dec 2026 | MKT-04 | `Feature11/silver-buy-wait-signal` | Added deterministic acceptance tests for silver discount BUY with explainable reasons, isolation from extreme gold observations, and independent report composition. PR #30: daily analysis workflow passed, frontend CI passed, and main CI passed including .NET 10 restore/build/API tests. PR #30 squash-merged as `57eb5a9ada5d72d543fdcc40cd6ef3dbd07f6e5d`. | Automated code verification passed and merged. Rule-based signal is not a guaranteed forecast; current source freshness remains external acceptance. |


| 12 Dec 2026 | MKT-05 | `Feature12/insufficient-history-safeguard` | Added boundary tests for both gold and silver: nine or fewer valid observations must return WAIT/INSUFFICIENT_HISTORY with a clear reason; exactly ten valid observations clears the insufficient-history status but does not force BUY. CI pending. | Implementation in progress; automated verification pending. |

| 12 Dec 2026 | MKT-05 | `Feature12/insufficient-history-safeguard` | PR #31 merged as `2a6be71e71d888859de9dac7f2b9cde4e7f873d9`; CI runs 48951767537, 48951767472 and 48951767471 all succeeded on head `318856ee1406162e0fb98b4337e58d15c1e1afc4`. | Automated boundary acceptance passed. |

## Operational blocker

Main daily workflow [48951675014](https://github.com/rajeevp727/BullionIQ/actions/runs/48951675014): collection succeeded, but artifact upload failed because neither expected market data file was found at the workflow path; persistence was skipped. Root cause identified: npm workspace runs collection from apps/worker, but store defaults were relative to cwd. Feature13 resolves defaults relative to the module and adds isolated workspace-cwd regression coverage. CI and main artifact/persistence acceptance pending; backup gate retained.


| 12 Dec 2026 | MKT-06 | `Feature14/stale-data-safeguard` | Added tests proving stale observations suppress otherwise qualifying gold and silver BUY signals, and the freshness boundary is exactly four days eligible versus five days stale. CI pending. | Implementation in progress; automated verification pending. |
| 12 Dec 2026 | MKT-06 | `Feature14/stale-data-safeguard` | Added tests for both metals proving stale observations suppress otherwise qualifying BUY signals and the exact four-day eligible/five-day stale cutoff. First PR #33 had a merge conflict with a concurrent tracker update and was closed without merging; recreated PR #34 from latest main. PR #34: worker/web tests and builds passed, frontend CI passed, daily workflow passed, and main CI passed including .NET 10 restore/build/API tests. PR #34 squash-merged as `193c5883d59fe69f2531ff63f1fb4c544c7d4a96`. | Automated verification passed and merged. |


| 12 Dec 2026 | MKT-07 | `Feature15/missing-invalid-market-data` | Added tests proving missing, zero, negative, NaN and infinite prices are excluded and never produce BUY; valid but insufficient remaining observations stay WAIT/INSUFFICIENT_HISTORY. Added tests that future-dated observations are excluded from an as-of report. CI pending. | Implementation in progress; automated verification pending. |
| 12 Dec 2026 | MKT-07 | `Feature15/missing-invalid-market-data` | Added tests proving missing, zero, negative, NaN and infinite prices are excluded for both metals; invalid-only input returns WAIT/NO_DATA, insufficient valid rows remain WAIT, and future-dated observations are excluded. First CI run exposed a test fixture whose valid rows were stale; corrected dates to keep the partial history fresh. Latest PR #35 CI: worker/web tests and builds passed, frontend CI passed, daily workflow passed, and .NET 10 restore/build/API tests passed. PR #35 squash-merged as `ab40d04308e0420c5c531a3677b176fc1d7f1b08`. | Automated verification passed and merged. |


| 12 Dec 2026 | MKT-08 | `Feature16/historical-price-charts` | Replaced the historical-analysis placeholder with separate responsive gold and silver SVG charts. Added deterministic date-window filtering for 7D/30D/90D/1Y, as-of/future-date filtering, valid positive price filtering, per-day deduplication and stable chart coordinate/path generation. Added tests for range boundaries, sort order, invalid/future/cross-metal rows, deduplication, flat prices and sparse data. CI pending. | Implementation in progress; automated verification pending. Charts remain empty rather than inventing points when fewer than two verified observations exist. |


| 12 Dec 2026 | DATA-05 | `Feature13/market-backup-output-path` | PR #32 fixed workspace-cwd-relative market data output paths. After merge, main daily workflow run #48952878424 completed successfully: analysis tests passed, collection ran, pre-persistence backup artifact `bullioniq-market-data-48952878424` was uploaded (artifact ID `16607711796`), logs confirm exactly two files (`observations.json` and `report.json`) uploaded, and both files were persisted to Git. Main CI also passed. PR #32 merged as `67d8c04a2d2f5752e96918cffe6e4f0420c40217`. | Verified complete: backup artifact and persistence both confirmed by workflow logs and artifact metadata. |
| 12 Dec 2026 | MKT-08 | `Feature16/historical-price-charts` | Replaced historical placeholder with responsive gold/silver SVG charts; added 7D/30D/90D/1Y filtering, as-of/future and invalid-price filtering, per-date deduplication, and chart coordinates/path helpers. Fixed flat-price chart midpoint after CI found an edge case. PR #36: daily analysis tests/build, frontend CI and main CI passed, including web build/tests and .NET 10 restore/build/API tests. PR #36 squash-merged as `22fe8631fe5ce95846497b5c2df91d4188f742b4`. | Implementation + automated tests/build verified and merged. Browser visual acceptance remains pending. |


| 12 Dec 2026 | MKT-09 | `Feature18/source-freshness-labels` | Added per-metal source/sourceUrl/retrievedAt fields to analysis output, reusable UI helpers for freshness labels using the same four-day freshness cutoff as BUY suppression, and visible source/freshness labels on both metal cards. Added tests for fresh today, fresh four-day, stale five-day, missing/malformed/future dates, source fallback and per-metal source metadata retention. CI pending. | Implementation in progress; automated verification pending. Live provider source provenance/freshness remains external acceptance. |

| 12 Dec 2026 | MKT-09 | `Feature18/source-freshness-labels` | PR #38 merged as `a69ee52eba8c3becdc4fdc753596f910da5adabd`; CI runs 48959210625, 48959210690 and 48959210627 passed. | Automated verification passed; live provider acceptance pending. |

| 12 Dec 2026 | DATA-01 | `Feature19/historical-market-data-import` | PR #39 merged as `4c340d7342e90743652c8633f466f466c99f3e26`; CI runs 48959617385, 48959617387, 48959617378 passed. | Automated verification passed; live historical coverage pending. |

| 12 Dec 2026 | DATA-02 | `Feature20/daily-scheduled-collection` | PR #40 merged as `4a54c9a4ba2fa706b91e4650e94fc0f2f93241fa`; CI runs 48960035575, 48960035518, 48960035526 passed. Daily schedule 08:00 IST. | Automated configuration verification passed; actual scheduled execution pending. |

| 12 Dec 2026 | DATA-03 | `Feature21/idempotent-market-data-persistence` | PR #41 merged as `7fd0d8f15c2a965ba9074051fb369269802c3c2a`; CI runs 48960584676, 48960584684, 48960584661 passed. | Automated verification passed. |

| 12 Dec 2026 | DATA-04 | `Feature22/provider-retry-handling` | PR #42 merged as `fe06543fddae523f744e036322aa3fe21b733e02`; CI runs 48960724935, 48960724957, 48960724962 passed. | Automated verification passed; live provider recovery pending. |

| 12 Dec 2026 | DATA-06 | `Feature23/market-data-backup-restoration` | PR #43 merged as `fe5adcdd8df815d1a7e8b94b026eb97fe79689df`; CI runs 48961695500, 48961695502, 48961695491 passed. Staged replacement and rollback added. | Automated verification passed; live artifact restore and crash recovery pending. |

| 12 Dec 2026 | USER-01 | Feature24/user-profile-persistence | PR #44 merged `5cf5115af8ee2bc9b60f2bb668ca0bb13f862937`; CI 48962024812, 48962024816, 48962024829 passed. | Automated verification passed; live Cosmos pending. |

| 12 Dec 2026 | USER-02 | Feature25/monthly-investment-targets | PR #45 merged as `4b2de38b63c7c56c88182c4a6059a40fc2865f43`; CI 48963150137, 48963150150, 48963150142 passed. | Automated verification passed; concurrent synchronization and live integration pending. |

| 12 Dec 2026 | USER-03 | Feature26/gold-purchase-tracking | PR #46 head `460404b9af5b4590acf2f81290f743944003e32d`: CI 48964360494, 48964360489, 48964360471 passed. Purchase editing, precision and boundary validation, mocked persistence and pending deletion tests. | Automated tests passed; overlapping writes and cross-device synchronization remain under review. Not merged. |

## 8. Current next feature

USER-04 — Silver purchase tracking certification in progress. Live connector acceptance deferred by owner.

PR #46 merged; corrective PR #47 merged as `7449f04fba297b4344c8724f4f0a82d267333131` after CI runs 48976240729, 48976240653, 48976240650 passed. Owner waived browser testing; not recorded as passed. USER-04 silver-specific automated lifecycle and boundary coverage added; CI pending.

PR #48 merged as `40a06f2a15e3ec90a713b145506e3d7f9d44912c`; CI 48977206329, 48977206283, 48977206287 passed. USER-05 Feature28 migration preserves existing records, deduplicates IDs, reserves ownership before writes and adds failure recovery tests. CI pending.

USER-05 PR #49 merged `fd730372ae37353e9cf7619d68a34943cee470d8`; PR CI 48979366602, 48979366614, 48979366637 and main CI 48979575045, 48979575088 passed. USER-06 Feature29 adds stale authentication guards, clears previous account data on transition and rejects inactive queued operations. Storage isolation and source wiring tests added; CI pending. Browser and live connector acceptance deferred.

USER-06 PR #50 merged b6f472ba2da818eee4c611f287f7eb55092e569b; PR CI 48979850537, 48979850575, 48979850547 and main CI 48979974197, 48979974171 passed. USER-07 Feature30 validates settings inputs, preserves sync warnings and rejects stale saves. Positive, negative and boundary tests added; CI pending.

13 Dec 2026: USER-07 PR #51 merged c5a64f780e8b18162b3cb31b656f90f8a07ee9bd; PR CI 48980472598, 48980472629, 48980472554 passed. SEC-01 Feature31/authenticated-data-api hardens duplicate and malformed bearer headers, rejects non-string identity claims and malformed nested user envelopes, adds no-store to authenticated data responses and regression tests. CI pending. Actual HTTP endpoint and live connector acceptance remain pending.

## 9. Reconciled merge evidence — 13 Dec 2026

The following PRs were independently confirmed merged with all listed PR workflows successful. This is automated evidence, not final functional or production certification.

| Feature | PR | Merge SHA | Successful workflow IDs | Limitations |
|---|---|---|---|---|
| 31 | #52 | 4e3a36c1a2f8e852ab176b25a1d735a37e6e8dde | 49070145704, 49070145712, 49070145713 | Authenticated API hardening; HTTP integration acceptance pending. |
| 32 | #53 | 64de8e34f54583e925f66330b7c57084afb029cd | 49071371621, 49071371628, 49071371590 | Cosmos partition contract; live Cosmos deferred. |
| 33 | #54 | 1906831407fcb7a81b2378ef8e3ed5ea8690e6c3 | 49071827948, 49071827970, 49071827959 | JSON persistence; durable single-process hosting acceptance pending. |
| 34 | #55 | 71e73ca0e6a66989527333c4ddee88a928092377 | 49072285295, 49072285294, 49072285302 | API security and readiness; live acceptance pending. |
| 35 | #56 | 0f54a05791addeae26689424492a79c44c22137b | 49073018800, 49073018789, 49073018795 | Same-volume backup/restore; independent disaster recovery pending. |
| 36 | #57 | bcfe3a397d0afed437b98dd6d414a613c0b88dc7 | 49073428461, 49073428491, 49073428469 | Alert core and simulated delivery; authenticated preferences integration pending. |
| 37 | #58 | 37fbfa15b29367dee71287e3823e1401896dcc4e | 49073982963, 49073983186, 49073983228 | TriSend security and monitoring; live acceptance pending. |
| 38 | #59 | c4544bfb8306409973531366994849069e64a1bd | 49077206341, 49077206324, 49077206390 | Design system and accessibility; browser testing waived, not passed. |
| 39 | #60 | dbc46c69110cf58462d75c9840691fda2c4417e7 | 49080524279, 49080524341, 49080524313 | Portfolio workflow; browser acceptance deferred. |
| 40 | #61 | 3110b75f6eddaad7469dd9343c77863b999dc2a1 | 49095663937, 49095663985, 49095664003, 49095663943 | Android APK artifact 16668965351; website configuration and device acceptance pending. |

### Feature 41 — authenticated alert preferences and history
JSON mode: real TriSend identity required; preferences default disabled, thresholds validated, revision conflicts protected by separate atomic account store. Worker reads private account preference files using validated identity/filename hashes. History is read-only, account scoped, limited to 200 latest events; actual sends remain disabled. Configure BULLION_ALERT_PREFERENCES_DIR and BULLION_ALERT_HISTORY_DIR to the alert-preferences and alert-history subdirectories of Storage:JsonDirectory on the same durable volume, mutually exclusive with BULLION_ALERT_ACCOUNTS_FILE. No secrets or account records committed. CI pending. UI integration and mocked HTTP endpoint tests remain outstanding. Cosmos mode returns 501 for these new endpoints; no Cosmos migration or deployment acceptance implied.

Functional MVP completion and live production acceptance remain separate; neither is certified at 100%. Browser tests deferred by owner. Budget target ₹0/month unverified.

13 Dec 2026: Feature41 PR #62 squash-merged as d979b65794400e83e034f839390fabd043caf1af; PR workflows 49131590657, 49131590659 and 49131590664 passed. Alert UI and mocked HTTP tests now included; JSON-backed preferences, account isolation, revision conflicts and private history have automated coverage. Actual email delivery and durable scheduler deployment remain deferred; browser testing waived, not passed.

### Feature 42 — Profile synchronization correctness
Track per-account pending profile edits, including intentional clearing of name/DOB, to prevent stale cached profiles overwriting remote updates. Legacy migration marks nonempty profiles pending for the owning account. Existing accounts without a pending marker treat the remote profile as authoritative; pre-upgrade unsynchronized edits cannot reliably be distinguished from stale cache. Added regression coverage for clearing, stale cache, account separation, migration and revision retry. CI pending; cross-device/browser and live provider acceptance remain unverified.

### Feature 43 — Frontend performance
Lazy-load purchase and alert workspaces, memoize portfolio totals and count observations in one pass. Add isolated error boundary, cancellable accessible loading dialog and focus reattachment on lazy dialog replacement. Three source regression checks added; these are not browser execution tests. CI/build and bundle measurements pending. Browser acceptance deferred by owner; live integrations and cost acceptance remain separate.

### Feature 44 — Ledger capacity integrity
Reject oversized local/account saves, cloud reads and writes, and merged ledgers rather than silently truncating. Four regression groups cover 4999/5000/5001 records, unchanged storage on rejection, deduplication/deletion at capacity and no PUT on reconciliation overflow. CI pending. Existing malformed or oversized cached data recovery is not certified; browser and live acceptance deferred.

### Feature 45 — Non-destructive cache recovery
Reject unreadable, malformed and oversized caches without overwriting original bytes; block unsafe synchronization, show startup errors, and persist reconciled ledger before acknowledging pending changes. Added automated missing-cache, malformed-cache, legacy migration and 5000/5001 account isolation tests. CI pending. Recovery is fail-closed; manual repair/export workflow is not yet implemented. Browser testing deferred, not passed; live acceptance and cost separate.

15 Dec 2026: Feature45 PR #66 squash-merged as 1c6457e9e8c21cee9addbddc86bdea3ed859ddbc; workflows 49415351546, 49415351568, 49415351565 passed.

### Feature 46 — Private cache recovery export
Settings provides an explicit local JSON download of exact cached bytes and pending markers for the active validated account, or unclaimed legacy data before migration. Migrated/reserved legacy bytes are restricted to their owner; conflicting markers fail closed. No writes, automatic reset, network request or token export. Five automated test groups cover malformed bytes, missing/denied storage, account isolation, conflicting ownership and legacy migration. CI pending; browser download behavior deferred by owner.

Recovery procedure: sign in to the affected account, open Settings, and choose Export private recovery file. For unclaimed legacy data, export before sign-in. Keep the JSON private (it may contain purchases and personal details). Retain the original file unmodified and use a separate copy for manual inspection. Do not clear browser storage or overwrite the ledger merely because an export was created. An in-app validated repair/import and automatic resynchronization workflow is not implemented by this feature; unresolved records remain fail-closed. No production acceptance or cost claims.

15 Dec 2026: Feature46 PR #67 squash-merged as 5822a9dbbd9ed2ce54d7c5d1d273e42b5f5d2674 after successful workflows 49462488033, 49462488185, 49462488016.

### Feature 47 — Validated account cache repair
Repair is limited to a signed-in account with a damaged account ledger and completed legacy migration. Settings opens an editable copy, requires explicit backup/review confirmation, validates complete profile/targets/purchase envelopes, capacity, unique IDs, valid dates and numeric bounds, checks active identity and stale snapshot including pending markers, preserves original bytes in a private account backup, and replaces only the affected local ledger. Pending metadata is preserved, pending non-deleted IDs must remain present, and repair itself makes no HTTP requests. Original bytes are included in scoped exports. The purchase tracker now delegates writes to the guarded parent rather than writing anonymous purchase storage before validation. Added repair, storage failure, isolation and capacity tests. CI pending.

Known limits: no automatic restoration of malformed legacy caches or malformed sync markers; second repair requires resolving retained backup, and browser localStorage has no cross-tab transaction isolation. This is a local manual repair, not arbitrary cross-account file import, and does not verify cloud or live production recovery. Browser tests deferred, not passed. User must retain private exports and avoid simultaneous edits from another tab during repair.

Feature47 review: initial head 109d8ac2a4bb2e7ebe50b3f2534bf939da26c220 passed 49462996583, 49462996608, 49462996565. Found duplicate submission risk when local commit succeeds but cloud sync fails; corrected by returning local success for purchase operations while showing sync warning and locking concurrent submit/delete. Two source regression checks added (not browser execution); fresh CI required before merge. Remaining audit priority: prevent migrated legacy records being displayed or overwritten while signed out, and verify core API HTTP acceptance.

15 Dec 2026: Feature47 PR #68 merged as 8e53b683fd1f7d62a8e32764dcd5861a00301852; corrective CI 49463340507, 49463340536, 49463340660 passed.

### Feature 48 — Signed-out data privacy
Hide migrated/reserved legacy ledger on anonymous startup, deny anonymous mutations of claimed legacy storage, and check migration ownership before parsing legacy data. Conflicting ownership markers fail closed. Four test groups cover unclaimed use, reservation, isolation and conflicts. Signed-out visitors after migration must sign in to edit; no new anonymous ledger is created. Original bytes remain intact. CI pending. Browser tests deferred; localStorage is not encrypted and this is application-level account isolation, not protection against device-level access.

15 Dec 2026: Feature48 PR #69 squash-merged as e3d40c8e973997ac1a7649091897e6cbd63104e3; workflows 49463532732, 49463532749, 49463532711 passed.

### Feature 49 — Authenticated API integration
Four HTTP integration test groups use WebApplicationFactory with a test-only TriSend handler and actual temporary JSON storage. Cover anonymous/invalid token rejection, malformed request bodies, spoofed account IDs, independent accounts, gold/silver purchase create/update/delete, stale revisions, invalid targets/weights/duplicate IDs, and backup preview/restore/rollback isolation. Apply no-store to private routes before binding and consistent malformed-body 400 handling in all environments. CI pending; no live TriSend, Cosmos, browser or deployed endpoint acceptance claimed.

15 Dec 2026: Feature49 PR #70 merged as a35d0f7a800e4e0fdb5be7835fd77d2ce8887359; CI 49464078331, 49464078297, 49464078324 passed including HTTP integration tests.

### Feature 50 — Backup and restoration UI
Authenticated Backups workspace loads current and previous server ledger, displays profile, targets, purchase counts and saved dates, and requires explicit restoration confirmation. Restore sends only current and backup revisions, rejects local divergence/pending changes, serializes with account operations, retains previous server ledger for rollback, and reports uncertain responses without automatic retry. Clean sign-in uses GET rather than rotating the previous-version backup. Five test groups cover preview/restore requests, missing backup, conflict, expired session, unsupported provider, origin/identity validation, local change guard and read-only sign-in. CI pending. Browser testing deferred, no live server or offsite disaster recovery certification; JSON provider only, same-volume previous version. Cross-tab concurrency remains a documented limitation.

15 Dec 2026: Feature50 PR #71 squash-merged as 9bb7e53263a3573e485db8fb61b27bcd7fa6b79d; workflows 49464685059, 49464685088, 49464685061 passed.

### Feature 51 — Alert lifecycle verification
Pending events are rechecked against current opt-in preferences and thresholds. Disabled or no-longer-eligible notifications become cancelled; price events older than four days and monthly reminders outside their calendar month expire. Terminal states cannot transition to simulated, and deduplication survives worker restart. Six new test groups exercise configured preference files, two-account isolation, opt-out, expiry boundaries, invalid account configuration, storage failure and retry, and terminal transition safety. Real email delivery remains disabled. CI pending; single-worker operation required; concurrent preference changes during a run and live scheduled execution are not certified. Browser testing deferred.

15 Dec 2026: Feature51 PR #72 squash-merged as 6d42556b932cb489ffa82bef97af01ec44b553aa; CI workflows 49465206264, 49465206189, 49465206123 passed.

### Feature 52 — Configuration and deployment safety
Validate private JSON root before API storage initialization: reject relative paths, application/repository/web-root overlap, normalized traversal and existing directory symlinks/reparse points. Validate optional Cosmos origin. Three test groups cover directory boundaries, worktree markers, prefix handling and symbolic links. Reconcile README and frontend environment template, document JSON-first deployment, readiness, real TriSend, private worker configuration, 08:00 IST and cost acceptance. CI pending; OS permissions, runtime mount changes, actual durable hosting and billing require operator verification. Browser testing remains deferred.

15 Dec 2026: Feature52 PR #73 squash-merged as 902ef1cbf33743c0c6d93c0fea179e6637fbaad2; workflows 49465718404, 49465718431, 49465718405 passed.

### Feature 53 — Security and quality audit
Corrected malformed legacy ownership markers (empty/whitespace must not authorize migration or export), enforced exact safe data API origins, and disabled fetch redirect following and caching for private data and authentication requests. Added three targeted regression groups. Full CI pending. Review remaining dependency audit and certification evidence separately; no live penetration test, browser acceptance or production certification claimed.

Feature53 audit extension: add read-only PR dependency audit workflow for npm and NuGet (including transitive dependencies); high/critical findings block acceptance, audit-source failures must not be treated as clean. Fresh CI required. Lower-severity findings must be reviewed separately. No actual vulnerability audit result claimed before workflow completion.

Feature53 first dependency audit 49466040005: NuGet job passed; npm ci failed before scanning because no committed lockfile exists. Corrected audit installation to npm install --ignore-scripts --no-audit, followed by the same high/critical audit gate. Added explicit API vulnerability listing. Fresh checks required. Dependency resolution remains non-reproducible until a lockfile is committed; audit applies only to the resolved tree in each run.

15 Dec 2026: Feature53 PR #74 merged as 185b4d40004629e745a07fdbf17ac69f8d3aac9a. Final CI 49466182900, 49466182836, 49466182826, 49466182818 passed; 300 automated tests passed, npm and NuGet reported no vulnerabilities for scanned dependencies.

### Feature54 — Functional MVP acceptance
See [MVP acceptance](MVP-ACCEPTANCE.md) for current scope, baseline evidence, demo and connector checklist. Historical inventory statuses above are retained as baseline, not current results. Final CI and merge pending; browser waived, live production acceptance not certified.


### Feature 67 — Production security/configuration review (15 Dec 2026)
F66 PR #90 merged 7e9f1b4fcef789b4b0ae4eb80874f90e42a2d2b3; PR CI 49477784493, 49477784527, 49477784633, 49477784586 passed. Browser execution deferred; older tabs not coordinated.
F67 extends API no-store to all API and health paths, adds explicit frame denial and disables Kestrel server header. Six HTTP test cases cover success/error headers and exact-origin CORS preflight, including deceptive suffix and null origin. CI pending. Kestrel/proxy wire headers, frontend hosting CSP, TLS, rate limits and deployed configuration require live acceptance; no SAST/DAST claimed. F79 SAST, F80 DAST, F81 final certification remain mandatory.

15 Dec 2026: F67 PR #91 merged a29968578337d026d914d205db14d8783c69ae28; post-merge CI 49493633456 and 49493633390 passed.

### Feature 68 — Deployment smoke verification
Run `npm run verify:deployment -- https://app.example.test https://api.example.test` with actual authorized origins. Read-only HTTPS checks reject redirects, missing CSP, insecure API headers, unhealthy readiness and incorrect CORS. Five mocked test groups added to npm test; CI pending. Header presence is not CSP policy validation; proxy Server headers may cause failure. No live deployment, authenticated round trip, TLS policy audit or production acceptance claimed. Browser deferred. No resources provisioned.

16 Dec 2026: F54 PR #75 confirmed merged as 965f9e8e839e2db648043e333d06b8575a7061fc; PR CI 49467052639, 49467052658, 49467052693, 49467052690 passed. Original functional roadmap 54/54 merged; live acceptance separate. F68 PR #92 merged a2e77386008c3e73fcc16b2ef3d1ed317b91be46; PR CI 49669778678, 49669778697, 49669778730, 49669778720 passed; push CI 49731523676 and 49731523714 passed. Live deployment remains unverified.

### Feature 69 — Market provider integrity
Reject malformed row types, nonnumeric price types, explicit mismatched metal/currency and prices rounding to zero; require HTTPS without URL credentials and reject redirects. Three deterministic regression groups added. CI pending; actual provider availability, provenance and freshness acceptance remain pending. Browser deferred. No paid resources.

16 Dec 2026: F69 PR #93 squash-merged as bf829db94f4be829e09c5641fecc2778e7776c5c; PR CI 49740376459, 49740376461, 49740376734, 49740376492 passed; post-merge CI 49871243238 and 49871243188 passed. Actual provider provenance, freshness and deployment acceptance remain separate; the collection job was skipped in PR CI. Browser deferred.

### Feature 70 — TriSend email OTP client contract and acceptance
Retain real TriSend request/verify/exchange and server-validated identity. Reject malformed email/app/OTP inputs, malformed successful response bodies, non-string/blank/unsafe auth codes and session credentials, and invalid error envelopes; 15-second timeout on request, verify and exchange POSTs, no automatic retry. Lock concurrent panel submissions and preserve the requested email; prevent a closed panel from publishing a late account and retain verification errors in the panel. Six test groups added (five synthetic HTTP-response/transport groups and one UI source check, not browser execution). Local regression on reconstructed repository source snapshot: 63 worker + 157 web + 6 deployment-verification tests passed (226 total, zero failures); full GitHub CI/build pending. Local clone was unavailable due to certificate validation; no local .NET SDK, so .NET/build acceptance depends on CI. Live OTP receipt, provider expiry/reuse/rate limits and deployed CORS/identity round trip remain external acceptance gates. Never send a real OTP without authorization and a dedicated test account. No demo authentication, secrets or paid resources.

16 Dec 2026: F70 PR #94 squash-merged as 29139971e9a46aa853fc5881d27af6d8c5b0da7f; PR CI 49872147272, 49872147388, 49872147321, 49872147266 passed; main CI 49872360379 and 49872360654 passed. Live OTP delivery and provider semantics not verified. No email sent.

### Feature 71 — Google/Microsoft OAuth callback and validated account integrity
TriSend source reviewed read-only at d3cc81ae68781c50b69cbd3e9bce38c0bf4cf112: provider state and PKCE are server-side, one-time ticket returns via auth_code, and GET /auth/me returns id, appId and role. Reject duplicate/contradictory/blank callback parameters before exchange, reuse the same promise across React effect replay (no duplicate one-time exchange), discard stale callbacks and clear the stored attempt after use. Require exact bullioniq/BullionIQ claims from /auth/me and reject exchange/refresh identity mismatches; use the validated user for local ledger keys. Bound session validation/refresh requests. Nine deterministic test groups (including one source-only UI assertion); update older synthetic fixtures to match real TriSend app/role contract. Require a one-use, 10-minute same-tab initiation marker with only the public callback URI and timestamp in sessionStorage; fail closed if missing, expired, mismatched or storage is unavailable. No tokens or codes persisted. Local corrective Node regression passed 63 worker + 166 web + 6 deployment checks = 235 tests; fresh PR CI/build pending. No live provider credentials, consent, browser execution or real callbacks tested. Browser deferred.
Production caveat: TriSend Me controller in reviewed source validates JWT and claims but does not query session revocation; do not assume immediate rejection of an issued access token after server logout. Verify deployed behavior and remediate as necessary before F81. The same-tab intent marker mitigates unsolicited callbacks but is not cryptographic client-initiation binding, particularly if a callback is injected during an active intent or a tab is cloned; review end-to-end login CSRF protection with TriSend in scoped staging before certification. No TriSend changes, live sends or paid resources.

16 Dec 2026: F71 PR #95 squash-merged as d2a1e19a5ed45bfaa6d648cf918d4fcc53f340f0; PR CI 49873384792, 49873384832, 49873384617, 49873384655 passed; post-merge CI 49873623414 and 49873624026 passed. Live OAuth acceptance remains unverified.

### Feature 72 — JSON durable storage safeguards
Process-wide bounded account locks protect concurrent create/update across adapter instances in one API process. On Unix create private roots and temporary/write-replaced account and backup files with owner-only modes, fail closed on group/other-accessible storage directories, reject account/backup symlinks (including dangling links). Seven deterministic test cases cover same-revision concurrency and concurrent new-account creation, Unix private modes, startup/runtime permission failures, linked ledger/backup, dangling links, and mocked HTTP 503 behavior with two-account preservation. Full GitHub CI/build pending; local .NET SDK unavailable. Browser deferred. Retain Cosmos and real TriSend. Existing data is preserved; existing private directories need restricted permissions before deployment. Operator-controlled parent directories, Windows ACLs, hard links/filesystem races, actual durable-volume persistence, independent backup, and power-loss recovery remain separate production acceptance gates. No provisioning or real sends.

16 Dec 2026: F72 PR #96 squash-merged as bfb36a2d55b112f6d87d0509c3b79ee9854192f1; PR CI 49874377054, 49874376905, 49874376839, 49874377056 passed, including .NET Release build/test and web regression/build; post-merge CI 49874748324 and 49874748598 passed. Actual durable host restart and off-volume recovery are unverified.

### Feature 73 — TriSend alert email delivery (code merged, live delivery disabled)
Reviewed TriSend MessagesController, MvpApiKeyMiddleware and ResendEmailSender source (main observed at d3cc81ae68781c50b69cbd3e9bce38c0bf4cf112): POST /v1/messages uses server-only bearer tenant API key and an idempotencyKey, returns message ID, channel, sent status and provider message ID; provider acceptance is not inbox delivery. Initial isolated transport implementation rejects unsafe configuration/recipients and malformed responses, uses stable per-account event key, no redirects, bounded timeout, sanitized errors, and never automatically retries ambiguous provider outcomes. Five mocked transport tests passed; source-snapshot Node regression 68 worker + 166 web + 6 deployment tests = 240 passed. No network calls to TriSend and no real sends. Adapter is not wired to the worker yet. Next: server-validated email binding and explicit opt-in/configuration, durable pre-send claim and uncertain-outcome reconciliation, UI-safe delivery status, worker integration and full regression CI/build. Existing preferences have no verified delivery address; never derive it from browser input or send on behalf of old records without a verified recipient. Keep simulation/no-send defaults, require authorized dedicated accounts and configured consent for live acceptance. No production enablement or provisioning. Browser deferred.

22 Dec 2026: F73 worker integration, explicit email consent, API-owned verified-recipient binding and UI delivery statuses implemented on the existing feature branch. Private durable claims precede external requests; uncertain outcomes are terminal and never automatically retried; consent and event eligibility are reread before each claim. Six mocked worker integration tests cover success, consent/legacy/unverified recipients, ambiguity, restart claims, changed consent/configuration, and private permissions. Focused worker source-snapshot suite: 22 passed; two additional frontend consent tests passed. Added .NET unit coverage for explicit verification and consent normalization; full CI/build required. Reviewed TriSend AuthController at d3cc81ae68781c50b69cbd3e9bce38c0bf4cf112: /auth/me returns email but does not supply an explicit emailVerified Boolean. Therefore live opt-in fails closed pending a verified-identity contract, appropriate service configuration, and scoped staging inbox/durability/cost acceptance. Single private worker only; changes to recipient ownership and in-flight opt-outs require operational reconciliation. Browser deferred; no real email sent or provisioning performed.

F73 corrective CI: initial regression CI 50997972861 reached a successful API Release build but the existing identity tests failed to compile due to a changed tuple signature. Restored the original two-field resolver contract and introduced a delivery-specific resolver, with three explicit upstream verification tests. Fresh CI required.


22 Dec 2026: F73 PR #97 squash-merged as ea0f5056b35ea1435f888e022ebfc6c59f6c1691. Corrected PR CI 50998235511, 50998235498, 50998235513, 50998235519 passed. Full app regression 135 .NET + 78 worker + 168 web + 6 deployment tests = 387 passed, zero failures; API Release and web build passed. Post-merge push CI 50998417134 and 50998417033 passed. Live TriSend verified-email contract, staging inbox and durable worker acceptance remain pending.

### Feature 74 — 08:00 IST collection, conditional recovery and timing evidence
Historical scheduled run 50768684054 (collect job 156665683622) succeeded on 21 Dec 2026 but the actual collection started at 09:20:25 UTC / 14:50:25 IST, about 410 minutes after the configured 08:00 slot. The cron remains 02:30 UTC; one conditional recovery invocation at 03:00 UTC (08:30 IST) checks the last committed public report before installing dependencies or making provider calls. Both scheduled invocations skip if a complete, non-stale two-metal report was collected after the primary slot for the current India day, even when recovery executes first. Ordinary PR/push validation is read-only and no longer initiates collection. Manual dispatch is main-only and intentionally forces collection; the collection job is serialized, has a ten-minute timeout, preserves backup-before-push, and cannot invoke private alert processing. Public reports and job summaries record actual timing; strict calendar/trigger validation and delayed/missing-data recovery are covered by eight schedule tests and a mocked worker execution test. Local focused snapshot: 48 worker tests passed; fresh full CI/build required. The actual amended scheduled run, 08:30 recovery, live provider freshness, suspended/delayed scheduler cases, free-plan minute usage, private durable scheduling and deadline acceptance remain unverified. GitHub scheduling is best effort, not an exact 08:00 SLA; no real sends or paid provisioning.


22 Dec 2026: F74 PR #98 squash-merged as bf468e0a179bf9b05431fadf2bedc1375a24f4fa. Fresh PR CI 51006281006, 51006281032, 51006280990, 51006281067 passed; app regression 135 .NET + 83 worker + 168 web + 6 deployment tests = 392 passed; API Release and web builds passed. Post-merge push CI 51006448749 and 51006448797 passed, and collection correctly skipped on PR/push. Amended live schedule and cost acceptance pending.

### Feature 75 — Private JSON production backup and disaster-recovery safeguards
Added operator-only offline AES-256-GCM encrypted snapshots of the standard private root (current/previous ledger, current/previous preference records, history and claims). Owner-only directories/files, no symbolic/hardlinks, strict allowed paths, bounded size/file count, per-file SHA-256 validation, filename/account/binding and nested previous-version checks, before/after inventory, exclusive archive publication and no existing destination replacement. Dry run authenticates entire archive without writing; explicit offline apply reserves a new root and syncs recovered files, with review marker created first. Empty/partial delivery claims are preserved conservatively. Restored roots block live email until documented operator reconciliation of post-snapshot claims and consent (marker checked before configuration/each claim). Operator runbook covers separate keys/archives, stop writers, independent retention, verification, staging recovery point/time, rollback, and no private data in Actions. Nine synthetic private-backup test groups and eight worker delivery tests (including two new recovery marker cases) passed locally; fresh full CI/build required. No actual production data, network requests, paid provisioning or email sends. Real durable/off-volume restore, retention/key custody, power-loss recovery, private scheduling, current claims/consent reconciliation and cost acceptance remain pending; Cosmos, TriSend and public market backup separate. Browser deferred.


22 Dec 2026: F75 PR #99 squash-merged as 44e20c17135b899871b1c5bb6ff550bfe92615be. PR CI 51009084733, 51009084721, 51009084778, 51009084720 passed. App regression 135 .NET + 85 worker + 168 web + 15 ops tests = 403 passed, zero failures. API Release and web builds passed. Post-merge push CI 51009266911 and 51009266631 passed. Real production backup, key/retention custody and independent restore drill remain unverified.

### Feature 76 — Android APK pipeline and device smoke
Retain F40 browser-backed Custom Tabs app, no native credential storage, no new backend or hosting. User confirmed no production website URL and authorized configuration-pending APK. Upgrade debug wrapper to 0.2.0, align strict compile-time/runtime HTTPS URL validation, preserve exact URL through browser fallback, require explicit launch to avoid unwanted new tabs during recreation/OAuth return, ignore caller intent URLs, add scrollable accessible launcher and Android system-bar/cutout insets. Unit tests cover unsafe/canonical URL and fallback behavior; Android 35 instrumentation exercises install/launch, disabled/enabled configuration UI, recreation and hostile intent data without opening external websites. PR workflow verifies APK signature, package, version, SDK values and SHA-256, publishes 14-day artifact, runs a synthetic emulator smoke with standard hosted-runner KVM; main-push builds skip duplicate emulator execution, manual smoke opt-in. Local source XML/YAML and shell syntax parsed; local Android SDK/Gradle/JDK compiler unavailable. Fresh Android and app CI required. Physical-device browser/OAuth, actual configured APK, real connector tests, production signing and Play distribution remain separate acceptance gates. No paid emulator service, real emails or provisioning.

F76 corrective CI: initial PR Android run 51010869562 built and verified the configuration-pending APK, but emulator startup failed because the generated AVD descriptor was not discoverable; no instrumentation test ran. Use a common explicit isolated AVD home, verify the actual AVD configuration and discovery before starting, fail fast if the emulator exits, and publish the verified APK before emulator tests. Fresh CI still required; do not certify F76 device smoke until instrumentation passes. Initial app CI 51010869590 passed all 403 tests and API/web builds.

22 Dec 2026 (reconciled 25 Dec): F76 PR #100 squash-merged as 13261f3aba9816c60c18144894b953a9a1e35398. Corrected PR head 5388048f5ef9c4ecbc0fbeeb2e10736ba851daa6: CI 51012366214, Android 51012366157, daily validation 51012366231, frontend 51012366200, dependency audit 51012366207 all succeeded; Android job steps confirm APK verification, synthetic emulator launcher smoke and instrumentation report publication. Post-merge CI 51013207202, Android 51013207085 and daily validation 51013207080 succeeded. Production URL, actual handset/browser/OAuth and production signing remain pending.

### Feature 77 — Safe monitoring and error handling
Introduce server-generated per-request correlation IDs (including CORS-readable response header), JSON console completion events with fixed route templates/methods/status/outcome/elapsed time and sanitized 500 response, no request replay, abort on partial response, distinguish client cancellation. Suppress raw framework request/HTTP-client logging categories by default. Existing expected 4xx/503 behavior and security headers retained. JSON readiness now also probes alert-preference storage and emits a safe dependency-health event. Worker emits structured run ID, collection start/delay/completion/degraded/failure stage and aggregate alert uncertainty, and exits nonzero on failure without serializing thrown errors, URLs, private paths or credentials. Existing schedule, no-send defaults, real TriSend contract and JSON persistence unchanged. Automated synthetic checks cover success, malformed/unknown methods, missing/invalid correlation, exception sanitization, cancellation, CORS, readiness and worker process failure. Local source-snapshot Node regression: 87 worker + 168 web + 15 ops = 270 passed, zero failures. Full .NET Release build/test and frontend build require fresh GitHub CI. Browser deferred. Live monitoring retention, access, health cadence, scheduler timestamps, proxy/runtime logging and alerting acceptance remain external; no paid resources or real emails initiated. See [monitoring runbook](MONITORING.md).

F77 initial PR #101 CI 51730453919 built the API Release with zero errors and passed web regression/build, but API tests did not compile (CS1503: a lambda parameter named underscore shadowed the GUID discard). Corrected to an explicit parsed GUID variable, including a non-empty check. Fresh full CI required. Frontend 51730453956, dependency audit 51730453939 and daily validation 51730453955 passed on the initial head. No merge until all applicable checks pass.


### F77 closure

- F77 PR #101 squash-merged at `a64ca76752cd8fd1af9a0b26b7a7d80a726b841c`. Corrected PR full CI run 51730616958 passed API 143 + worker 87 + web 168 + ops 15 = 413 tests, zero failures; frontend 51730616866, daily workflow validation 51730616863, dependency audit 51730617009 all passed. Live monitoring acceptance remains pending.
### Feature 78 — Zero-cost verification

- F78 adds a private operator-only cost evidence template and fail-closed consistency gate; no live billing evidence or production cost certification is claimed. See [zero-cost verification](ZERO-COST-VERIFICATION.md). Integrations, actual charges and plan controls must be reviewed privately. No services provisioned, no real sends, no schedule changes.

- Local full Node regression: 87 worker + 168 web + 29 ops (14 new) = 284 passed, zero failures. Full GitHub application regression, production web build and other applicable PR checks required before merge.


### F78 closure — 25 Dec 2026
PR #102 independently verified merged at `021742a1d40738c2774872dede1e3083aa857021`; PR CI 51731226572, 51731226275, 51731226317, 51731226272 passed. Post-merge main CI 51731373616 independently confirmed 143 API + 87 worker + 168 web + 29 operations = 427 tests, zero failures; API Release build zero warnings/errors and production web build passed. Main daily workflow validation 51731373570 passed. Actual cost evidence remains external.

### Feature 79 — Static application security testing
Add fail-closed, targeted local static source gate with pinned existing Babel parser, compiler-enforced selected .NET security rules, lightweight Android Java/manifest, credential and CI security policy scans. Synthetic positive/negative regression fixtures, source inventory and sanitized findings; no paid provider or source upload. Existing dependency audit, Android lint and full app CI remain required as applicable. This is a limited static security gate, not a complete taint/pentest certification; browser and live DAST/acceptance separate. See [static security runbook](STATIC-SECURITY.md). Fresh GitHub CI and clean source scan required before merge.

Local source snapshot: syntax validation of both new modules passed; existing Node regression 87 worker + 168 web + 29 ops = 284 passed. No local installed Babel dependency or .NET SDK; new fixtures, actual source scan, compiler analyzers and builds require fresh GitHub CI.


### F79 closure — 25 Dec 2026
PR #103 merged `4b0d82e8f31994dc715d4aabbbed99bc12963322`; PR CI 51753038451 passed 143 API + 87 worker + 168 web + 44 operations = 442 tests, zero failures, .NET Release build zero warnings/errors and production web build success. Targeted static report zero findings (40 JS/JSX, 11 .NET-source inventory, 3 Android Java, 1 manifest, 5 workflows, 154 credential text files); frontend 51753038561, daily validation 51753038626, dependency audit 51753038517 passed. Post-merge application CI 51753244838 and daily validation 51753244830 passed. Limited static gate, no comprehensive or live certification.

### Feature 80 — Dynamic application security verification
Extend existing in-memory API regression with a real loopback-only Kestrel HTTPS fixture using isolated synthetic JSON and an identity HTTP stub. Strict ephemeral TLS certificate, no external target or credential arguments, no redirects to external systems, bounded requests and child lifecycle. Mandatory 12 groups cover transport, wire headers, CORS, auth rejects, identity failures/redirect, two-account isolation, validation/revisions, request-size enforcement, backup, alert consent/history, readiness and sanitized logs. Helper tests and mandatory CI integration; no external services/provisioning/real sends. Browser/deployed DAST and live acceptance remain separate. See [dynamic security runbook](DYNAMIC-SECURITY.md). Fresh PR checks required before merge.

Local syntax checks and 6 harness helper tests passed. Local existing worker 87 + web 168 + ops 35 (6 new) = 290 tests passed; full Kestrel probe, 15 existing Babel AST fixtures, .NET build and regression require fresh GitHub CI (local .NET SDK and Babel dependency unavailable).

F80 initial PR #104 CI 51754846893 passed 143 API tests, web build/regression and static scan; dynamic groups 1–3 passed, group 4 returned 400 before duplicate Authorization reached the API. Reproduced locally: Node raw-header array omitted mandatory Host. Corrected raw loopback request to include fixed fixture Host and added wire-level regression verifying both Authorization fields are preserved. Fresh full CI required; remaining groups not run on initial attempt.


### F80 closure — 25 Dec 2026
PR #104 squash-merged at `b7c00fc92745bfd91268289eb2822026c1a17818`; corrected PR CI 51755092842 passed 143 API + 87 worker + 168 web + 51 ops = 449 regression tests, zero failures; all 12 isolated Kestrel HTTPS dynamic groups passed; targeted static findings zero; builds passed. Frontend 51755092904, dependency audit 51755092822, daily validation 51755092886 passed. Main push CI 51755292271 and daily validation 51755292406 confirmed successful. Initial raw-header fixture issue corrected. Live deployment/browser/integrations and comprehensive security acceptance remain external.

### Feature 81 — Final repository-validation gate and acceptance record
Independently reconcile historical merges F54 and F65–F80, including both F66 PRs; F81 code/CI gate does not assert its own merge or live certification. Integrate same-run high/critical npm/NuGet audit policy into core CI while retaining independent PR audit; capture actual regression test summaries and static/dynamic reports; validate minimum previous coverage, zero failures/skips, all mandatory dynamic groups, exact checkout SHA/run/attempt and successful jobs. Publish sanitized 14-day repository validation artifact. External states always blocked/unverified, optional Cosmos conditional. No live resources, real emails, paid services or automatic production certification. Correct stale operations schedule (08:00 primary, 08:30 recovery) and account-token identity guidance. Historical collection on Dec 24 started 395 minutes after target, no Dec 25 scheduled run visible during reconciliation. See [final readiness](FINAL-READINESS.md). Fresh CI and actual merge verification required.

### Feature 82 — Both inactive zero-budget hosting deployment profiles
PR #106 squash-merged at a574e296cbfb525ef4c6ccc1f1c7f693b9d50e15; main CI 51762333446 passed 475 tests and 12 isolated HTTPS groups, main daily validation 51762333355 passed. Existing-host JSON and cloud Cosmos staging templates prepared; no deployment, DNS, resource or email action. Actual ₹0 account limits and production acceptance unverified.

### Feature 83 — Cosmos persistent account feature parity
Keep the legacy ledger ID and /userId partition. Add typed auxiliary documents for ledger backup, preferences, alert history and create-only per-event delivery claims; Cosmos SDK transactions conditionally replace the ledger and prior backup in one logical partition with both ETags on restore. No fallback to partial saves or oversized writes. Authenticated routes use the same public JSON contract across both providers and hide internal fields/verified recipients. Add server-only Cosmos worker REST adapter with signed requests, bounded account scans, per-user partitions, ETag history writes, non-expiring claims, simulated alerts, and explicit strong-read/reconciliation gate for live email (no email enabled). Synthetic API and worker tests, existing CI required; real Cosmos account/emulator integration, independent backup/restore, migration/reconciliation, actual cost and production acceptance remain unverified. See [Cosmos setup](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/COSMOS-SETUP.md) for the schema and inactive private worker template. No cloud resource, deployment, actual delivery or throughput change.

### F83 closure — 25 Dec 2026
PR #107 merged b63e9cda43fdb8e9893559bd6c227a3e810ef888; PR CI 51764722430 and post-merge CI 51764882729 independently confirmed 498 regression tests and 12 targeted isolated HTTPS groups, zero failures/skips. Daily validation, frontend and dependency audit passed. Real account, provider and production acceptance remain unverified.

### Feature 84 — Offline Cosmos migration, disaster recovery and integrity verification
Read authenticated F75 JSON snapshots and complete private Cosmos export envelopes. Validate ownership, per-document structure/limits, unchanged precision of financial amounts, ledger/purchase/target/prior versions, active and prior preferences, full history and claims. Map legacy hash-only claims or reject entire migration if unmatched; preserve partial known claims as no-retry evidence and retain original F75 archive. Use independent AES-GCM encrypted recovery capsules, canonical per-document and manifest digests, explicit owner-only optional plaintext import handoff, create-only isolated memory restore with holds first, complete read-back and no retry/overwrite. Persist recovery-hold for every imported account and block live worker even with reviewed env settings, including after claim. 26 operations and four worker tests; verify independent complete target export against the capsule, rejecting missing holds and changed or missing records; see [runbook](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/COSMOS-MIGRATION-RECOVERY.md). Require fresh full CI and merge verification. Azure export/import adapter or operator execution, actual Cosmos recovery, consent/claim reconciliation, cost and real delivery remain separate. No deployment.

### F84 closure — 25 Dec 2026
PR #108 merged 08c9b9eaa915865c3c4ca0920250adfed295811a; final PR CI 51771042075 and post-merge main CI 51771220558 independently passed 528 regressions and 12 isolated HTTPS security groups. Daily validation/frontend/dependency audit passed. No actual cloud migration, deployment or recovery/cost certification.

### Feature 85 — Secure private Cosmos export/import adapter
Add operator-only signed REST transport with strict Azure origin/resource config, Strong document reads, /userId and empty unique-key metadata validation, bounded two-pass continuation scans (including empty pages), separate expected source count, precise JSON/ETag/identity/metadata checks and request/RU limits without retries. Export authenticates F84 capsule with source capture provenance; JSON-origin F84 capsules remain valid. Require a dedicated pre-existing empty isolated recovery target and encrypted 15-minute import plan bound to exact archive, target native identity/policy and limits. Explicit apply revalidates plan and target; create permanent holds first, Strong point-read and compare hold set, then create-only remaining items with exact partition/body/revision, two-pass final readback and F84 integrity comparison. Refuse source==target, unbound legacy Cosmos capsule, conflict, unknown/partial result or policy drift; no delete or upsert. 28 new synthetic transport/ops tests; see [private transfer runbook](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/COSMOS-TRANSFER.md). No live provider execution, deployment, resource creation, actual bill, email, hold release or automatic cutover. Actual Strong-capable approved account and provider acceptance still external.

### F85 closure — 25 Dec 2026
PR #109 squash-merged at a11f419512928d3021777df9dcea742f51e7534c. Merge record confirms 556 regression tests and 12/12 isolated HTTPS groups on PR CI 51772890473; post-merge application CI 51773040996 and daily validation 51773040971 independently checked successful. Real Cosmos migration and production acceptance remain unverified.

### Feature 86 — Unified private account JSON (inactive, no cutover)
Implement explicitly opt-in UnifiedJson Linux provider, one hashed filename per authenticated account with ledger/current preference revisions, digest-protected prior versions, history, permanent delivery claims and recovery hold. API keeps existing TriSend resolver and public contracts; Node worker uses shared exclusive-create per-account lock and fsync/rename/fsync commit, retains raw numeric tokens for untouched financial data, commits claims and uncertainty together and rechecks consent/hold. Dedicated private marker-gated root outside Git/public assets; no automatic migration or stale lock stealing. Legacy Json/Cosmos remain intact until F87–F88. Seven new worker tests, four store tests and four HTTP acceptance cases; local worker 112 and web 168 tests passed. Full CI/audit/build required. No actual production storage, data or configuration change, migration, send or deployment. Linux persistent-volume, encrypted unified backup and recovery acceptance pending F87–F90. See [Unified JSON](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-JSON.md).

### F86 closure — 25 Dec 2026
PR #110 squash-merged at 745db835662728c2424ccc0e9b1880d2f1660ae6. PR CI 51793186985 independently confirmed 160 API + 112 worker + 168 web + 131 operations = 571 passing regressions, zero failures/skips, targeted static and isolated HTTPS checks passed. Frontend 51793187000, dependency audit 51793186992 and daily validation 51793187035 passed. Post-merge CI 51793362193 and daily validation 51793362250 independently confirmed successful. Inactive provider, no cloud or production changes.

### Feature 87 — Non-destructive unified JSON migration
Offline source-specific authenticated archive conversion: F75 legacy snapshot retains original current/prior revisions, numeric spelling and exact previous content, history and partial claim bytes; F85 provenance-bound Cosmos recovery capture maps complete validated documents and rotates ETag revisions deterministically. Reject unknown/orphan/cross-account records, mismatched digests and missing/unknown claims; all generated accounts retain permanent delivery holds. Explicit isolated create-only target, no dry-run writes, exact per-file SHA and byte read-back before format marker, sync and repeat verification; original archive and source untouched. Worker preserves legacy history number tokens across status transitions. Eight new ops tests and one worker test; local worker 113, web 168 and available ops 124 passed (405 total). Certification regression floor 580. Runbook [UNIFIED-MIGRATION](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-MIGRATION.md). No actual provider access, account export, real-data migration, deployment, hold clearance, resource or cost action. Actual migration requires private authenticated source evidence and stopped writers; F89 encrypted unified backup acceptance remains pending.

### F87 closure — 25 Dec 2026
PR #111 squash-merged at a4d7c7ff25d1f8aa6d708a56eb2ad6f3f7ed1149. PR CI 51793863628 independently confirmed 160 API + 113 worker + 168 web + 139 operations = 580 regression tests, zero failures/skips, targeted static and isolated HTTPS checks passed. Frontend 51793863550, dependency audit 51793863581 and daily validation 51793863546 successful. Post-merge CI 51794082140 and daily validation 51794082189 independently verified successful. No actual account migration or production change.

### Feature 88 — Retire legacy runtime storage dependencies
After F86/F87 automated feature and migration coverage, make UnifiedJson sole .NET and private worker runtime; reject legacy provider selection/paths/credentials instead of silent empty-store fallback. Remove Microsoft.Azure.Cosmos and Newtonsoft.Json runtime package references and SDK transport, retain historical pure state-machine tests as test-only fixtures and explicitly invoked F75/F85 offline legacy migration/capture helpers. Run existing HTTP acceptance and loopback HTTPS DAST against initialized unified roots, protect public ledger/history field contracts, verify private worker lifecycle/claim parity and reject falsely marked split roots. Both inactive deployment preparations now require persistent unified Linux storage; no Cosmos staging, paid disk or ephemeral fallback. Local worker 117, web 168 and available operations 125 passed (410 total); full CI required, floor 587. No source/cloud data deletion, deployment, actual capture or migration; actual data and independent recovery acceptance still required. F89–F90 pending.


### F88 closure — 25 Dec 2026
PR #112 squash-merged at 62a4981981c7d2f7d939c41bb2404fb5cea32c9e. PR CI 51795094693 confirmed 162 API + 117 worker + 168 web + 140 operations = 587 passing regressions, zero failures/skips, 12 isolated HTTPS groups, static scan and same-run certification passed. Frontend 51795094737, dependency audit 51795094710 and daily validation 51795094691 passed. Post-merge CI 51795349165 and daily validation 51795349170 passed. UnifiedJson only at runtime; offline legacy capture remains for non-destructive data preservation. No deployment, actual data transfer or deletion.

### Feature 89 — Account durability and encrypted private recovery
Add unified-specific authenticated encrypted snapshots of exact bytes, inventory change detection, source/target separation, exclusive durable publication and read-back verification. New-root-only restore writes live delivery review hold first, verifies account bytes then publishes format marker. Reject wrong keys/tamper, unsafe links and modes, filename or claim integrity mismatch, stale locks and preexisting destinations. Harden .NET Linux service-owner/regular-file/link metadata and bounded strict UTF-8 reads; bound Node reads. Extend isolated real Kestrel/Node checks for interprocess contention and stale revision, persisted independent ledger/preferences/history, linked file and orphan-lock refusal, process restart, encrypted restore and two-account isolation. Eight new ops and two API tests; 597 target regressions plus 15 dynamic groups. No actual private data snapshot, deployment, storage provisioning or delivery; see [unified backup](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-BACKUP.md).

### F89 closure — 25 Dec 2026
PR #113 squash-merged at 2849ae3129d787f80f11a38653a10ceaa3526101. PR CI 51795779113 independently confirmed 164 API + 117 worker + 168 web + 148 operations = 597 passing regression tests, zero failures/skips; all 15 isolated HTTPS groups passed, including cross-runtime contention, stale lock/hard-link and process restart, encrypted backup and read-back recovery. Static scan, strict dependency audits and builds passed. Frontend 51795779067, dependency audit 51795779096 and daily validation 51795779057 passed. Post-merge CI 51796008054 and daily validation 51796008080 passed. Synthetic accounts only; no real migration, recovery, deployment or delivery.

### Feature 90 — Final JSON-only repository certification
Require checkout-stamped evidence of sole UnifiedJson runtime: scan tracked runtime source, dependency lock and inactive deployment templates, reject reachable retired runtime SDK/fixture references and recognizable tracked private files, enforce API restored NuGet dependency graph and refuse residual retired provider credentials at startup. Add private file ignore safeguards, mandatory same-run source and API graph evidence and separate real-data migration external acceptance blocker; preserve all historical synthetic tests and non-destructive legacy-source conversion. Seven additional operations tests and one API test (605 regression floor); mandatory 15 isolated dynamic groups, targeted SAST, strict high/critical npm/NuGet audit, production builds and repository certification. See [final readiness](FINAL-READINESS.md), [unified backup](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-BACKUP.md), [migration](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-MIGRATION.md). The final PR merge record and post-merge workflow provide authoritative closure evidence. No deployment, real data transfer/deletion, provisioning, paid costs, email, or production certification.

### F90 closure — 25 Dec 2026
PR #114 squash-merged at 82451a145a400e98874e002e02e8738c457c824e. PR CI [51796372082](https://github.com/rajeevp727/BullionIQ/actions/runs/51796372082) independently verified 165 API + 117 worker + 168 web + 155 operations = **605 passing regressions**, zero failures/skips; all 15 isolated HTTPS dynamic groups passed, targeted SAST zero findings, strict high/critical npm/NuGet audits and both builds passed. JSON-only gate passed for 68 tracked source files and four configuration templates; the actual restored API graph contained no retired storage SDK. Frontend 51796372034, dependency audit 51796371993 and daily validation 51796372029 passed. Main push [51796566931](https://github.com/rajeevp727/BullionIQ/actions/runs/51796566931) independently confirmed the identical 605-test, 15-group and JSON-only certification outcome; main daily validation 51796566899 passed. F86–F90 repository implementation **complete**; all five feature PRs merged. Existing cloud source data was not accessed, changed or deleted; actual migration and live durable-host/real TriSend/₹0 cost acceptance remain unverified. No deployment or paid provisioning. Offline legacy capture/conversion remains isolated for data preservation.


### Feature 91 — Verified clean initialization (owner reports no legacy account data)
Owner reports no existing BullionIQ account data on 26 Dec 2026; no independent legacy scan performed. Provide an operator-only guarded, dry-run-first empty root setup and offline verification command. Require new nonexistent canonical outside-repo root under existing private owner-only parent, stopped writers and explicit no-data confirmation. Publish exact format marker via create-only/durable readback; never touch an existing root, cloud source or production configuration. Nine operations tests cover dry run, explicit confirmation, owner-only marker/no phantom accounts and empty simulation, existing roots, unsafe paths/links, concurrency, integrity, empty backup/recovery and CLI guards. Isolated Kestrel now boots using that initializer and verifies fresh account reads/default alerts/history, first authenticated hashed file and two-account isolation; existing restart/recovery checks retained. Required floor 614 tests and 16 targeted HTTPS groups; verify CI before merge. See [clean initialization](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/CLEAN-INITIALIZATION.md). No deployment, production data, paid resource, actual provider access or durable-host certification.

### Feature 92 — React-only static application and account JSON
The owner approved static React-only BullionIQ, device-local account persistence and no separate .NET hosting. Replace active web API/cloud-sync calls with one validated serialized IndexedDB envelope per authenticated TriSend account; transactional CRUD, settings, alert preferences/history, previous-ledger backup, private JSON export/import, stale-concurrency and sign-out guards. Keep public Node market collection only; private alert rules evaluated while the application is open, no server email or automatic cross-device sync. Existing old local data retained for recovery, no server migration or cloud deletion (owner reports no existing accounts). Add inactive static SWA config, production bundle isolation gate and isolated real Chromium account lifecycle/restart gate. Preserve the frozen .NET and legacy recovery regressions as references, not active hosting. See [F92 architecture and acceptance](REACT-ONLY.md). Full CI and merge required; no deployment, paid provisioning, actual TriSend/live cost or device acceptance.

### F92 closure — 26 Dec 2026
PR [#117](https://github.com/rajeevp727/BullionIQ/pull/117) merged at `368b0d4933191cd7b7ac6836495ecda6720590b0`. PR CI [51924044680](https://github.com/rajeevp727/BullionIQ/actions/runs/51924044680) and main CI [51924215122](https://github.com/rajeevp727/BullionIQ/actions/runs/51924215122) independently passed 177 web, 117 worker, 164 operations and 165 retired API reference regressions (623 combined), plus 14/14 Chromium groups and zero targeted SAST findings. No deployment. Old backend references are superseded by F93 below.

### Feature 93 — Remove retired backend and stale code
Owner explicitly requests deletion of retired .NET API and stale code. Remove the API tree (including its tests), server-only private-worker/storage/Cosmos recovery utilities and server-specific deployment templates and CI/NuGet jobs; remove unused frontend API clients and cloud reconciliation, but preserve old browser-cache migration/repair, journal readback, TriSend sign-in, IndexedDB account JSON and public collection. Replace server-only validation with affirmative React source and built-bundle boundary tests, exact browser lifecycle evidence and current static-only repository certification. Includes active account capacity, ledger, profile and journal recovery tests. Retired backend code, guides and old suites remain available in Git history at the F92 merged commit; no Git history rewrite, no cloud/source deletion, no resources provisioned or deployment. Recount active regression inventory instead of comparing totals that included the removed server. Full CI and merge required.


### F93 closure — 27 Dec 2026
PR [#118](https://github.com/rajeevp727/BullionIQ/pull/118) merged at `54a3c96aa760b74a233913a92313763828826347`. Post-merge [CI 52046211596](https://github.com/rajeevp727/BullionIQ/actions/runs/52046211596) and daily validation 52046211665 passed; 250 active tests and 14 isolated Chromium groups, zero targeted SAST findings. Main tree contained 126 files and no .NET source, project, solution, DLL or retired deployment directories. No deployment.

### Feature 94 — Android and iOS shared mobile installability
Retain the existing Android browser-backed APK; add a standalone web app manifest, Android and Apple home-screen PNG icons derived from the existing launcher mark, cutout/home-indicator spacing and mobile form text sizing. Both platforms use the same static React build, original TriSend authentication and per-account browser JSON. No service worker, private cache or new backend. Add install assets checks in regression and production build CI; document browser-context separation, same-account export/import and physical acceptance. No IPA, Store listing, deployment, paid resources or actual device sign-in. See [mobile apps](MOBILE-APPS.md).


### F94 closure — 27 Dec 2026
PR [#119](https://github.com/rajeevp727/BullionIQ/pull/119) merged at `8476a32b7a7a1bf0a217112f583a6b73f8ba3245`. PR CI 52047310593 and Android 52047310214 passed; 253 tests, 14 browser groups, zero targeted SAST findings and Android 35 emulator smoke. Post-merge CI 52047669472, Android 52047669496 and daily 52047669557 passed. No deployment.

### Feature 95 — Existing Azure Free SWA deployment
Owner provisioned Free SWA and authorized deployment. Azure-generated workflow failed Oryx Java detection and explicit read permission gate. Replace with reusable static-only publish workflow gated on main repository certification or successful data-only collection push, never deploy pull requests. Build with Node 22 and real TriSend public origin/app ID; upload only verified Vite dist, disable automatic app/API build, retain existing Azure-generated token secret. Recheck main commit, publish then verify live HTTPS security headers and exact HTML/assets/public data/icons. No extra Azure resources, private account data upload or credentials in published files. Live provider authentication and physical device remain separate acceptance.


### F95 closure — 27 Dec 2026
PR [#120](https://github.com/rajeevp727/BullionIQ/pull/120) merged at `4b5b2afb11e6d3ba383b2d155cdec8751659d8bf`; PR CI 52050694279 passed 256 tests, 14 browser storage groups and zero SAST findings. Main CI 52050810975 published to the existing Azure Free site and verified exact published bytes and security headers; daily validation passed. Owner subsequently reported a blank page: the byte comparison and storage-only tests did not exercise React rendering.

### Feature 96 — Fix blank production page and require actual rendering
Reproduced on the live URL in Chromium: `Uncaught ReferenceError: React is not defined` in compiled JS. Configure existing Vite React plugin with automatic JSX runtime for every component including lazy workspaces; add root-level error boundary and initial loading fallback. Require actual built React dashboard, market, login dialog, settings, lazy purchase form rendering at desktop/mobile metrics with zero uncaught exceptions. Certify exact UI groups alongside 14 account-storage groups and source checks; run before deployment and on the live HTTPS site after upload. No live sign-in or account changes. Deploy only to existing approved Free resource after passing full PR/main CI.


### F96 closure — 27 Dec 2026
PR [#121](https://github.com/rajeevp727/BullionIQ/pull/121) merged at `2e06accc1f62ce9e90c42e28bb5484df9e72c392`. PR CI 52051609985 passed 257 regressions, 14 account browser groups, four real compiled UI groups and zero SAST findings. Main CI 52051751710 deployed and independently verified exact static files and live desktop/mobile UI rendering. The owner-facing dashboard and market data were observed in Chrome. Live TriSend sign-in not verified.

### Feature 97 — Reusable configured Android launcher
Use the verified canonical Azure HTTPS URL as the default in the native launcher and Android build workflow. The app opens the hosted React UI on demand, so regular React releases and public data updates require no APK rebuild. Keep the existing Android-only path triggers, manual verified replacement option, canonical URL validation and non-embedded browser storage behavior. Verify the built DEX contains the configured URL, record URL and checksum in the packaged build information, run Android unit/lint/emulator tests and full CI. No native token handling or additional hosting; actual physical-device, live TriSend and stable distribution signing remain separate acceptance.

### F97 closure — 27 Dec 2026
PR #122 merged at b8fef61473c801543c891a692bfdef92c5c66eb4, all five PR CI workflows passed including Android emulator and signature/configured URL verification. Owner reported that the APK launches the browser rather than opening the full app directly. F98 supersedes this launcher UX.

### Feature 98 — Direct in-app Android workspace
Replace the Custom Tabs launcher with a controlled Android activity hosting the existing online React modules. Start the verified HTTPS workspace automatically, reject cross-origin top-level navigation/intent overrides, retain IndexedDB in the app context, add network retry, safe JSON import and origin-scoped bounded CSV/JSON export to a user-selected Android document. Disable unsafe WebView capabilities; retain fail-closed TLS checks and extend targeted SAST to assert the explicit workspace policy. Email OTP uses the shared TriSend API; provider OAuth remains website-only pending verified external-browser app callbacks. Keep one shared React build, version 0.3.0; no new resources, credentials, storage migration or offline claims. Require Android emulator live dashboard and dialog, security checks, build, signature and complete PR CI before merge. Browser account data must be exported and imported to the app until owner-approved shared JSON persistence is implemented.

### F98 closure — 27 Dec 2026
PR #123 merged at 1393a8966e60aec0e66fae9195eea166c896e86d after the isolated Chromium fixture import allowlist was corrected. Final PR CI 52055600601 and Android 52055600591 passed, as did frontend, daily and dependency audit workflows. 261 local regressions, verified APK identity and signature, real Android emulator dashboard, purchase and sign-in dialog. No physical device or actual TriSend authentication certified.

### Feature 99 — Optional shared account JSON across platforms
Owner selected a separate free storage service after confirming the device-local limitation. Implement Cloudflare D1 + Worker JavaScript sync; same existing Azure static UI and TriSend API. One logical account JSON (revision head and transactionally replaced bounded parts to respect D1 row limits), server-derived account key, exact CORS and role/app verification, compare-and-set, rollback, absence-only seed, no silent local fallback, local backup retention and explicit import. Refresh originating platform after commit, other signed-in platforms every 30s or on focus. Feature remains inactive without verified Worker origin; existing local storage remains safe. Build permits one exact verified Worker origin; regression includes real SQLite transaction, two independent client CRUD, account isolation, rollback, concurrency and chunk integrity. Actual Cloudflare Free account/database/Worker configuration, TriSend live credentials and cross-platform physical tests are blockers to live certification. No paid upgrade or existing provider data deletion.

### Feature 100 — Five-tab dashboard and fail-closed publication
PR #125 merged at 11b69468f8825cba14600cbd054c2fcebb9105a6. Home, Prices, Portfolio, Alerts and Settings are separate responsive pages; Android uses bottom navigation. 271 tests and web/browser, Android and repository CI passed. Azure deployment requires an explicitly approved main-branch manual dispatch; automated collection remains 08:00 IST plus 08:30 recovery and stores market JSON without publication.

### Feature 101 — Current-day market freshness safeguards
During a release hold, a previously published report can remain visible for multiple days. Evaluate report date against India's current calendar day, update on focus/visibility and periodically, retain historical valid prices and analysis dates, suppress outdated or invalid BUY signals independently, and withhold current invoice benchmark comparisons unless the report is current and the observation is fresh and worker-eligible. Never modify provider records, account JSON, collection schedule or deployment gates. Verify the market metadata regressions and browser visibility of historical warnings, then merge without production publication.


### F101 closure
PR #126 merged at e6a9f00990a8454538510a29f5023abf8b61d233. 277 regression tests and post-merge CI, repository and daily validation passed; production publication skipped.

### Feature 102 — Application-managed account encryption
AES-256-GCM for active IndexedDB JSON with browser-managed non-extractable per-revision account keys and atomic exact-record migration, optional Cloudflare Worker secret keyring with per-account HKDF key derivation and versioned CAS rotation, separate random recovery keys for portable encrypted account and forensic backups. Reject tampering, missing keys, incorrect identity and stale writes without replacing inaccessible data. Legacy plaintext account imports remain explicitly confirmed and validated; historical plaintext caches, old exports and CSV are not silently removed. Trusted-origin/device and cloud-key recovery limits documented in [account encryption](ACCOUNT-ENCRYPTION.md). No deployment, secret provisioning, actual private data migration or live certification.

### F102 closure
PR #127 squash-merged at 0674b47993f5d5ac17e22afa9f1e5b07a02d1abb. 283 tests, 20 isolated Chromium account groups, rendered UI, targeted SAST and repository certification passed; post-merge CI 52082157611 and daily validation 52082157591 passed. Deploy and publication skipped.

### Feature 103 — Encrypted historical protection and recovery verification
Archive known scoped plaintext legacy records (including damaged originals, journal and pending metadata) under separate non-exportable browser keys after canonical local account verification. Commit and independently decrypt/read back the entire archive; compare captured bytes and remove only unchanged authorized sources under the existing origin-wide migration lock. Preserve exact distinct versions, ownership markers, other accounts, unclaimed guests and prior downloads. Detect missing archive/key and prevent empty seed after canonical loss. Add portable encrypted historical export, pre-download cryptographic readback and read-only backup verification; never claim raw forensic data is directly restorable. Require Node tests and 27 real-browser account groups including ciphertext, isolation, failed cleanup, portable restore and restart. No production deployment, live data cleanup, external provisioning or physical secure-erasure claim. See [account encryption](ACCOUNT-ENCRYPTION.md).

### F103 closure
PR #128 merged at d0f0811362e49f8c4a3a00a93193bb603d07ecde. 295 tests, 27 isolated Chromium account groups, compiled UI and targeted static checks passed. Main CI 52083441997 and daily validation 52083442005 passed; deployment and publication skipped.

### Feature 104 — Production-readiness assessment and release security certification
Require exact allowed static files and digest, complete hosting headers/CSP, byte-identical public assets, deterministic market report recomputation and collection metadata, dated snapshot freshness, mobile install asset evidence and enforced gzip budget in same-run certification. Raise active regression and static inventory floors, retain all 27 browser and four compiled UI groups. Support main manual verification-only certification; bind explicit release intent and exact certified artifact digest to the CI publisher while retaining all three fail-closed manual gates, daily collection cron and data persistence. Require isolated encrypted account browser and artifact policy before any separately approved reusable upload; require full live headers and explicit sync-origin match in post-publication verification. Update external acceptance matrix, no false production certification or actual cloud/paid action. No deployment or real data changes.

### F104 closure
PR #129 merged at 12d84280852343807983918b345758b95918d12a. 306 tests, 27 isolated Chromium groups and repository certification passed; main CI 52084826245 and daily validation 52084826266 passed. Deployment and publication skipped.

### Feature 105 — Secure shared JSON synchronization readiness
Preserve optional Worker/D1 architecture, account encryption and existing TriSend identity. Serialize overlapping reads and writes across client instances sharing the same session; preserve server CAS for independent devices. A write acknowledgement must contain a new revision and exactly the canonical requested document; lost or malformed responses report uncertain commit status, require refresh and never silently replay a mutation. Reject missing heads with orphaned chunks atomically and validate complete revision/chunk/batch evidence. Expand real SQLite/synthetic client coverage for simultaneous initialization, stale edits, signed-out queued operations, delayed polls, interrupted acknowledgements, wrong-account/wrong-key recovery and portable backup restore with rollback. Raise required active regression inventory to 315. Document the opt-in free-only activation and recovery checklist. No provider provisioning, paid resources, secrets, actual account migration or production deployment.

### F105 closure
PR #130 merged at 62604fbc41032d75c94d58358d348904ef31df17. 315 regressions and pre/post-merge CI passed; Azure and publication skipped.

### Feature 106 — Owner-approved GitHub-only encrypted account persistence
The owner superseded optional Cloudflare D1 with a separate private GitHub storage repository via the existing TriSend .NET API. Restrict browser synchronization and CSP to the existing TriSend origin, with no direct GitHub credential or Worker call. Enforce a conservative 700,000-byte UTF-8 account limit before sending. Separate TriSend PR contains disabled-by-default private repository adapter with server-owned path, active session/app/role checks, AES-GCM HKDF account keys, CAS, bounded requests and verified write acknowledgements. No live private data, credentials, or deployment. Prior Worker/D1 source is retained only as offline compatibility fixtures, never configured. See [operations](GITHUB-ACCOUNT-STORAGE.md) for real provisioning and no-deployment merge conditions.

### F106 amendment — Same repository, one JSON, protected CRUD
Owner rejected a separate data repository. Initialize only an empty aggregate account JSON at `account-data:storage/accounts.json` in the existing BullionIQ repo. The branch tree contains only this data file; no application code, workflows, secrets or real records. Never merge it into main. Revise TriSend draft #12 to use this fixed branch/file, active session verification, HMAC opaque account keys, separate AES-GCM envelopes and whole-file SHA compare-and-set. Every successful mutation replaces the ciphertext aggregate in one Git commit. Source and artifact policy reject any storage path on the app branch. Public ciphertext is not access-restricted by GitHub; a separate explicit public-ciphertext setting defaults false, and real data remains device-local until operator approval, safe credential/branch controls and live acceptance. No deployment or paid resources.

### F106 React-only correction

The owner reaffirmed React-only BullionIQ. The proposed TriSend shared-account API is superseded (PR #12 closed without merge). The existing identity flow, encrypted local JSON CRUD and backup recovery remain active. Same-repository account-data JSON is an empty template; remote CRUD is blocked at build and bundle policy. No actual shared sync, new service, paid resource or deployment.
