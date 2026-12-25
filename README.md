# BullionIQ

Personal gold and silver buying intelligence for India.

## Current implementation

- React + Vite dashboard in `apps/web`.
- JavaScript worker in `apps/worker`.
- IBJA benchmark rate history provider via India API.
- Independent 24K/999 gold and 999 silver analysis.
- Idempotent observation storage in `data/observations.json`.
- Daily GitHub Actions workflow targeting 08:00 IST (02:30 UTC), with a conditional 08:30 IST recovery slot and main-branch manual dispatch. GitHub may delay scheduled starts; actual timing is recorded.
- Automated tests for missing, stale and insufficient-history safeguards.
- Email OTP and Google/Microsoft sign-in call TriSend directly from the browser over HTTPS; no BullionIQ .NET BFF is required.

## Direct TriSend authentication

Set these Vite variables in the frontend deployment:

- `VITE_TRISEND_API_URL`: deployed TriSend API base URL, without a trailing slash.
- `VITE_TRISEND_APP_ID`: `bullioniq`.
- `VITE_BULLIONIQ_DATA_API_URL`: deployed BullionIQ .NET data API base URL.

TriSend must allow the exact BullionIQ frontend origin in `Cors:AllowedOrigins`, register the exact OAuth callback URL in `Auth:AllowedRedirectUris`, configure Google/Microsoft provider credentials and callbacks, enable `bullioniq` in `Auth:EmailOtp:AllowedApps`, apply migration `004_email_otp.sql`, and have the email OTP pepper, Resend and PostgreSQL configuration deployed.

The browser calls `POST /auth/email-otp/request`, `POST /auth/email-otp/verify`, `POST /auth/exchange`, `GET /auth/me`, `POST /auth/refresh` and `POST /auth/logout` directly. Google and Microsoft use TriSend's authorization-code + PKCE routes; BullionIQ exchanges the returned one-time auth code directly with TriSend. Access and refresh tokens are held in React memory only, never localStorage/sessionStorage. Reloading the page ends the local session and requires another sign-in. This is less secure than a BFF with HttpOnly cookies; use only over HTTPS and protect the frontend against XSS. The TriSend API must enforce exact CORS origins and rate limits.

See [JSON-first deployment guide](docs/JSON-DEPLOYMENT.md) and [CTO decisions and deployment checklist](docs/CTO-DECISIONS.md) for OAuth registration, browser security headers, the zero-billing data policy, and production readiness requirements.\n\n## Market-data basis

The collector uses the India API bullion history endpoint, whose published source is IBJA. Gold 999 is quoted per 10 grams and silver 999 per kilogram; the worker normalises both to INR per gram. These benchmark rates exclude GST and making charges.

- API documentation: https://api.dharun.dev/docs/bullion
- Source benchmark: https://ibjarates.com/
- API OpenAPI document: https://api.dharun.dev/openapi.json

The provider adapter validates the response envelope and rejects empty/unusable history. If the provider changes its payload, the run fails rather than manufacturing prices.

## Run locally

Requires Node.js 20 or later.

```bash
npm install
npm test
npm run collect
npm run dev
```

Set `ANALYSIS_START_DATE=2026-10-02` to choose the first day to import. Default is 2 October 2026.

### Scheduled collection and recovery

The daily market workflow collects only on schedule or a manual main-branch dispatch; PRs and ordinary merges validate without changing the market snapshot. A scheduled invocation skips before dependency installation when the committed public report proves complete, non-stale collection for both metals on that India calendar day at or after 08:00. The 08:30 recovery slot runs collection only when that evidence is missing; a delayed primary also skips if recovery completed first. Manual dispatch deliberately forces a collection. Public collection never processes private alerts.

The market report includes collection mode, UTC target, actual start, completion, and delay from the primary slot (when scheduled). A same-day collection does not prove a same-day benchmark is available; holidays and provider publication delays are handled by existing freshness safeguards. The collection job has a ten-minute timeout and serializes writes. A failed or rejected push leaves the previous committed report in place; the recovery slot or manual main dispatch can retry and the prior artifact can assist diagnosis. There is no exact-time SLA on GitHub-hosted runners and the two slots can both be delayed or missed. Review Actions timing and free-minute usage before relying on the schedule; no additional paid service has been provisioned.

## Data persistence and cost

The market collector persists observations in the repository JSON store and commits through GitHub Actions. User data persistence is implemented in the .NET 10 API with a private JSON adapter and optional server-side Cosmos credentials and per-user partitioning. This is not a live cloud sync until the API is deployed, durable JSON storage (or Cosmos) is configured, TriSend is reachable, and the frontend API URL is configured. Do not put a Cosmos DB account key in browser code. Azure Cosmos DB free tier may cover limited provisioned throughput and storage when eligible, but it is not a blanket guarantee of zero billing; serverless consumption can incur charges. No cloud resources are provisioned by this repository.

## Signal policy

BUY is intentionally conservative. Each metal is scored independently using recent daily changes, 7/30-observation averages and the distance from the 30-observation high. BUY is suppressed when the latest observation is more than four calendar days old or fewer than ten observations are available. All other cases default to WAIT.

These are transparent heuristic signals, not guaranteed predictions or personalised financial advice. The benchmark excludes tax and dealer/making premiums; compare the jeweller's final invoice price before purchase.

## User data persistence

The authenticated data API is in `apps/api` (.NET 10). It validates each bearer token by calling TriSend `GET /auth/me`, derives the user ID from that response, and reads/writes one private JSON or user-partitioned Cosmos DB document containing profile preferences, monthly gold/silver targets and purchase records. The React client migrates the existing browser purchase ledger into the account on first successful sign-in and retains a local backup. Cosmos credentials are server-only. See [Cosmos setup](docs/COSMOS-SETUP.md).

The code is not a live cloud sync until the API is deployed, durable JSON storage (or Cosmos) is configured, TriSend is reachable, and `VITE_BULLIONIQ_DATA_API_URL` is configured. No Azure resource is provisioned by the repository change.

## Private JSON backup and recovery

The operator-only encrypted disaster-recovery commands and dry-run restore procedure are documented in the [JSON deployment and recovery guide](docs/JSON-DEPLOYMENT.md#private-json-disaster-recovery-f75). Back up the full private JSON root offline, retain keys and encrypted archives separately, and restore only into a new directory. Restored roots block real alert email until claim and consent reconciliation. Production recovery and cost acceptance remain separate.

## Not yet enabled

- Official IBJA commercial API credentials.
- Live retail/jeweller quote feeds (manual invoice entry, GST and making-charge calculations are implemented).
- Live email notifications (guarded integration requires explicit verified TriSend identity, consent, private worker credentials and deployment acceptance; disabled by default).
- Production deployment and live end-to-end cloud sync verification.
- Configured Android website and real-device service acceptance; see [Android APK build and test guide](apps/android/README.md).


## Repository validation and production readiness

The [F81 final readiness matrix](docs/FINAL-READINESS.md) distinguishes implementation delivery from production acceptance. Core CI publishes same-run regression, build, dependency audit and targeted static/isolated dynamic security evidence as `bullioniq-repository-validation`. Production deployment, real integration, actual ₹0 cost and owner acceptance cannot be certified by synthetic CI.

## Deployment preparation (F82)

See the [₹0 hosting preparation and profile runbook](docs/PRODUCTION-DEPLOYMENT-PREPARATION.md). JSON requires a durable private volume, and Cosmos on a free cloud host is still a staging profile pending live feature parity, independent recovery, worker and cost acceptance. Generate a non-secret local plan with `node scripts/deployment-plan.mjs --template`. Passing the local plan gate is not live deployment or actual cost evidence.

## F83 Cosmos persistence

See [Cosmos setup and storage contracts](docs/COSMOS-SETUP.md) for transactional previous-version backup/restore, revision-safe alert preferences, durable private history and create-only delivery claims. Existing ledger IDs remain unchanged; no data migration, resources, actual emails or deployment are activated.

## F84 Cosmos migration and disaster recovery

Use the [offline migration and recovery runbook](docs/COSMOS-MIGRATION-RECOVERY.md) to convert authenticated F75 JSON backups or complete private Cosmos exports into encrypted integrity-checked capsules, rehearse create-only recovery, verify a complete target export, and optionally prepare an explicitly authorized owner-only import handoff. Recovery holds prevent real delivery until reconciliation. No cloud import, provisioning, deployment, external email or actual cost certification is performed.

## F85 private Cosmos export and import adapter

The [private transfer runbook](docs/COSMOS-TRANSFER.md) describes bounded Strong-consistency source capture, authenticated encrypted archive provenance, short-lived encrypted import plans, create-only dedicated-target import with recovery holds first, and full target readback verification. Not executed against live Azure; all deployment profiles remain inactive and no cloud resources or real email are enabled.
