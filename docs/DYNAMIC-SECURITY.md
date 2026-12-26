# Targeted dynamic application security testing (F80–F90)

**F88 update:** UnifiedJson is the sole runtime provider. Any Cosmos or split-JSON runtime/configuration below is historical; follow [current deployment](JSON-DEPLOYMENT.md) and [offline migration](UNIFIED-MIGRATION.md). Existing source data stays untouched. F89 adds three process/durability/recovery groups; F91 uses the same guarded initializer for the empty fixture and verifies pristine account reads and first persisted envelopes; all 16 groups are mandatory. Real deployment, migration, durable-host recovery and billing remain unverified.

**Scope:** a real Kestrel process using loopback HTTP and HTTPS, an ephemeral self-signed certificate, isolated synthetic JSON data and a local mock of the TriSend identity responses. This is not a scan of a live deployment, real TriSend, Cosmos, real email delivery or the end-user browser. No paid scanner, provider API, operator credentials, live data, external targets or service provisioning.

## Run

1. On a Linux development/CI machine with Node 22, .NET 10 SDK, Git and OpenSSL, build the application: `dotnet build apps/api/BullionIQ.Api.csproj --configuration Release`.
2. Run `npm run verify:dynamic-security`. The runner only launches the repository-built Release DLL; accepts no external target, credentials or existing data directory. It starts Kestrel with an allowlisted child environment, separate content and private-storage directories, loopback-only dynamic ports and a one-day local certificate. Node trusts only the fixture cert and never disables TLS verification or follows redirects. The temporary identity HTTP stub is local, available only in this Development fixture.
3. A sanitized JSON report with named groups, pass/fail/not-run and fixed finding codes is emitted. Every group must pass; setup, transport, assertion and cleanup failures fail CI. All temporary files and child processes are cleaned up; no request bodies, raw child logs, identity markers, certificate secrets or private paths are published.
4. CI invokes this gate after the .NET build and existing API tests; `npm test` covers the harness's helper behavior. The source-security gate and package audit remain separately required.

## Mandatory probe groups

- Real HTTPS, strict fixture cert trust and HTTP-to-HTTPS redirect.
- Wire response headers, correlation uniqueness and CORS exposure.
- Exact-origin preflight; deceptive/HTTP/null origins denied CORS permission.
- Anonymous private routes, malformed authorization and duplicates fail closed before provider forwarding.
- Invalid app/role/token, malformed/unavailable identity and redirect rejection.
- Two synthetic accounts, request identity spoofing, cross-account revisions and isolated writes.
- Malformed/unsupported payloads, stale/missing revisions, invalid targets and unsupported methods.
- Body size enforcement and unchanged stored revision after oversized input.
- Account-scoped backup preview/restore and cross-account/stale-revision denial.
- Verified-email opt-in enforcement, separate alert preferences and initial synthetic history; no sending.
- Readiness under synthetic dependency failure/recovery without endpoint details.
- Request-monitoring evidence and sensitive marker redaction, zero unexpected stub calls.
- Cross-runtime Node/.NET account-lock contention, stale revisions and independent ledger/preferences/history commits, account isolation.
- Hard-link and orphan-lock rejection, actual Kestrel and fresh Node process persistence/restart.
- Encrypted unified backup/readback and create-only restore followed by fresh Kestrel verification of both isolated accounts.

## Acceptance limitations

A clean report indicates those targeted synthetic API checks passed on the built commit. It is not a comprehensive DAST tool, load/fuzz test, production TLS/proxy/WAF or browser assessment. Test the deployed endpoints only once an authorized production/staging URL and safe test accounts are established, using the existing deployment and two-account acceptance runbooks. Live provider contracts, actual costs, deployed headers/TLS, configured APK, browser and physical-device verification remain external gates. F81 reconciles them; never certify unexecuted tests.
