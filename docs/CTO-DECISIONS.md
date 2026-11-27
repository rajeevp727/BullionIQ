# CTO implementation decisions

## Authentication

- BullionIQ calls TriSend directly over HTTPS. No BullionIQ .NET BFF is introduced.
- Email OTP remains valid for 10 minutes. TriSend enforces one active code, five verification attempts, and at most three requests per email/app in a 15-minute window.
- Google and Microsoft OAuth use TriSend's existing authorization-code + PKCE flow. The browser callback receives a short-lived one-time auth code and exchanges it directly with TriSend.
- Access and refresh tokens remain memory-only. A page reload intentionally requires sign-in again; do not move tokens into localStorage or sessionStorage.
- Provider OAuth callback URL must be registered exactly in TriSend `Auth:AllowedRedirectUris`. TriSend `Auth:PublicBaseUrl`, provider client IDs/secrets, and the OAuth callback URLs registered with Google and Microsoft must be configured server-side.
- TriSend `Cors:AllowedOrigins` must contain the exact deployed BullionIQ origin. CORS is not authentication; TriSend must still validate bearer tokens, app IDs, roles, PKCE state, and one-time codes.

## Browser security

- HTTPS only in deployed environments.
- Keep API URL and app ID as public Vite configuration; never put credentials, OTP pepper, provider client secrets, database keys, or signing keys in Vite variables.
- Keep tokens out of persistent browser storage.
- Configure production response headers at the hosting layer: a restrictive Content-Security-Policy (with the deployed TriSend API in `connect-src`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a restrictive `Permissions-Policy`. Hosting provider is not yet confirmed, so no provider-specific header file is assumed.

## Persistence and ₹0 cost policy

- Keep the current GitHub JSON market-history store and scheduled GitHub Actions collector for now.
- Do not expose a Cosmos DB account key or any privileged credential to React.
- Do not provision Cosmos DB until free-tier eligibility, shared provisioned throughput, regional configuration, and every supporting Azure resource have been cost-checked. Cosmos DB free tier is not a guarantee that hosting, networking, secrets, monitoring, email, or other Azure services are free.
- A secure Cosmos integration needs a trusted data-access boundary or a properly scoped identity-token model. A new always-on API/BFF would violate the current no-BFF direction and could create recurring charges. Therefore profile, purchase, target, and alert persistence remain explicitly disabled rather than implemented insecurely.
- When persistence is introduced, use a single-user partition strategy and a small number of containers; avoid one container per feature. Apply request cancellation and bounded database command timeouts in the trusted data layer.

## Product priorities

1. Authentication works reliably and safely.
2. Market data remains source-attributed, timestamped, idempotent, and fail-closed to WAIT on missing/stale data.
3. Add purchase tracking and actual jeweller invoice price (GST + making charges) before expanding analytics.
4. Add notifications only after the signal quality and user-configurable thresholds are validated.
5. Avoid subscriptions, payments, trading execution, AI forecasting, and infrastructure that breaks the zero-billing objective.

## Deployment checklist

- [ ] Configure `VITE_TRISEND_API_URL` and `VITE_TRISEND_APP_ID=bullioniq`.
- [ ] Add the exact BullionIQ site origin to TriSend `Cors:AllowedOrigins`.
- [ ] Add the exact BullionIQ callback URL to TriSend `Auth:AllowedRedirectUris`.
- [ ] Configure Google and Microsoft OAuth client IDs/secrets and matching provider callback URLs in their consoles.
- [ ] Enable `bullioniq` in TriSend `Auth:EmailOtp:AllowedApps`.
- [ ] Apply TriSend migration `004_email_otp.sql` and verify PostgreSQL, Resend, and OTP hash pepper configuration.
- [ ] Verify email OTP end-to-end (request, expiry at 10 minutes, wrong attempts, resend throttling, single use).
- [ ] Verify Google and Microsoft sign-in end-to-end on the deployed domain.
- [ ] Configure and verify production security headers.
- [ ] Confirm no Azure resource is provisioned or billed without explicit cost approval.
