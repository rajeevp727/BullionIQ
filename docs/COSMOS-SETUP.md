# Cosmos DB user-data API

## Data model

The API reads an existing database named `BullionIQ` and container named `UserData`, with partition key `/userId`. Each authenticated TriSend user has one document containing profile preferences, independent gold/silver monthly targets, and up to 5,000 purchase records. Market benchmark history remains in the GitHub Actions JSON pipeline.

**The API does not create the database or container.** Startup calls `ReadContainerAsync()`; it fails if the configured resources do not already exist. Provisioning is a separate, explicit operation.

## Security boundary

- The browser sends its in-memory TriSend bearer token to this API.
- The API calls TriSend `GET /auth/me` for every data request and derives the user ID from the verified response. The caller cannot supply a user ID or partition key.
- The API also requires the verified identity to carry `appId=bullioniq` and `role=BullionIQ`; a valid token for another TriSend application is rejected.
- Cosmos credentials exist only in the API process, never in Vite configuration.
- Configure exact frontend origins in `Cors:AllowedOrigins`; use HTTPS outside local development.
- The API fails closed if TriSend cannot validate the token or return a stable user identifier.
- Configure restrictive CSP and standard security headers at the hosting layer before production.
- The API uses a server-side Cosmos key today. Prefer managed identity before production where the hosting platform supports it; never expose the key to the browser.

## Local development

1. Install the .NET 10 SDK and run the Azure Cosmos DB Emulator, or use a dedicated development Cosmos account.
2. Create database `BullionIQ` and container `UserData` with partition key `/userId` before starting the API. Do not select dedicated container throughput by default; evaluate shared database throughput and free-tier eligibility first.
3. Set environment variables:
   - `TriSend__BaseUrl`
   - `Cosmos__Endpoint`
   - `Cosmos__Key`
   - `Cosmos__DatabaseId=BullionIQ`
   - `Cosmos__ContainerId=UserData`
   - `Cors__AllowedOrigins__0`
4. Run `dotnet run --project apps/api/BullionIQ.Api.csproj`.
5. Set frontend `VITE_BULLIONIQ_DATA_API_URL` to the API origin and sign in through TriSend.

## Cost and deployment

Cosmos DB free tier is eligibility-limited and does not make the API host or supporting services free. Before provisioning, verify the account's free-tier eligibility, region, shared throughput, backup, networking, monitoring and budget alerts. Do not create paid Azure resources without explicit cost approval. No cloud resource is created by this repository change.

The API currently uses a Cosmos account key from server-side configuration. Store it in a server-side secret store, not in source control or frontend configuration. Review the hosting plan and managed identity support before production.

## API

- `GET /api/me/data`: returns the caller's profile, targets and purchases.
- `PUT /api/me/data`: validates and replaces the caller's user-data document.
- `GET /health`: liveness endpoint.
- `GET /health/ready`: readiness endpoint; reports ready only after the API has successfully connected to the configured Cosmos container during startup.

The automated unit tests verify that the API's partition-key policy accepts only a non-empty verified user ID and keeps different users in different logical partitions. They do not replace emulator-backed or deployed two-account CRUD/isolation testing.
