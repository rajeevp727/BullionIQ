# GitHub-only storage boundary — React-only F106 correction

The owner requires React JS only for BullionIQ, no separate repository, no new API or storage provider, no paid resources or deployment. Existing TriSend login is unchanged. The Node market collector remains unchanged.

The same repository contains [storage/accounts.json](https://github.com/rajeevp727/BullionIQ/blob/account-data/storage/accounts.json) on the isolated **account-data branch**. It holds an empty template only:

```json
{
  "format": "bullioniq-encrypted-account-store-v1",
  "accounts": {}
}
```

Never merge this data branch into main or package storage files into a web/Android artifact. CI rejects such paths. No account data, token or key has been uploaded.

## What is implemented

Authenticated account CRUD continues to update the local AES-256-GCM encrypted JSON envelope in IndexedDB (including purchases, preferences, alerts and backups). The browser uses non-extractable device keys, revision checks and atomic transactions. Existing encrypted backup export, verification and import enable owner-controlled recovery; retain the recovery key separately. Never publish an unencrypted export or recovery key. No existing account records are deleted or migrated by this correction.

The compiled React app does not call any new account API or GitHub Contents endpoint. A nonempty retired shared sync origin is a build error. Historical shared client and worker test fixtures are not active app services. TriSend PR #12 was closed without merging; no new .NET backend is required.

## Security limitation and future decision

The repository is public. GitHub cannot password-protect individual public files. AES-GCM protects content with a secret key, not the visibility of ciphertext, history, sizes or commit metadata. A compromised key could expose old revisions indefinitely; Git history is not secure erasure. Repository write access is distinct from encryption. Never embed a reusable GitHub token or encryption key in React, Vite variables, Git, or static artifacts.

Automatic shared GitHub CRUD is **not enabled**. A browser-only owner-session credential could authorize GitHub writes but would be exposed to browser code and may permit source changes; do not implement or activate it without an explicit owner decision and verification of permissions and branch controls. A trusted server would change the architecture and is not approved. Until then use the existing encrypted device-local CRUD and private encrypted backup transfers, and keep the public template empty. Cross-device live sync remains unverified and is not claimed here.

Normal source merges and scheduled market collection must not deploy application code; retain the existing release gates.
