# GitHub-only private account storage (F106)

The owner selected GitHub, not Cloudflare, Cosmos DB, Supabase or a new storage provider. The public BullionIQ code repository and the public TriSend source repository must **never contain account records, credentials or key material**. The existing TriSend API is the only trusted write intermediary. The browser, APK and installable iOS web app never receive a GitHub token or encryption key. Existing encrypted IndexedDB remains the local-only mode until explicitly enabled; shared mode never falls back silently.

## Separate private repository and disabled-by-default configuration

Proposed dedicated repository: `rajeevp727/BullionIQ-Private-Data`, private, non-fork, default branch main. Create only using GitHub Free, initialize main with the public-format marker `storage.json` containing exactly `{"format":"trisend-private-account-store-v1"}` (no personal data). Verify repository numeric ID, visibility and absence of deployment/workflow automation. No application code belongs there. Do not enable Pages, Actions, public access, paid storage or other integrations. The connector cannot create repositories; authenticated creation and verification are external acceptance steps.

TriSend server-only config (keep disabled until all acceptance checks):
- AccountStore__Enabled=false (default)
- AccountStore__RepositoryId: verified numeric private repository ID
- AccountStore__GitHubToken: dedicated fine-grained, expiring credential restricted to the private repository with Contents read/write and metadata read; no source repo or workflow permissions
- AccountStore__PathKey: independent random 256-bit Base64 HMAC key; retain securely to recover existing opaque paths
- AccountStore__ActiveKey: key version ID
- AccountStore__EncryptionKeys__v1: independent random 256-bit Base64 master key. Retain old key versions securely for encrypted Git history and gradual rotation on successful mutations.

Do not put any secret in Git, Vite variables, issue comments, CI output, appsettings or chat. Use the existing host's restricted environment-secret settings, backed up independently in an approved password manager. Do not change Render configuration or deploy without approval. Verify external automatic deployment settings before merging the backend. The API is scoped to verified active TriSend BullionIQ sessions and the exact current SWA origin. The existing session store is used for authentication only, not BullionIQ data.

After separately approved activation, set BullionIQ's existing build variable `BULLIONIQ_SYNC_ORIGIN=https://auth.trisend.rajeevstech.in` and the same TriSend API URL. No CSP expansion, no cloudflare origin, no browser GitHub REST call. The exact endpoint is `/auth/account-data`, with GET returning revision/document and PUT requiring expectedRevision/document. Never configure a fake endpoint or enable the browser ahead of the backend. Test with dedicated accounts before real migration.

## Security and operations

Each account is one opaque HMAC-named ciphertext JSON file under accounts/. A fresh random 96-bit nonce, 128-bit tag and HKDF-derived AES-256-GCM key protect the full document and logical revision. The context binds repository identity, path and version; a stored blob SHA is verified and used in GitHub compare-and-set. Each mutation validates account ownership, schema, key access and prior revision before replacing ciphertext. Missing previously committed files block recreation and require recovery. GET does not create commits; each successful mutation creates a Git commit of ciphertext only. GitHub-hosted history is retained but is not immutable against repository administrators; a malicious administrator can roll back history or alter visibility. Server secrets and private repository access remain critical.

The GitHub Contents API is not a high-volume database. The conservative limit is 700,000 UTF-8 bytes for the entire account document and at most 1,000,000 bytes for the encoded file; escaping/encoding overhead may reduce effective capacity. No silent truncation or automatic write replay. A lost write acknowledgement is uncertain: refresh to determine whether it committed. GitHub rate limits, outage, credential expiry, access change or corrupted data fail closed. Actual quota, storage growth, latency and retention are unverified. Store no account data if plan or visibility cannot be verified. Review the current API limits from GitHub documentation before live activation; no paid upgrade.

## Recovery and rollback

Before activation, export all device account JSON (encrypted backup plus separate recovery key). Existing shared account wins only if it is verified; review divergent device backups and use explicit same-account restore. Never delete original records. Test with two independent dedicated accounts and multiple platforms; create/update/delete, stale revisions, interruption/refresh, token revocation, key-version rotation and portable restore. For historical Git recovery, obtain the prior ciphertext from authorized private Git history, verify key and same account, recover in an isolated offline environment, then submit a new revision through the authenticated API. Do not force-push or reset the private repo, delete history, edit encrypted files or restore an old blob directly into main. Keep the previous device export until recovery is proven. Production activation and physical-device tests are separate approval gates.

No private repository creation, actual account data, actual key/token provisioning, live request or deployment is part of repository CI. Backend code and tests are in TriSend PR #12; never assume it is deployed because frontend checks pass.
