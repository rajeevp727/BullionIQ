# F82 — ₹0 hosting deployment preparation

**Prepared, not deployed.** No provisioning, DNS change, live email, OAuth change or production certification is authorized by this runbook. The operator must choose a profile and confirm that the actual plans do not permit paid overage. No provider/account is independently verified. ₹0 *incremental hosting subscription* is not the same as ₹0 operating cost: electricity, connectivity, domain renewal, shared account allocation, backup media, TriSend, quotas and taxes must be reviewed under [F78](ZERO-COST-VERIFICATION.md).

## Choose the deployment profile

| Component | Existing host (recommended for full data features) | Cloud-only staging (limited) |
|---|---|---|
| React production build | Existing Ubuntu host, HTTPS static server | Azure Static Web Apps Free; or Vercel Hobby if eligible for personal/noncommercial use |
| .NET 10 API | One process on existing host, HTTPS through a reviewed edge or direct TLS | Render Free, subject to cold starts and shared free hours |
| Private persistence | One service-owned durable private JSON directory; separate encrypted backup | Existing eligible Cosmos DB account, provisioned throughput only; no local JSON on ephemeral disk |
| Alert worker | Single private host job, simulation only | Disabled; public market collection only |
| Market history | Existing public collection pipeline; publish public data with each release, or approved static-file refresh | Existing public pipeline and approved rebuild/publish |
| Production boundary | Full JSON feature path, subject to actual live acceptance | **F83/F84 prepared:** account backup, preferences, history, claims and offline migration/recovery; live parity, actual recovery and private worker deployment unverified |

No free-tier escalation, paid disks, paid always-on hosts, paid database tiers, automatic upgrades, or paid usage are authorized. Review provider pricing/limits and account billing controls immediately before use:

- [Render Free](https://render.com/docs/free): 750 free instance hours per workspace per month, inactivity spin-down and ephemeral filesystem; no free persistent disk. It is not a suitable JSON host.
- [Azure Cosmos DB free tier](https://learn.microsoft.com/en-us/azure/cosmos-db/free-tier): eligible provisioned account up to 1,000 RU/s and 25 GB included; excess and other services may incur charges. Verify existing account was created with free tier, shared throughput and no billable extras. Do not create/modify throughput or assume serverless is included. If hard ₹0 overage prevention cannot be demonstrated, do not use this profile.
- [Azure Static Web Apps quotas](https://learn.microsoft.com/en-us/azure/static-web-apps/quotas): check Free limits including 100 GB bandwidth/month and 250 MB per environment.
- [Vercel Hobby](https://vercel.com/docs/plans/hobby): personal/noncommercial eligibility and quotas must be checked.
- [Azure App Service plans](https://learn.microsoft.com/en-us/azure/app-service/overview-hosting-plans): Free/Shared tiers are for development/test rather than production workloads; do not treat these as a fully supported production API host.
- [GitHub Actions billing](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions): private repository minutes/artifact storage share the account allowance; check actual usage and enforce no paid overage.

If an existing host is selected, cost and availability depend on whether it remains awake, online and patched. Do not open router ports or expose local services until the ingress security design is reviewed. A private-access HTTPS solution or existing approved domain/reverse proxy can be evaluated; do not purchase a domain or adjust DNS without approval. No 24/7 or uptime SLA is promised.

## Non-secret plan preflight

From the repository root, generate a private local configuration plan outside the checkout:

```sh
umask 077
node scripts/deployment-plan.mjs --template > /absolute/private/path/deployment-plan.json
node scripts/deployment-plan.mjs /absolute/private/path/deployment-plan.json
```

The directory must already exist. Populate only the following non-secret fields after review; never store credentials here. The template starts blocked.

| Field | Existing-host JSON | Cloud Cosmos staging |
|---|---|---|
| mode | existing-host-json | cloud-cosmos-staging |
| webOrigin, apiOrigin, identityOrigin | Actual exact HTTPS origins (no trailing slash/path) | Same requirement |
| storageProvider | Json | Cosmos |
| durablePrivateVolume | true (observed and backed up) | false (no private local storage) |
| apiInstances | 1 | 1 |
| privateWorkerInstances | 1 | 0 |
| alertsMode | simulation | disabled |
| monthlyHostingCeilingPaise | 0 | 0 |
| paidOveragePrevented, providerTermsReviewed | true only with operator-reviewed evidence | true only with operator-reviewed evidence |

The checker validates a plan, not actual configuration, reachability, provider statements or storage. Never set an attestation true to work around a blocker. A structurally acceptable result is either configuration_complete_not_deployed or staging_plan_only, never production-certified. All outputs preserve unresolved live and actual-cost gates. The checker performs no network requests and prints only codes, never origin or secret values. The separate F78 procedure verifies the structure of privately reviewed cost evidence.

## Build and configuration handoff

Use a reviewed main commit, .NET 10 SDK, Node 22 (CI baseline), and a clean checkout. Build under a controlled account using only public frontend origins. Set the three variables according to the approved plan:

```sh
npm ci
npm test
dotnet test apps/api/tests/BullionIQ.Api.Tests.csproj --configuration Release
# Export VITE_TRISEND_API_URL, VITE_BULLIONIQ_DATA_API_URL and VITE_TRISEND_APP_ID=bullioniq first.
npm run build
dotnet publish apps/api/BullionIQ.Api.csproj --configuration Release --output /absolute/release/path/api
```

The static output is apps/web/dist. Deploy that, not Vite's development server. The API output is a framework-dependent .NET 10 release; run the published BullionIQ.Api.dll with the ASP.NET Core 10 runtime. Store each immutable release by commit SHA outside private storage, retain the last known-good release and use separate paths for web content, API content, public market data and private data. Never copy private files into web artifacts or publish secret values through Vite.

### Existing-host configuration (after operator approval)

- Create a dedicated unprivileged API/worker service identity and a durable private directory outside any repository, release, content or web root. Use mode 0700/0600, same service identity for API and private worker, one API process; verify parent directories, volume and backup. Set Storage__Provider=Json, Storage__JsonDirectory to the verified absolute private root, TriSend__BaseUrl to the exact identity origin, Cors__AllowedOrigins__0 to the exact web origin. Set ASPNETCORE_ENVIRONMENT=Production. Do not switch from an existing Cosmos database without a migration and reconciliation plan.
- Supervise the published API with the host's service manager. Use direct Kestrel TLS with an authorized certificate or loopback behind an explicitly trusted HTTPS proxy. The current API calls UseHttpsRedirection and emits security headers based on Request.IsHttps; the deployed TLS termination/forwarded-header path must be implemented and verified before launch. Never blindly trust arbitrary forwarded headers or expose plaintext API listeners publicly. See [ASP.NET Core proxy guidance](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/proxy-load-balancer).
- Serve the static build with SPA fallback for client routes but not missing asset/data files; restrict CSP to the actual web, identity and API origins. Verify security headers, TLS, CORS and no public/private caching mix-up with existing smoke checks. Configure TriSend approved exact frontend origins/redirects and required app/role; no demo authentication in production.
- Use one private host service/timer targeting 02:30 UTC (08:00 IST), separate from the public GitHub collector. Schedule only after storage and worker simulation validation. Follow [JSON deployment](JSON-DEPLOYMENT.md) for BULLION_ALERTS_ENABLED=true, BULLION_ALERT_SIMULATE=true, BULLION_ALERT_EMAIL_ENABLED=false and private preference/history paths. Ensure the worker's public market output is in its dedicated writable working checkout, not a deployed immutable release or private data. Refresh static market files by reviewed release or atomic public-only publication. Allow no concurrent private worker, no private files in public workflows, and no actual email. Check actual starts, completion and recovery when host was off; a timer is not a guaranteed 08:00 SLA.
- Rehearse encrypted off-volume backup and restore into an isolated new root. Preserve delivery claims/consent and keep keys separate. Do not put production identities or backups in CI.

### Cloud staging configuration (after operator approval)

- Only use an existing eligible, verified free Cosmos DB provisioned account with existing BullionIQ/UserData container and /userId partition key. Keep server-only Cosmos__Endpoint and Cosmos__Key in provider secret configuration; configure Cosmos__DatabaseId=BullionIQ, Cosmos__ContainerId=UserData, Storage__Provider=Cosmos, TriSend__BaseUrl and Cors__AllowedOrigins__0. API startup reads, but does not create, container resources.
- Preflight the API hosting plan, runtime/build availability and HTTPS trusted-proxy behavior before deploying. A free Render instance has no durable filesystem; never point a JSON adapter at it. Use the static host with the built web artifacts, exact routes/origins and reviewed CSP. Select Free explicitly only where provider controls prevent paid usage. No automatic keep-alive traffic, paid plan upgrade or extra services.
- Private alert worker and delivery remain disabled. F83 adds account-level backup, preference, history and claim persistence; stage only synthetic accounts and test those paths with actual approved Cosmos configuration. Do not migrate real JSON data. F84 provides an [offline migration and recovery runbook](COSMOS-MIGRATION-RECOVERY.md), encrypted capsules, a create-only rehearsal and persisted email recovery holds. F85 adds a [private transfer adapter](COSMOS-TRANSFER.md) but no live execution. Before full production, verify live feature parity, independently captured complete export/import and actual recovery, migration/reconciliation, quota, consistency, partition isolation, worker hosting and cost. The [inactive private Cosmos worker template](COSMOS-SETUP.md#private-cosmos-alert-worker-inactive) is separate from both activated profiles.

## Release checklist (not completed by preparation)

1. Select profile; confirm actual account limits, zero paid-overage policy, private storage and backup availability. Collect F78 evidence. If any maximum spend is unknown or nonzero, stop.
2. Obtain actual web/API/TriSend HTTPS origins and approved identity configuration. Implement and verify ingress/TLS and static host headers for the selected platform.
3. Deploy the pinned release in a separate staging environment. Run `npm run verify:deployment -- https://ACTUAL-WEB https://ACTUAL-API` using exact approved origins, plus the [operations acceptance](MVP-OPERATIONS-ACCEPTANCE.md), two-account CRUD/restart/isolation, live auth/OAuth and browser tests with authorized test accounts.
4. Verify private backups/restore, market freshness, simulated alert behavior, schedule and monitoring; keep email disabled until the verified TriSend contract, consent and explicit live-delivery approval. Perform authorized deployed security checks.
5. Obtain owner acceptance and go/no-go approval. Retain the previous web/API release and private backup. Roll back code without replacing live data, reconcile data/claim compatibility before restore, and verify health again. Do not restore over active data.
6. Only after acceptance configure and verify the Android APK against the real approved HTTPS URL. Record actual monthly cost evidence and recheck on provider changes.

See [F81](FINAL-READINESS.md) for unresolved external production gates. This runbook creates no resources and no runtime provider configuration is activated.

## Inactive configuration templates

Both profiles are checked in under deploy/. None are in an automatically activated workflow or provider blueprint.

**Existing Ubuntu/Linux host:** deploy/existing-host contains API environment, systemd API/worker/timer units, and Caddy HTTPS/static/reverse-proxy template. Copy the reviewed API publish output to /opt/bullioniq/current/api, web dist to /opt/bullioniq/current/web, and apps/worker to /opt/bullioniq/current/worker (immutable releases, current controlled by operator). Provision the private and market-work directories separately, including private/alert-preferences and private/alert-history, owned by bullioniq (0700). Market-work is not a web root: publish only the approved observations.json and report.json via a reviewed release or atomic public-only copying procedure. Verify /usr/bin/dotnet and /usr/bin/node paths and versions. Put the API env at /etc/bullioniq/api.env with restricted permissions. Configure a Caddy-trusted API certificate with the real API hostname as SAN and its private path/password readable only by the API service. The template deliberately uses a TLS-verified HTTPS loopback upstream, not blind forwarded-header trust. Replace all .invalid names and explicitly review domain/TLS configuration and access restrictions. Validate Caddy and units on the target host before enabling or opening any listener; ensure the API's TLS cert rotation is coordinated. The worker timer targets 08:00 IST, catches up on boot, and writes simulated history only. No unit is installed or enabled by repository changes. Validate relative costs of running this host and backups.

**Cloud staging:** deploy/cloud-staging contains a manually selected .NET 10 Dockerfile (build context repository root, Dockerfile path deploy/cloud-staging/Dockerfile; the adjacent Dockerfile-specific ignore limits source inputs), blank API env example and Azure Static Web Apps configuration example. Build only after plan/terms review. If using Render Free, the manual web service settings are Docker, Free, one instance, port 10000, /health liveness (readiness verified separately), Cosmos storage and actual secrets set server-side. No managed TLS/CDN headers are assumed: Render TLS ends at its edge and the current app needs a verified HTTPS/forwarded-header plan before real user traffic. Do not enable blanket trust. Confirm container memory/startup and cold-start behavior within plan limits. For Azure SWA Free, replace the two .invalid CSP origins with actual approved exact origins and copy staticwebapp.config.json.example as staticwebapp.config.json into the static build output after building. Deploy only the static dist (no managed API/proxy or paid plan implied). The SWA example includes existing Google Fonts dependencies and inline style attributes; review browser CSP behavior and consider self-hosting fonts. Validate actual hosted headers/route fallback. The Docker build, target Caddy config, provider TLS and real cloud deploy remain unverified until authorized target access.
