# CTO implementation decisions

**Historical requirements/evidence (pre-F93):** backend-specific instructions, benchmarking and external acceptance no longer describe the active architecture. Use [React-only](REACT-ONLY.md) and [current readiness](FINAL-READINESS.md). Retired server implementation is recoverable from the F92 Git snapshot.

**F88 update:** UnifiedJson is the sole runtime provider. Any Cosmos or split-JSON runtime/configuration below is historical; follow [current deployment](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/JSON-DEPLOYMENT.md) and [offline migration](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-MIGRATION.md). Existing source data stays untouched. Real deployment, migration, durable recovery and billing remain unverified.

## Authentication

- BullionIQ calls TriSend directly over HTTPS. No BullionIQ .NET authentication BFF is used.
- Email OTP expires after 10 minutes; TriSend enforces five verification attempts and at most three requests per email/app in a 15-minute window.
- Google and Microsoft OAuth use TriSend authorization-code + PKCE. The browser exchanges the one-time code directly with TriSend.
- Access and refresh tokens remain memory-only. Reloading the page intentionally requires sign-in again.
- TriSend must register the exact BullionIQ callback URL and exact frontend CORS origin. CORS is not authentication.
- The .NET data API validates each bearer token by calling TriSend `GET /auth/me`; it derives the user ID server-side and never accepts a client-selected partition key.

## Persistence

- Market benchmark history remains in the GitHub Actions JSON pipeline.
- User profile, monthly targets and purchase ledger are stored in one Cosmos document per authenticated user, partitioned by `/userId`.
- Browser-side fallback data is namespaced by authenticated TriSend user ID. The pre-account legacy ledger migrates only once, to the first account that signs in after this change; subsequent accounts never merge that unscoped legacy data. Purchase views refresh when the active account changes.
- Cosmos credentials are server-side only.
- The API attaches to an existing database/container; it deliberately does not provision resources or throughput at startup.
- No cloud resource is provisioned by this repository. Verify free-tier eligibility, throughput and all supporting service costs before deployment.
- Before production, evaluate managed identity, secret storage, CSP/security headers, backup/restore and request limits.

## Product scope

BullionIQ is a personal gold/silver buying-intelligence and accumulation tool, not a trading platform or financial adviser. It must not invent market prices or issue BUY when benchmark data is missing, stale or insufficient.

MVP capabilities:
1. Source-attributed IBJA benchmark history, normalized to INR per gram.
2. Independent gold and silver BUY/WAIT signals with stale/missing-data safeguards.
3. Personal purchase ledger with GST, making charges, landed rate and monthly accumulation targets.
4. Email OTP and Google/Microsoft sign-in through TriSend.
5. Per-user Cosmos persistence for profile, targets and purchases when the API and Cosmos resources are configured.
6. Invoice-to-benchmark comparison using the latest dashboard benchmark, adjusted for recorded purity. The comparison must show the benchmark date and clearly distinguish a benchmark from a retail quote or assay.

Out of scope: subscriptions, payments, trading execution, AI price forecasting, multi-country support, and automatic purchase recommendations beyond the transparent BUY/WAIT heuristic.

## MVP hardening implementation\n\nSee [MVP operations and acceptance](MVP-OPERATIONS-ACCEPTANCE.md) for API deployment smoke checks, two-account Cosmos acceptance, TriSend OTP/OAuth end-to-end steps, market collection retries/monitoring, market-data backup/restore, and production deployment/security verification.\n\n## Deployment and acceptance checklist

- [ ] Configure `VITE_TRISEND_API_URL`, `VITE_TRISEND_APP_ID=bullioniq`, and `VITE_BULLIONIQ_DATA_API_URL`.
- [ ] Configure exact BullionIQ CORS origin and OAuth redirect URI in TriSend.
- [ ] Configure Google/Microsoft provider credentials and callbacks in their consoles.
- [ ] Enable BullionIQ in TriSend email OTP configuration; apply the required database migration and verify email delivery.
- [ ] Provision Cosmos database/container explicitly with partition key `/userId` after cost review.
- [ ] Deploy the API with server-side secrets and exact CORS allow-list.
- [ ] Verify OTP expiry, wrong-code limits, resend throttling and single-use codes.
- [ ] Verify Google and Microsoft PKCE sign-in on the deployed origin.
- [ ] Verify two different accounts cannot read or overwrite each other's Cosmos document.
- [ ] Verify purchase create/update/delete, migration from local storage, logout/login and a second browser/device.
- [ ] Verify the API rejects an entire invalid purchase payload (including duplicate IDs) without silently dropping records, enforces the 1 MiB request-body limit, and passes the API validator unit tests.
- [ ] Verify invoice comparison for 999, 916/22K, 750/18K and missing/stale benchmark data.
- [ ] Verify stale/missing price feeds always suppress BUY.
- [ ] Verify API security headers (CSP, HSTS over HTTPS, nosniff, Referrer-Policy and Permissions-Policy) on the deployed origin.
- [ ] Run automated TriSend identity tests for missing/non-Bearer tokens, invalid JSON, wrong appId/role, missing user ID, upstream 401/5xx, and valid BullionIQ identity.
- [ ] Verify API auth and Cosmos read/write isolation end-to-end using two independent accounts.
- [ ] Verify CSV export/restore and document a backup/restore procedure.
- [ ] Confirm no paid resource is provisioned or billed without explicit cost approval.
