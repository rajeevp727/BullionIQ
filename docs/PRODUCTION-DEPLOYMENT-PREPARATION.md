# BullionIQ production deployment preparation (inactive, ₹0 target)

**F92 supersession:** Historical retired backend reference only. The active static React application requires no .NET API or server-side private storage. See [React-only hosting and acceptance](REACT-ONLY.md). Do not deploy the profiles below for F92.

F88 supersedes the old Cosmos-staging profile. Both manual templates now use UnifiedJson and require a verified durable private Linux volume, never an ephemeral disk. No host, database, disk, DNS or real email has been provisioned or enabled.

| Field | Existing host | Cloud staging |
|---|---|---|
| mode | existing-host-json | cloud-unified-staging |
| storageProvider | UnifiedJson | UnifiedJson |
| durablePrivateVolume | true | true |
| apiInstances | 1 | 1 |
| privateWorkerInstances | 1 | 0 |
| alertsMode | simulation | disabled |
| monthlyHostingCeilingPaise | 0 | 0 |

Cloud staging is blocked unless the operator can verify a persistent owner-only Linux filesystem within free limits; no paid overage or ephemeral fallback. Both profiles require exact HTTPS web/API/identity origins, provider terms reviewed and paid-overage prevention attested. Generate a non-secret configuration checklist with `node scripts/deployment-plan.mjs --template`, and validate with `node scripts/deployment-plan.mjs /private/path/plan.json`. A plan pass is not production certification or actual cost evidence.

- Existing-host templates: `deploy/existing-host` (inactive systemd and reverse proxy). API and worker use `/var/lib/bullioniq/private-unified`; public market workspace stays separate.
- Cloud templates: `deploy/cloud-staging` (explicit manual container/static frontend; no private worker by default). Mount an existing verified volume at `/var/lib/bullioniq/private-unified` owned by the container runtime UID, configure HTTPS termination/proxy, and keep account JSON outside public assets. Docker does not initialize or provision the data root. If the owner confirms no existing data, use the [clean initialization procedure](CLEAN-INITIALIZATION.md) on the new host source directory before binding it into the container.
- See [unified migration](UNIFIED-MIGRATION.md), [configuration](JSON-DEPLOYMENT.md), [cost evidence](ZERO-COST-VERIFICATION.md), and [readiness](FINAL-READINESS.md). Keep original provider data and authenticated archives, and perform independently verified encrypted backup/recovery before any separately authorized cutover.

The previous F82 Cosmos and F83–F85 historical migration documentation remains in repository history; F85 capture/verification tooling is retained only for legacy source preservation. No deployment is authorized by these changes.
