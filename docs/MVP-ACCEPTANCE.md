# Functional MVP acceptance — BullionIQ

**Historical requirements/evidence (pre-F93):** backend-specific instructions, benchmarking and external acceptance no longer describe the active architecture. Use [React-only](REACT-ONLY.md) and [current readiness](FINAL-READINESS.md). Retired server implementation is recoverable from the F92 Git snapshot.

**F88 update:** UnifiedJson is the sole runtime provider. Any Cosmos or split-JSON runtime/configuration below is historical; follow [current deployment](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/JSON-DEPLOYMENT.md) and [offline migration](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-MIGRATION.md). Existing source data stays untouched. Real deployment, migration, durable recovery and billing remain unverified.

Date: 15 December 2026. Scope: JSON-first, real TriSend authentication contract, simulated alert delivery, optional Cosmos, zero-cost objective. Browser execution was explicitly waived, not passed. This document records automated acceptance only, not production certification.

## Baseline evidence
Feature53 PR #74 merged as 185b4d40004629e745a07fdbf17ac69f8d3aac9a. On its final head 1c001398d4c1e09b4039ffdffa8ce71a122aca6f:
- Core CI 49466182900: worker 57/57, web 132/132, API 111/111; 300 tests total, zero failed; frontend build, .NET build and deployment/restore script checks passed.
- Frontend CI 49466182826 and market analysis CI 49466182836 passed.
- Dependency audit 49466182818: npm reported zero vulnerabilities; NuGet reported no vulnerable packages for API and test projects from configured sources. At this historical baseline no committed npm lockfile existed; the later repository tree includes package-lock.json and F69 CI used npm ci.
- Frontend build 1.81 seconds on CI; main JS 64.06 kB gzip, CSS 4.36 kB gzip; lazy purchase, alert and backup chunks 5.63, 2.02 and 1.10 kB gzip. These are build metrics, not measured browser performance.

## Acceptance matrix
| Scope | Automated evidence | External limitation |
|---|---|---|
| Email OTP, Google and Microsoft OAuth, refresh/logout | Auth client contract tests; server identity tests | Real TriSend/provider round trips pending |
| Gold and silver prices, independent signals, history and provenance | Worker and frontend regression | Live feed availability not guaranteed |
| Collection, retries, idempotence, backup | Worker and market workflow checks | Scheduled production monitoring pending |
| Profile, targets, purchase CRUD, portfolio and export | Frontend tests and API integration, PR #70 | Browser interaction not tested |
| JSON persistence and identity isolation | Store restart, revision, two-account HTTP tests | Durable deployed volume pending |
| Backup preview and restore | PR #71, account queue and revision tests | Same-volume previous version only |
| Alerts and monthly reminders | PR #72, opt-out, expiry, restart and simulation | No real email; single worker |
| Configuration and readiness | PR #73, private storage and origin tests | Production mount, HTTPS and CORS acceptance pending |
| Security and resilience | PR #74, dependency audit and regression | No penetration test; current lockfile present |
| UI and Android | Responsive source, theme and keyboard tests; prior Android wrapper build | Browser waived; configured Android device acceptance pending |

16 Dec 2026: Feature54 PR #75 merged as 965f9e8e839e2db648043e333d06b8575a7061fc; PR workflows 49467052639, 49467052658, 49467052693 and 49467052690 passed. Original functional roadmap 54/54 merged. Roadmap completion is not equivalent to live production acceptance. F69 PR #93 merged as bf829db94f4be829e09c5641fecc2778e7776c5c after successful workflows 49740376459, 49740376461, 49740376734 and 49740376492; live provider acceptance remains unverified.

## Demo procedure
1. Use Node 20+ and .NET 10 SDK. Run npm ci, npm test, npm run build, and dotnet test apps/api/tests/BullionIQ.Api.Tests.csproj --configuration Release.
2. Run npm run dev from repository root for public dashboard and local unclaimed ledger demonstration. Use repository observations, not invented live prices. Do not use real personal data on a shared demo device.
3. For authenticated demo configure actual TriSend and private JSON API per JSON-DEPLOYMENT.md. Do not use a fake production identity. For credential-free integration demonstration run the automated HTTP tests with test-only mocked identity and temporary JSON storage.
4. Walk through gold/silver history, purchase entry, portfolio totals, settings, account isolation, backup and restore, alert preferences and simulated history. Signed-out migration protection is intentional. No live email should be sent.

## Production connector checklist (not functional completion blockers)
- Real TriSend OTP, Google, Microsoft and logout; exact redirect/CORS configuration.
- Private durable JSON volume with one API instance, protected backup and one private worker; optional Cosmos only if explicitly selected.
- HTTPS web/API deployment, health/readiness and authenticated smoke checks.
- Verify current market feed and 08:00 IST collection schedule; deploy private alert scheduler and confirm simulated events. Actual email delivery separate.
- Configure Android Custom Tabs wrapper to actual HTTPS URL, rebuild and test device; not a native app.
- Confirm real billing against ₹0 target; no paid infrastructure authorized by this document.

### F70 live email OTP acceptance (outstanding)
- Use the deployed BullionIQ HTTPS origin and a dedicated synthetic test account with authorized email delivery. Confirm the request/verify/exchange sequence and server-validated identity. Never record the code, access token, refresh token or email recipient in CI logs or PRs.
- Check valid code, expired and reused codes, attempt limits and resend throttling against the configured provider without automated brute force or sending unsolicited messages. Confirm a timed-out request is not automatically retried, the UI stays responsive and no late identity is published after closing the sign-in panel.
- F70 client tests use synthetic responses only; they do not establish delivery, live OTP expiry or rate-limit enforcement. Browser testing remains deferred, not passed. No live credentials, costs or real sends are implied.

### F71 OAuth acceptance (outstanding)
Live Google/Microsoft registration, exact redirect/CORS allowlists, consent, provider denial, state/PKCE and one-time ticket redemption must be verified on a dedicated configured account. Automated tests cover ambiguous callback rejection, one exchange across effect replay, exact app/role and validated local-account identity. A non-secret one-use 10-minute initiation marker (callback URI and timestamp only) rejects unsolicited callbacks; tokens and codes remain in memory, not sessionStorage. This marker is not cryptographic correlation with TriSend's login ticket. React effect test is synthetic/source-based, not browser execution. TriSend source at d3cc81ae68781c50b69cbd3e9bce38c0bf4cf112 returns signed JWT claims on /auth/me without a session revocation lookup in that controller; do not treat immediate access-token invalidation after logout as established. Review login-CSRF binding and logout/revocation acceptance in authorized staging before certification; do not scan external providers. No real OAuth provider request or approval was made.


### F81 repository validation and production acceptance
The final [readiness matrix](FINAL-READINESS.md) supersedes earlier operational status and records independently reconciled historical merges, same-run CI repository validation and current external acceptance blockers. Do not treat passing repository CI as live production certification.
