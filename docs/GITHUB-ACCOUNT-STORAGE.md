# Same-repository encrypted account storage (F107)

The owner selected personal React-only mode: use the existing public
`rajeevp727/BullionIQ` repository, no separate private repository, no additional
.NET/JavaScript hosted API, no external storage service or paid infrastructure.
TriSend is used only for the existing sign-in, not for account-data CRUD.

## Initialize and connect

The application uses the dedicated **account-data** branch of the same repository.
It requires the exact public, nonpersonal `account-store.json` marker from the
source branch. No account records should ever be committed to main or bundled
with static web assets. The branch is data-only after initialization; no
deployment is authorized by a data commit.

1. Verify the GitHub repository ID is 1474693665 and owner ID is 41622249.
   Initialize the branch with the marker only (no real private data). Do not
   configure Pages or any publication from the data branch.
2. In GitHub token settings, create an expiring fine-grained personal access
   token for **only** BullionIQ, with Contents read/write and Metadata read.
   Do not grant Workflows, other repositories, administration or other rights.
   Where supported, restrict changes to main and other source branches using
   repository rules with no token bypass. The browser cannot independently
   attest token scope or branch protection. Never use a classic PAT.
3. Sign in via TriSend, export any device-local records and separately save
   their backup key. Open Settings > GitHub account storage.
4. For the first device, select Create a new shared account and generate a
   new random 256-bit repository recovery key. Save the key securely outside
   the repository, re-enter the saved copy, then explicitly confirm creation.
   Reconnect mode hides creation. If a first write was interrupted, reconnect
   with the saved key to check for a committed file before starting over.
   A wrong key produces a different opaque filename; never select Create
   simply because reconnect failed.
5. On another device, sign in as the same TriSend account, enter the same
   recovery key and its own short-lived PAT, and select Connect existing
   account. Existing local records are not overwritten or silently merged.
   Back up divergent ledgers and explicitly restore only after reviewing.
6. Reconnect after reload or sign-out. The only persisted mode preference is a
   nonsecret account-scoped reconnect flag. A failed initial identity check,
   key check or local encryption leaves device-only editing available. For a
   new account the flag is saved just before the first upload. If the upload
   fails or its result is unclear, reconnect with the saved key to check it.
   Existing shared accounts stay locked on failed reconnect attempts. A previously connected device does
   not silently switch to local writes. Explicit device-only mode is separate
   and does not copy the shared ledger; export the shared backup first.

Never enter the token or recovery key into chat, Vite env variables, Git,
logs, issues, build configuration, or CI. Use only the trusted HTTPS site
or its app on a trusted device. Revoke lost or expired tokens through GitHub.

## Security boundary

One account is one opaque HKDF/HMAC-named ciphertext JSON file
(`accounts/<64 hex characters>.json`). A high-entropy recovery secret derives
separate non-extractable HMAC and AES-256-GCM keys per TriSend account. A fresh
96-bit nonce and authenticated repository/branch/path context protect the entire
account document, including identity, ledger, prior revision and alert history.
No plaintext identity, key, token or private ledger appears in the remote
envelope. The token is held in the active browser closure; it is never stored
by BullionIQ or sent to TriSend. The recovery secret is not sent to GitHub.
Both credentials are cleared from the input fields after submission.

Only the verified repository owner may connect. Direct requests are restricted
to the exact GitHub API origin, repository, fixed branch and derived account
path, use HTTPS without redirects, and omit ambient cookies. The GitHub blob
SHA is verified and used for compare-and-set; each successful changed document
is encrypted with a new nonce and a committed revision is read back before
the UI reports success. Reads do not write; stale concurrent edits, missing
files, damaged ciphertext, unauthorized tokens, oversized data and uncertain
write acknowledgements fail closed. No automatic write replay or local fallback.

This is **owner-only**, not public multi-user authorization. A fine-grained
token with Contents write can modify other files in the repository, not only
one folder or branch. A compromised browser, extension, device, frontend,
GitHub account or credential can expose the token or decrypted data. Public
ciphertext and historical revisions are permanently accessible, with file
sizes, timing and commit author metadata visible; deletion of a purchase is
not erasure from Git history. GitHub administrators may remove or roll back
data; authentication detects tampering, not all valid historical rollback.
Losing the recovery key can make data unrecoverable. Encryption does not protect
against weak manually chosen keys; always use the generated random key.

The conservative document limit is 700,000 UTF-8 bytes, envelope maximum
1,000,000 bytes. Storage and rate limits, remote latency, GitHub plan conditions,
real HTTPS CORS and physical-device behavior require live acceptance before
relying on this as the only copy. Keep independently encrypted portable backups.

## Verification and release

Repository tests use synthetic accounts, ephemeral random recovery keys and a
mock GitHub API. They exercise two clients, CRUD, malformed files, wrong
accounts and keys, concurrent writes, uncertain acknowledgement and signout.
CI must not receive actual account tokens or upload real account data. No
deployment, real migration or token provisioning is authorized by this change.
The earlier separate-repository TriSend shared integration is retired from
the active web application; the compatibility fixture contains no credentials.
Do not enable the obsolete TriSend account-data storage configuration.
