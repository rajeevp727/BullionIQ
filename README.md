# BullionIQ

Personal gold and silver buying intelligence for India.

## Current implementation

- React + Vite dashboard in `apps/web`.
- JavaScript worker in `apps/worker`.
- IBJA benchmark rate history provider via India API.
- Independent 24K/999 gold and 999 silver analysis.
- Idempotent observation storage in `data/observations.json`.
- Daily GitHub Actions workflow at 09:00 IST, plus manual dispatch.
- Automated tests for missing, stale and insufficient-history safeguards.

## Market-data basis

The collector uses the India API bullion history endpoint, whose published source is IBJA. Gold 999 is quoted per 10 grams and silver 999 per kilogram; the worker normalises both to INR per gram. These benchmark rates exclude GST and making charges. The API documentation and IBJA source are linked below.

- API documentation: https://api.dharun.dev/docs/bullion
- Source benchmark: https://ibjarates.com/
- API OpenAPI document: https://api.dharun.dev/openapi.json

The provider adapter validates the response envelope and rejects empty/unusable history. The API's response row shape should be verified against a live run before relying on automated collection. If the provider changes its payload, the run fails rather than manufacturing prices.

## Run locally

Requires Node.js 20 or later.

```bash
npm install
npm test
npm run collect
npm run dev
```

Set `ANALYSIS_START_DATE=2026-10-02` to choose the first day to import. Default is 2 October 2026. `BULLION_API_KEY` is optional; it can be supplied as a GitHub Actions secret named `BULLION_API_KEY`.

## Data persistence and scheduled execution

The initial collector persists immutable-by-date observations through an idempotent JSON store at `data/observations.json`. The workflow commits updated observations to `feature/market-data-analysis`. This avoids requiring a paid database for the first iteration, but Git history is not a substitute for a production database if the project later grows to multiple users or higher-frequency pricing.

GitHub scheduled workflows run only when the workflow file exists on the repository's default branch. Therefore the daily schedule will become active only after this branch is reviewed and merged into `main`. Until then, do not assume automatic collection is running. The workflow itself checks out and writes to this feature branch; it does not write to `main`.

## Signal policy

BUY is intentionally conservative. Each metal is scored independently using recent daily changes, 7/30-observation averages and the distance from the 30-observation high. BUY is suppressed when the latest observation is more than four calendar days old or fewer than ten observations are available. All other cases default to WAIT.

These are transparent heuristic signals, not guaranteed predictions or personalised financial advice. The benchmark excludes tax and dealer/making premiums; a real purchase decision should compare the jeweller's final invoice price as well.

## Not yet enabled

- Official IBJA commercial API credentials.
- Retail/jeweller quote capture, GST and making-charge comparison.
- Email notifications (no email is sent by this initial implementation).
- Production database, authentication and hosted deployment.


## Personal MVP scope

See [docs/PERSONAL-MVP-REQUIREMENTS.md](docs/PERSONAL-MVP-REQUIREMENTS.md) for the agreed personal gold-and-silver scope, web/Android PWA, TriSend-backed Google and Microsoft OAuth, email OTP signup/activation, editable profile and notification requirements. TriSend currently has Google/Microsoft OAuth but does not yet expose email OTP endpoints; OTP must be implemented server-side in TriSend before enabling that flow.
