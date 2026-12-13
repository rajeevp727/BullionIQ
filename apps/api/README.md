# BullionIQ data API

.NET 10 minimal API for authenticated profile, target and purchase persistence.

Run from repository root:

```powershell
dotnet restore apps/api/BullionIQ.Api.csproj
$env:TriSend__BaseUrl="https://YOUR-TRISEND-API"
$env:Cosmos__Endpoint="https://YOUR-ACCOUNT.documents.azure.com:443/"
$env:Cosmos__Key="YOUR-LOCAL-DEV-KEY"
$env:Cors__AllowedOrigins__0="http://localhost:5173"
dotnet run --project apps/api/BullionIQ.Api.csproj
```

The Cosmos database/container must be provisioned separately. The API deliberately does not create resources or throughput at startup.

## JSON storage (standalone MVP)
Set `Storage__Provider=Json` and `Storage__JsonDirectory` to an absolute private directory on a durable volume outside the repository and web root. Restrict filesystem permissions to the API service identity. Keep real TriSend and CORS configuration. Cosmos credentials are not required in JSON mode; existing Cosmos deployments retain their default provider unless explicitly switched. This does not migrate existing Cosmos records. Use one API process per directory; the revision lock is process-local. Ephemeral hosting disks are unsuitable for durable storage. Backups, live readiness probes and deployment acceptance are separate work packages. Never commit account JSON to Git.
