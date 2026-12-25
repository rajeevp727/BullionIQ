# BullionIQ data API

.NET 10 minimal API using real TriSend identity and server-side unified private account JSON.

The only accepted runtime provider is `UnifiedJson` (Linux). Old Cosmos/split-JSON configuration is rejected rather than silently creating an empty account store. Follow [offline migration](../../docs/UNIFIED-MIGRATION.md) before changing any existing system. Use the operator-verified marked private root on a durable local filesystem outside all Git/application/web roots.

```sh
dotnet restore apps/api/BullionIQ.Api.csproj
export Storage__Provider=UnifiedJson
export Storage__JsonDirectory=/var/lib/bullioniq/private-unified
export TriSend__BaseUrl=https://YOUR-TRISEND-API
export Cors__AllowedOrigins__0=https://YOUR-BULLIONIQ-ORIGIN
dotnet run --project apps/api/BullionIQ.Api.csproj
```

Replace the placeholder HTTPS origins and use an authorized local fixture or separately approved real provider. Use a single API and private worker service identity, owner-only files, and a persistent Linux filesystem. No Cosmos credentials/SDK or provider resources. See [unified storage](../../docs/UNIFIED-JSON.md) and [deployment acceptance](../../docs/JSON-DEPLOYMENT.md). Production migration, durable volume, independent backup/recovery, live auth and actual ₹0 billing remain unverified.
