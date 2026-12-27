# BullionIQ — personal MVP requirements

**Historical requirements/evidence (pre-F93):** backend-specific instructions, benchmarking and external acceptance no longer describe the active architecture. Use [React-only](REACT-ONLY.md) and [current readiness](FINAL-READINESS.md). Retired server implementation is recoverable from the F92 Git snapshot.

**F88 update:** UnifiedJson is the sole runtime provider. Any Cosmos or split-JSON runtime/configuration below is historical; follow [current deployment](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/JSON-DEPLOYMENT.md) and [offline migration](https://github.com/rajeevp727/BullionIQ/blob/368b0d4933191cd7b7ac6836495ecda6720590b0/docs/UNIFIED-MIGRATION.md). Existing source data stays untouched. Real deployment, migration, durable recovery and billing remain unverified.

## Product decisions
- Audience: personal use, single owner.
- Metals: 24K/999 gold and 999 silver, with independent BUY/WAIT analysis.
- Platforms: responsive web and installable Android PWA.
- Market: India, INR, Asia/Kolkata.
- Default monthly accumulation goals: gold 2 g; silver 200 g.
- Historical observation start: 2 October 2026.

## Authentication and account activation

Email OTP authentication is delegated to TriSend using direct HTTPS requests from the React browser client.

- `POST /auth/email-otp/request` with `{ email, appId }`.
- `POST /auth/email-otp/verify` with `{ email, appId, otp }`; returns a short-lived auth code.
- Exchange that code using `POST /auth/exchange`.
- Use the resulting bearer access token for `GET /auth/me`, `POST /auth/refresh` and `POST /auth/logout`.
- OTP generation, hashing, expiry, one-time use and rate limiting remain server-side in TriSend.
- Configure the exact BullionIQ frontend origin in TriSend `Cors:AllowedOrigins`.
- Configure `bullioniq` in TriSend `Auth:EmailOtp:AllowedApps`; apply the email OTP database migration and required server secrets.
- Browser access/refresh tokens are memory-only and are not persisted in localStorage or sessionStorage. A page reload requires sign-in again.
- This direct-browser approach exposes tokens to JavaScript and is less secure than a BFF with HttpOnly cookies. HTTPS, strict CORS and frontend XSS protections are mandatory.
- Do not put TriSend tenant API keys, provider secrets or database credentials in the frontend bundle.

## Google and Microsoft
- TriSend OAuth routes remain the provider authority: GET `/auth/{provider}/login` and GET `/auth/{provider}/callback`.
- Provider values are `google` and `microsoft`.
- Use TriSend state and PKCE protections; register the BullionIQ redirect URI with TriSend.
- OAuth provider client secrets remain in TriSend server configuration.
- Browser token exchange must follow the same memory-only session policy.

## Profile and settings
- Visible settings icon in the dashboard header and Settings navigation.
- Editable full name, email address and date of birth.
- Email changes require verification before becoming the account's notification destination.
- DOB is optional private profile data and must not be used for marketing or age-based targeting.
- Profile fields must be stored server-side against the authenticated TriSend user identity.

## Email notifications
- TriSend messaging endpoint: `POST /v1/messages` with channel=email, recipient, subject, body and idempotencyKey.
- TriSend tenant API key is a backend secret; never expose it in React/browser code or commit it.
- Email alerts are opt-in: BUY signal per metal, threshold price reached, stale market feed and monthly accumulation reminder.

## Market intelligence
- Display only validated provider observations; no fabricated fallback prices.
- Benchmark prices are labelled as excluding GST and making charges.
- Gold and silver decisions are independent.
- Missing, stale or insufficient history always suppresses BUY.
- Show source, observation date, freshness and signal reasons.
- Historical charts use stored observations only and show an empty state when fewer than two points exist.

## Data and cost constraints
- Target ongoing hosting and database cost: ₹0.
- Do not expose Cosmos DB master keys or privileged credentials in browser code.
- Cosmos DB integration must use a trusted access layer and a confirmed free-tier configuration before any deployment; free-tier eligibility does not guarantee that every associated Azure resource is free.
- Until then, retain the repository JSON + scheduled GitHub Actions persistence path.

## Security and acceptance criteria
- No OTPs, passwords, access tokens, refresh tokens, OAuth client secrets or TriSend API keys in browser persistent storage or client bundles.
- Email signup cannot activate an account before server-side OTP verification.
- Google/Microsoft OAuth uses TriSend state/PKCE and registered redirect URIs.
- All profile edits are authenticated and persisted server-side; email changes are verified.
- No real email sends until server-side TriSend configuration and verified account destination are ready.
- Missing/stale market data never produces BUY.
- All BullionIQ changes remain on this feature branch until the owner explicitly approves merging.

## Out of scope
- Multi-user SaaS subscriptions, payments, automated trading, SMS/WhatsApp notifications, AI forecasting/chatbot, native Android APK and Play Store release.
