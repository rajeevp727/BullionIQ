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

The market collector persists public observations in the repository JSON store and commits through GitHub Actions. Private user data uses the .NET 10 unified account JSON store, outside the repository and web assets.

## Signal policy

BUY is intentionally conservative. Each metal is scored independently using recent daily changes, 7/30-observation averages and the distance from the 30-observation high. BUY is suppressed when the latest observation is more than four calendar days old or fewer than ten observations are available. All other cases default to WAIT.

These are transparent heuristic signals, not guaranteed predictions or personalised financial advice. The benchmark excludes tax and dealer/making premiums; compare the jeweller's final invoice price before purchase.

## User data persistence

The authenticated data API is in `apps/api` (.NET 10). It validates each bearer token by calling TriSend `GET /auth/me`, derives the account ID from the validated response, and reads/writes one private unified JSON envelope per account. See [storage format](docs/UNIFIED-JSON.md) and [offline migration](docs/UNIFIED-MIGRATION.md).

Live sync requires an authorized deployed API, an initialized verified durable Linux private volume, reachable TriSend, and the configured public `VITE_BULLIONIQ_DATA_API_URL`. No Cosmos SDK or runtime connection is required. No deployment is implied.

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

See the [₹0 hosting preparation](docs/PRODUCTION-DEPLOYMENT-PREPARATION.md). Both inactive profiles require a verified durable private Linux volume; ephemeral cloud disks are not supported.

## Historical F83 Cosmos persistence (retired runtime)

F83 Cosmos runtime is retired. [Historical schema](docs/COSMOS-SETUP.md) and F84–F85 legacy capture/verification tooling remain available solely to preserve existing data before offline migration.

## F84 Cosmos migration and disaster recovery

Use the [offline migration and recovery runbook](docs/COSMOS-MIGRATION-RECOVERY.md) to convert authenticated F75 JSON backups or complete private Cosmos exports into encrypted integrity-checked capsules, rehearse create-only recovery, verify a complete target export, and optionally prepare an explicitly authorized owner-only import handoff. Recovery holds prevent real delivery until reconciliation. No cloud import, provisioning, deployment, external email or actual cost certification is performed.

## F85 private Cosmos export and import adapter

The [private transfer runbook](docs/COSMOS-TRANSFER.md) describes bounded Strong-consistency source capture, authenticated encrypted archive provenance, short-lived encrypted import plans, create-only dedicated-target import with recovery holds first, and full target readback verification. Not executed against live Azure; all deployment profiles remain inactive and no cloud resources or real email are enabled.

## Active account storage

UnifiedJson is the sole runtime provider as of F88. Existing data must be captured and independently migrated before configuration is changed. The previous-version copy is not disaster recovery; complete the unified encrypted recovery gate before production.
