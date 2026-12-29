# BullionIQ

Personal gold and silver buying intelligence for India.

## Current implementation

- React + Vite dashboard in `apps/web`.
- JavaScript worker in `apps/worker` for public market data only; no deployed application backend.
- One private AES-256-GCM encrypted IndexedDB JSON envelope per validated TriSend account, committed atomically with a browser-managed non-extractable key.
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

TriSend must allow the exact BullionIQ frontend origin in `Cors:AllowedOrigins`, register the exact OAuth callback URL in `Auth:AllowedRedirectUris`, configure Google/Microsoft provider credentials and callbacks, enable `bullioniq` in `Auth:EmailOtp:AllowedApps`, apply migration `004_email_otp.sql`, and have the email OTP pepper, Resend and PostgreSQL configuration deployed.

The browser calls `POST /auth/email-otp/request`, `POST /auth/email-otp/verify`, `POST /auth/exchange`, `GET /auth/me`, `POST /auth/refresh` and `POST /auth/logout` directly. Google and Microsoft use TriSend's authorization-code + PKCE routes; BullionIQ exchanges the returned one-time auth code directly with TriSend. Access and refresh tokens are held in React memory only, never localStorage/sessionStorage. Reloading the page ends the local session and requires another sign-in. This is less secure than a BFF with HttpOnly cookies; use only over HTTPS and protect the frontend against XSS. The TriSend API must enforce exact CORS origins and rate limits.

See [React-only static hosting](docs/REACT-ONLY.md) for setup, storage limitations and the verification boundary.

## Market-data basis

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

The market collector persists public observations in the repository JSON store and commits through GitHub Actions. Private user data defaults to encrypted browser storage. Owner-only GitHub mode stores only ciphertext on the separate account-data branch of this same repository, never in web assets.

## Signal policy

BUY is intentionally conservative. Each metal is scored independently using recent daily changes, 7/30-observation averages and the distance from the 30-observation high. BUY is suppressed when the latest observation is more than four calendar days old or fewer than ten observations are available. All other cases default to WAIT. The web app independently checks the current India calendar day while open: prior-day or invalid reports show historical prices only, suppress BUY, and withhold current invoice benchmark comparisons. An old bundled report cannot retain a live buying signal during a production-release hold.

These are transparent heuristic signals, not guaranteed predictions or personalised financial advice. The benchmark excludes tax and dealer/making premiums; compare the jeweller's final invoice price before purchase.

## Private account data

Profile, monthly targets and purchases are loaded from the same account JSON. Opening Settings refreshes the stored ledger without discarding an active draft; successful saves display the committed data. Each successful authenticated mutation updates one encrypted JSON envelope and a fresh non-extractable device key in an IndexedDB transaction. Revisions prevent concurrent stale edits; the previous ledger and alert history are encrypted too. Backups exports encrypted JSON with a separately displayed recovery key; keep both securely and separately. Optional shared storage is React-only owner mode using the same public BullionIQ repository's account-data branch, an individually entered fine-grained GitHub token and a generated recovery key. Only encrypted JSON is committed. TriSend remains authentication-only; the separate-repository and Cloudflare adapters are retired from the active browser path. See [GitHub-only account storage](docs/GITHUB-ACCOUNT-STORAGE.md). No shared service is activated by repository CI. Browser storage remains device/origin-specific and same-origin code can access the key; this is not end-to-end encryption or protection against full device/profile compromise. After verified local sign-in, known account-scoped historical cache records are encrypted, read back and then retired; old downloaded copies, unclaimed guest data and CSV exports still require separate protection. Backups can be verified without restoring. See [account encryption](docs/ACCOUNT-ENCRYPTION.md).

## Daily city-price movement

The public report retains yesterday's date-matched city quotes separately for gold and silver. Home and Prices compare the same city, source, purity and unit to the previous India calendar day. Same-day collection retries retain the previous-day baseline. A missing yesterday quote (including on initial rollout), stale current rate, offline snapshot or source change shows “N/A”, not zero. No benchmark substitution or private data is used.

## Production release control

Automatic Azure publication is disabled by design. Pull requests, pushes to main and the 08:00/08:30 IST collection schedule never publish Azure assets. Daily collection still validates, backs up, and commits the two public market JSON files; the live site's bundled prices change only after an explicitly approved release.

For an authorized production release, use the GitHub Actions workflow **BullionIQ CI** on the main branch and explicitly check the boolean **publish_production** input (default false). The full CI certification and existing pre-upload checks must pass. F104 binds manual main approval and the exact certified static artifact digest to the reusable publisher; a verification-only manual run defaults to no publication. See [production readiness](docs/FINAL-READINESS.md). A manual daily collection can also publish only if that same boolean is explicitly approved and a new market commit is persisted. The reusable Azure workflow independently rejects push, PR, schedule, non-main and unapproved invocations. Never select the approval input merely to collect data or test a build.

## Static hosting — not deployed

Build from the repository root with `npm ci && npm run build`. Publish only `apps/web/dist` to Azure Static Web Apps (Free plan), with no API directory and no BullionIQ API host. Configure the exact frontend origin and callback with the existing TriSend service. The included CSP permits only the existing expected TriSend and exact GitHub API origins for external connections; verify it against actual configuration before deployment. See [React-only guide](docs/REACT-ONLY.md).

The daily GitHub Actions public data collector remains separate from the interactive web app. No private alerts are sent when the application is closed; local alerts appear when the user opens it.

## Historical references

F93 removed retired backend source, private-worker code, server-only tests and deployment templates from the active repository. They remain recoverable in [the last pre-cleanup Git snapshot](https://github.com/rajeevp727/BullionIQ/tree/368b0d4933191cd7b7ac6836495ecda6720590b0) for authorized historical recovery. Previous server certification is not certification of browser storage or live production. See [React-only acceptance](docs/REACT-ONLY.md) and the [feature tracker](docs/MVP-FEATURE-TRACKER.md). No paid resources or deployment are implied.

## Android and iOS

Use the same static React application as a home-screen web app on Android and iOS; the Android APK opens the same workspace directly within its own Android activity. See [mobile installation and storage boundaries](docs/MOBILE-APPS.md). No separate API or native data store is required.

### Android screenshot privacy and city collection (F146)

- A capture-capable Android build starts secure and permits screenshots on every unlocked workspace page after a trusted capture handshake. The native biometric/device lock, background, navigation and errors remain protected. Personal monthly targets remain in Portfolio on Android. The installed capture-capable APK receives the new policy from the live web app. Screenshots can contain sensitive personal data; do not share recovery keys or account information.
- The collector attempts direct city quotes for all configured locations with bounded concurrency, retaining independently dated same-city gold and silver quotes on partial outages. Indicative regional fallback is never treated as a comparable direct quote. Exact yesterday history is accepted only when city, dates, units, current quotes and source changes corroborate it. Missing values and ties do not generate synthetic arrows or false extrema.

The initial gzipped JavaScript budget increases from 72 KiB to 73 KiB to accommodate the fail-closed capture handshake and private content gating; total JS and CSS budgets are unchanged.
