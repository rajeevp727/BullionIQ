# Functional MVP acceptance — BullionIQ

Date: 15 December 2026. Scope: JSON-first, real TriSend authentication contract, simulated alert delivery, optional Cosmos, zero-cost objective. Browser execution was explicitly waived, not passed. This document records automated acceptance only, not production certification.

## Baseline evidence
Feature53 PR #74 merged as 185b4d40004629e745a07fdbf17ac69f8d3aac9a. On its final head 1c001398d4c1e09b4039ffdffa8ce71a122aca6f:
- Core CI 49466182900: worker 57/57, web 132/132, API 111/111; 300 tests total, zero failed; frontend build, .NET build and deployment/restore script checks passed.
- Frontend CI 49466182826 and market analysis CI 49466182836 passed.
- Dependency audit 49466182818: npm reported zero vulnerabilities; NuGet reported no vulnerable packages for API and test projects from configured sources. No committed npm lockfile; audit applies to the resolved dependency tree only.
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
| Security and resilience | PR #74, dependency audit and regression | No penetration test; npm lockfile absent |
| UI and Android | Responsive source, theme and keyboard tests; prior Android wrapper build | Browser waived; configured Android device acceptance pending |

Final Feature54 CI and merge must be verified before recording roadmap 54/54. Roadmap completion is not equivalent to live production acceptance.

## Demo procedure
1. Use Node 20+ and .NET 10 SDK. Run npm install, npm test, npm run build, and dotnet test apps/api/tests/BullionIQ.Api.Tests.csproj --configuration Release.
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
