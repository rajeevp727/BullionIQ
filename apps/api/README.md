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
