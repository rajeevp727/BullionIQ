# GitHub-only account storage — same repository (F106 amendment)

The owner selected the existing BullionIQ repository, no separate repository and no Cloudflare, Cosmos DB or other persistent-storage provider. The data path is [storage/accounts.json](https://github.com/rajeevp727/BullionIQ/blob/account-data/storage/accounts.json) on the **account-data branch**. The isolated branch tree contains only the empty aggregate file (no source, workflow or account records). Main deliberately contains no storage file; source/build security tests reject any storage folder on the application branch. Never merge the data branch into main. The initial file is:

```json
{
  "format": "bullioniq-encrypted-account-store-v1",
  "accounts": {}
}
```

## Security boundary

BullionIQ is currently PUBLIC. A GitHub public file cannot require a read password. Every visitor can download its ciphertext, see commit timing, account count and approximate record sizes, and retain historical copies forever. Application-managed encryption protects the content, not these metadata or public downloads. If keys are compromised, historical ciphertext can be decrypted. This is weaker than private repository storage and not end-to-end encryption. No confidential financial records, credentials or keys have been uploaded. **Public ciphertext and live storage are independently disabled by default.** Use the same repository as private if actual private GitHub reads are required. Do not enable live data on public GitHub until the owner explicitly accepts the public historical-ciphertext risk and reviews branch and credential controls.

## CRUD and configuration (server-only; disabled)

Use the existing TriSend API's `/auth/account-data` GET/PUT route. It validates a signed, active TriSend BullionIQ session and exact origin, derives the opaque HMAC account identifier from user ID, validates the full document, and returns only that account's JSON. No browser GitHub credentials, keys or direct calls. Every successful CRUD mutation writes a fresh AES-256-GCM envelope, with a 96-bit random nonce, 128-bit tag, HKDF-SHA256 derived 256-bit per-account key and separate key version. The aggregate contains only opaque HMAC keys and ciphertext envelopes. Associated data binds repository ID, branch, file, account and key ID. Every update compares both the account revision and current whole-file Git blob SHA, so concurrent changes (including distinct accounts) cannot silently overwrite each other. A lost or malformed acknowledgement requires refresh, not automatic replay. Missing or damaged aggregate blocks creation; unauthorized reads/writes fail closed.

- AccountStore__Enabled=false
- AccountStore__AllowPublicCiphertext=false (must stay false unless the explicit risk decision is recorded)
- AccountStore__RepositoryId: exact verified numeric ID for rajeevp727/BullionIQ
- AccountStore__GitHubToken: dedicated expiring fine-grained credential limited to this repo Contents read/write, metadata read; no workflow or administration permissions. Repo-scoped Contents may also permit source writes; before use require branch rules/restrictions that protect main and any deployment branch. Do not rely on the API code alone to constrain a stolen credential. If free-plan restrictions are insufficient, stop rather than purchase or weaken them.
- AccountStore__PathKey: independent 32-byte random Base64 key, used for opaque account naming; preserve securely.
- AccountStore__ActiveKey: current key ID.
- AccountStore__EncryptionKeys__v1: independent 32-byte random Base64 master key. Keep previous key versions for historical backup and rotation on mutation.

Keep secrets in the existing TriSend host's restricted environment-secret settings and independent password-manager backup. Never use Git, appsettings, Vite variables, issue comments or chat for secrets. Do not change Render configuration or deploy without approval. Verify Render auto-deploy is disabled before merging the backend. TriSend existing session DB is used only for authentication, not BullionIQ data.

The server verifies repository ID, visibility, branch contents and exact file path on every operation. Its only target is `account-data:storage/accounts.json`. Existing collection/publish workflows are confined to main and no workflow is present at the data branch tip. The empty branch was verified without a workflow run; external host settings and branch protection still require verification before activation. Never force-push, merge, reset, or directly edit the data branch's ciphertext.

Only after separate approval and backend configuration: set BullionIQ's existing build variable `BULLIONIQ_SYNC_ORIGIN=https://auth.trisend.rajeevstech.in` and its existing TriSend URL to the same origin. No CSP widening, direct GitHub call, paid service, or local fallback in shared mode. The existing encrypted IndexedDB remains the active local store until then.

## Capacity and recovery

The GitHub Contents API is low-volume storage. Conservative limit: 700,000 UTF-8 bytes per document, at most 1,000,000 bytes for the **entire encoded aggregate**; encryption/Base64 and JSON escaping reduce actual capacity. Never truncate silently; preserve original exports. Concurrent distinct-account writes may conflict and require refresh. Rate limits, credential expiry and outages are unavailable states. Actual quotas, growth, latency, plan and physical-device tests remain unverified.

Before activation, export and verify each device's encrypted account JSON/key separately. Reconcile divergent copies explicitly, never delete original device data. Verify dedicated test accounts, all CRUD, conflict, session revocation, lost acknowledgement, key rotation, and same-account recovery. Git history retains encrypted prior aggregate revisions, but repository administrators or force-pushes can delete/roll back records; no immutable backup or secure-erasure claim. Restore only an owner-approved same-account document with a separately verified recovery key, submitting a new authenticated revision; never directly replace ciphertext with an old blob. Keep old keys until historical recovery requirements are verified.

The revised TriSend backend is in draft PR #12; merging remains gated on Render and branch protections. All tests are synthetic; no real data, real storage key/token, new repository, external resource or deployment has been performed.
