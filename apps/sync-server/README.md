# BullionIQ shared private account JSON (F99)

The existing static React app on Azure remains the only UI, including Android/iOS. The serverless JavaScript Worker exposes GET/PUT /v1/account, authenticates each request using the existing TriSend /auth/me endpoint, derives the account key on the server and checks BullionIQ app ID and role. No new TriSend auth endpoint, no Cosmos DB, no .NET API, no browser database credential.

## Persistence and concurrency

One logical JSON document includes account ID, ledger (purchases, profile, targets), prior ledger backup and alert preferences/history. D1 stores a revision head plus bounded text parts because individual D1 rows have a 2 MB limit. Every successful write performs a compare-and-set and a single transactional batch to replace the entire logical document. Obsolete parts are removed only in that same committed transaction. A stale write fails with 409; the client refreshes before retrying and does not report a local-only save. Corrupt or incomplete records fail closed. Accounts cannot choose another account ID. The initial local JSON seeds a missing shared record only; never overwrite an existing shared record automatically. Original device JSON remains available through Settings → Export previous device-local data. Multiple divergent device backups require explicit user review/import rather than a blind merge.

Client refreshes shared state every 30 seconds while signed in and on focus; a successful mutation is immediately reflected in its originating device. This is polling, not instantaneous cross-device push. The existing provider refresh route is reused on an expired access token. The private account is not cached in public GitHub or SWA. No offline writes in shared mode. Local mode remains unchanged until an exact verified sync origin is configured. Large documents are chunked transactionally; actual Cloudflare free CPU/request limits may reject very large accounts. Preserve/export original data in that case, do not silently truncate.

## Configure a separate free Cloudflare service (not performed by CI)

1. Use the existing/new Cloudflare account on **Workers Free**, never upgrade to Paid or enable paid add-ons. Confirm current quota and account plan in the dashboard. Create the D1 database `bullioniq-private-accounts`. The one-time creation and named Worker must be explicitly verified.
2. From this directory, with a locally authenticated Wrangler CLI, create only the free database, then replace the public database ID placeholder in a deployment-only config copy. Run `npx wrangler d1 migrations apply bullioniq-private-accounts --remote` only on that new database, and `npx wrangler deploy` after validating the free plan. Never put API tokens or credentials in Git. Verify the actual Worker URL, the exact origin allowlist, and unauthorized requests being rejected.
3. Provision the Worker-only BULLIONIQ_ENCRYPTION_KEYRING secret before launching: see [F102 account encryption and rotation](../../docs/ACCOUNT-ENCRYPTION.md). Requests fail closed without it. Never place keys in the browser or D1.
4. Set the repository variable `BULLIONIQ_SYNC_ORIGIN` to the verified HTTPS Worker origin (not a secret), e.g. the actual generated *.workers.dev hostname. Existing Azure build adds that single origin to its connection policy. Do not set an invented URL. Deploy the existing Azure Free site through its approved CI flow after provider health and smoke tests.
5. Test with a dedicated TriSend account, two platform sessions, create/edit/delete and stale concurrency, sign-out, data recovery, refresh propagation and usage quota. Actual OTP delivery and Cloudflare provisioning are external acceptance gates.

Keep account documents out of Git/public data. D1 Free quota exhaustion fails requests instead of requiring paid overage; confirm the account is actually Free. Provider migrations must not touch existing TriSend databases. Cloudflare Worker and D1 are not yet registered or deployed by this repository change.

## Tests

`node --test scripts/sync-server.test.mjs` (from repo root) uses real SQLite transactions and the same SQL adapter shape, synthetic TriSend identity and two independent client sessions. No actual Cloudflare deployment or live auth test is implied.
