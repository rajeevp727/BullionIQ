# Cosmos DB user-data API

## Data model

One document per authenticated TriSend user in database `BullionIQ`, container `UserData`, partition key `/userId`. The document contains profile preferences, independent gold/silver monthly targets, and up to 5,000 purchase records. Market benchmark history remains in the existing GitHub Actions JSON pipeline.

## Security boundary

- The browser sends its in-memory TriSend bearer token to this API.
- The API calls TriSend `GET /auth/me` for every request and derives the user ID from the verified response. A caller cannot choose a user ID.
- Cosmos credentials exist only in the API process, never in Vite configuration.
- Configure exact frontend origins in `Cors:AllowedOrigins`; HTTPS is required outside local development.
- The API fails closed if TriSend cannot validate the token or cannot return a stable user identifier.
- Configure a restrictive CSP and standard security headers at the hosting layer before production.

## Local development

1. Install the .NET 10 SDK and run the Azure Cosmos DB Emulator (or use a dedicated development Cosmos account).
2. Set environment variables:
   - `TriSend__BaseUrl`
   - `Cosmos__Endpoint`
   - `Cosmos__Key`
   - `Cors__AllowedOrigins__0`
3. Run `dotnet run --project apps/api/BullionIQ.Api.csproj`.
4. Set frontend `VITE_BULLIONIQ_DATA_API_URL` to the local API HTTPS/HTTP origin and sign in through TriSend.
5. The API creates the database and container if missing. It currently requests 400 RU/s dedicated throughput; for a cost-controlled production deployment, provision the container through the Azure portal/IaC with free-tier/shared-throughput settings and change the API to attach to the existing container without setting dedicated throughput.

## Cost and deployment

Cosmos DB free tier is eligibility-limited and does not make the API host or other Azure resources free. Do not deploy or provision paid Azure resources until the account's free-tier eligibility, region, throughput, hosting plan and budget alerts are checked. No cloud resource is created by this code change. Use managed identity for Cosmos access in production when supported by the hosting plan; the key setting is intended for local emulator/development only.

## API

- `GET /api/me/data`: returns the caller's profile, targets and purchases.
- `PUT /api/me/data`: validates and replaces the caller's user-data document.
- `GET /health`: liveness check; does not expose configuration or database details.
