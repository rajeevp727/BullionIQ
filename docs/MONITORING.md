# BullionIQ monitoring runbook

**Historical requirements/evidence (pre-F93):** backend-specific instructions, benchmarking and external acceptance no longer describe the active architecture. Use [React-only](REACT-ONLY.md) and [current readiness](FINAL-READINESS.md). Retired server implementation is recoverable from the F92 Git snapshot.

**F88 update:** UnifiedJson is the sole runtime provider. Any Cosmos or split-JSON runtime/configuration below is historical; follow [current deployment](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/JSON-DEPLOYMENT.md) and [offline migration](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-MIGRATION.md). Existing source data stays untouched. Real deployment, migration, durable recovery and billing remain unverified.

## API

Use the default structured JSON console output. No telemetry backend or paid service is required.
Every application request has a new server-generated 32-character GUID correlation ID in
`X-Correlation-ID` (exposed to allowed frontend origins). It intentionally ignores caller-supplied
correlation IDs; the value is not an identity, session token or distributed-trace guarantee.

- Event ID 7701 (`ApiRequest`): correlation ID, known HTTP method (otherwise OTHER), selected route
  template (otherwise unmatched), status code, outcome and elapsed milliseconds. HTTP 4xx are warnings,
  5xx are errors, and client cancellation is classified as 499 in logs only. An unexpected failure
  before the response starts produces a generic 500 problem body containing the same correlation ID;
  if it has started, the connection is aborted instead of emitting a second body. No automatic replay.
- Event ID 7702 (`DependencyReadiness`): only storage/TriSend readiness booleans and correlation ID.
  `GET /health` is liveness; `GET /health/ready` checks storage (including private JSON
  alert-preference storage, when applicable) and TriSend health in parallel with a 3-second budget
  per dependency. Readiness reports available/unavailable and returns 503 on dependency failure.
  It does not prove live OTP/OAuth, email receipt, every account record, worker freshness or durable recovery.
- By default the Microsoft.AspNetCore and System.Net.Http.HttpClient logging categories are suppressed
  to avoid framework request URLs, bind failures, upstream addresses and exception details. This reduces
  framework-level diagnostic depth; use the safe application events for normal operation.
  Do not enable raw request, body, header or exception logging in production. Startup/runtime crashes,
  hosting proxy logs, SDK diagnostics, platform logs and external traces are not sanitized by this middleware.
  Verify the deployed logging pipeline and access restrictions separately.

If 5xx persist, record the correlation ID, UTC time, static route and status from the incident.
Check readiness and the relevant configured service or private volume using authorized operator access.
Do not paste request bodies, user data, credentials or private paths into incidents. For uncertain writes,
reload/reconcile state rather than automatically resubmitting. Check liveness separately from readiness.
An authenticated test account is required to verify the real identity contract.

## Market/alert worker

Each invocation generates its own UUID run ID and emits one JSON event per line.
Events cover start, late collection, completion, degraded data, alert aggregate/uncertain counts and
failure. Failure reports only the fixed stage and elapsed time, has exit status 1, and does not print
the raw exception or its cause. Stages: configuration, market_provider, observation_storage,
report_analysis, report_storage, alert_processing, workflow_summary.

The generated public observation/report artifacts remain the market-data source of truth.
The worker can complete with degraded market data; BUY remains suppressed. An uncertain send is not
automatically retried; use the existing durable claims and operator reconciliation process.
The public GitHub collection is still barred from processing private alerts. Keep private worker
logs on the private host; even aggregate counts should not be publicly exposed.

Compare collection startedAt/targetAt and generated report freshness; the configured primary
08:00 IST and conditional 08:30 IST recovery are preserved, but hosted scheduling is best-effort.
A failed or missing run, persistent degradation, or unexpected delay must be investigated.

## Verification and production gates

CI exercises synthetic failures, correlation, security headers, readiness, process exit and absence of
sensitive exception text. Browser tests deferred by owner. No production monitoring service configured.
Before production certification, verify HTTPS proxy/header forwarding, actual startup/error log hygiene,
log retention and access, bounded ingestion/rotation, readiness polling appropriate to free-tier limits,
operator alerting (without real email sends until verified consent and connector configuration),
worker timing/freshness and a scoped synthetic outage/recovery. Review SAST/DAST and cost evidence
separately. This change does not guarantee zero monthly operating cost or full end-to-end tracing.
