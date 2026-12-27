# BullionIQ MVP operations and acceptance

**Historical requirements/evidence (pre-F93):** backend-specific instructions, benchmarking and external acceptance no longer describe the active architecture. Use [React-only](REACT-ONLY.md) and [current readiness](FINAL-READINESS.md). Retired server implementation is recoverable from the F92 Git snapshot.

**F88 update:** UnifiedJson is the sole runtime provider. Any Cosmos or split-JSON runtime/configuration below is historical; follow [current deployment](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/JSON-DEPLOYMENT.md) and [offline migration](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-MIGRATION.md). Existing source data stays untouched. Real deployment, migration, durable recovery and billing remain unverified.

This document closes the implementation-side work for the six MVP hardening areas. A checklist item requiring deployed credentials or infrastructure is deliberately marked as an operator acceptance step; a code change cannot prove a live service works.

## 1. API endpoint integration and deployment smoke test

Run against a deployed HTTPS API:

```bash
BULLIONIQ_API_URL=https://api.example.com node scripts/deployment-smoke.mjs
```

The script checks liveness, readiness, required response security headers, HSTS over HTTPS and that anonymous data access returns 401. For a read-only two-account check, provide two dedicated test-account access tokens:

```bash
BULLIONIQ_API_URL=https://api.example.com \
BULLIONIQ_USER_A_TOKEN=... \
BULLIONIQ_USER_B_TOKEN=... \
node scripts/deployment-smoke.mjs
```

It verifies both tokens resolve to distinct user IDs and can read their own data. It does not mutate data and does not replace an emulator-backed write/read test. Never use production user tokens in CI or logs.

## 2. Cosmos DB isolation acceptance

- [ ] Start the Cosmos DB Emulator or a dedicated development account.
- [ ] Create database `BullionIQ` and container `UserData` with partition key path `/userId`.
- [ ] Configure the API with development-only credentials.
- [ ] Sign in as two separate BullionIQ test accounts.
- [ ] Save distinct profile/target/purchase values for each account.
- [ ] Read both accounts back and verify each receives only its own document.
- [ ] Attempt a request with account A's token after changing the browser's account to B; the API must still resolve identity server-side from the token and return A's document only; switching the browser's displayed account cannot authorize data from B.
- [ ] Repeat after sign-out/sign-in and in a second browser profile.

The API's unit tests verify partition-key derivation. The deployment smoke script verifies distinct identities on reads. The checklist above is the remaining real Cosmos CRUD acceptance; no live Cosmos resource is provisioned by this repository.

## 3. Authentication end-to-end acceptance

TriSend is the authentication authority. On the deployed BullionIQ origin verify:

- [ ] Email OTP request, delivery, correct-code verification and single-use behavior.
- [ ] Expired OTP rejection (10-minute expiry), five-attempt limit and resend throttling (three requests per email/app per 15 minutes).
- [ ] Google authorization-code + PKCE callback and successful return to BullionIQ.
- [ ] Microsoft authorization-code + PKCE callback and successful return to BullionIQ.
- [ ] Reload clears the in-memory session; sign-in is required again.
- [ ] Logout clears the local session; expired/invalid/upstream-unavailable tokens cannot access the data API.
- [ ] TriSend's `GET /auth/me` returns the exact `appId=bullioniq`, `role=BullionIQ` and stable user ID expected by the API.

Do not paste production tokens into issue comments, PRs or CI logs. Google/Microsoft provider console configuration, email delivery and real OTP receipt require deployed provider credentials and a human-operated test account.

## 4. Market collector reliability and monitoring

The daily workflow runs the worker tests and production build before collection. Collection retries transient provider failures with bounded backoff and fails the workflow if the provider remains unavailable or the resulting report is invalid. Review the daily workflow run and its generated summary; a failed collection must not be interpreted as a zero price or BUY signal.

- [ ] Confirm the primary scheduled collection targets 08:00 Asia/Kolkata and the 08:30 recovery slot runs only when same-day completion evidence is missing; review actual start/delay rather than assuming GitHub guarantees timing.
- [ ] Confirm a successful run updates observations/report and uploads a dated backup artifact.
- [ ] Confirm a failed provider request is visible as a failed workflow, not silently accepted.
- [ ] Confirm stale or insufficient observations suppress BUY independently for each metal.
- [ ] Configure GitHub Actions notifications for failed scheduled runs in repository settings.

## 5. Market-data backup and restore

The scheduled workflow retains dated GitHub Actions artifacts containing `observations.json` and `report.json`. Download an artifact and extract it into a directory containing those two files.

First validate without changing the working tree:

```bash
node scripts/restore-market-data.mjs ./bullioniq-market-backup
```

Apply only after reviewing the dry-run summary:

```bash
node scripts/restore-market-data.mjs ./bullioniq-market-backup --apply
```

This restores the public market observation/report files only. It is not a backup of user purchase data.

### Cosmos user-data backup

Before production, enable and verify Cosmos DB continuous backup / point-in-time restore for the account and region, and document the account-specific restore workflow. Perform a restore into a separate account/container and verify user documents and partition keys before switching application configuration. Cosmos backup retention, restore capabilities and cost depend on the selected account configuration; do not assume they are free or enabled. No Azure backup policy is provisioned by this repository.

## 6. Production deployment and security verification

- [ ] Deploy the API and frontend only after explicit cost approval and infrastructure provisioning.
- [ ] Configure TriSend base URL, exact CORS origins, OAuth redirect URIs and provider credentials.
- [ ] Store Cosmos credentials in a server-side secret store; never expose them in Vite variables.
- [ ] Confirm the container partition key is `/userId` and the API attaches to the existing container without creating resources.
- [ ] Run `scripts/deployment-smoke.mjs` against the deployed HTTPS origin.
- [ ] Verify HTTPS redirect, HSTS, CSP, nosniff, Referrer-Policy and Permissions-Policy from the actual response.
- [ ] Verify readiness fails when the API cannot connect to Cosmos during startup.
- [ ] Configure monitoring/alerts for API 5xx, readiness failures, TriSend validation failures and scheduled collector failures.
- [ ] Verify backup/restore in a non-production environment.
- [ ] Confirm monthly cost budgets and alerts before enabling paid services.

## Acceptance boundary

See [final readiness and external production acceptance](FINAL-READINESS.md) for the current reconciled blockers, including the JSON-first path and conditional Cosmos checks.

Code and automated checks can validate request policy, identity parsing, input validation, collector behavior, backup-file integrity and smoke-test logic. They cannot prove provider credentials, OTP delivery, OAuth consent, real Cosmos partition isolation, hosting headers, backup restoration or actual billing until those services are configured and tested in a deployed environment.
