# BullionIQ — personal MVP requirements

## Product decisions
- Audience: personal use, single owner.
- Metals: 24K/999 gold and 999 silver, with independent BUY/WAIT analysis.
- Platforms: responsive web and installable Android PWA.
- Market: India, INR, Asia/Kolkata.
- Default monthly accumulation goals: gold 2 g; silver 200 g.
- Historical observation start: 2 October 2026.

## Authentication and account activation
BullionIQ supports three sign-in methods, all delegated to TriSend:
1. Google OAuth.
2. Microsoft OAuth.
3. Email OTP (passwordless).

### Google and Microsoft
- Use TriSend OAuth routes: GET /auth/{provider}/login and GET /auth/{provider}/callback.
- Provider values are google and microsoft.
- Use the TriSend state and PKCE protections; register the BullionIQ redirect URI with TriSend.
- Exchange the short-lived TriSend auth code through POST /auth/exchange.
- Do not implement a second independent OAuth flow in BullionIQ.
- OAuth provider client secrets remain in TriSend server configuration.

### Email OTP signup / activation
- User enters an email address and requests an OTP.
- TriSend sends a one-time code to that address.
- BullionIQ displays a dedicated OTP entry screen.
- Account activation and session creation occur only after TriSend verifies the OTP.
- OTP must be single-use, short-lived, cryptographically random, rate-limited, attempt-limited, and stored hashed server-side.
- Resend requests must be rate-limited and invalidate or supersede prior codes.
- Do not create an active account, issue a session, or enable alert delivery before successful verification.
- Do not implement OTP generation or verification in React/browser code.
- Existing TriSend POST /auth/register email/password route is not the signup flow for BullionIQ.

### TriSend capability status
- TriSend main currently implements Google and Microsoft OAuth routes and callback handling, including state/PKCE.
- TriSend currently documents password-based POST /auth/register and POST /auth/login.
- The current TriSend AuthController does not expose email OTP send/verify endpoints. This must be implemented in TriSend before the email OTP flow can be enabled. Do not fake OTP verification or fall back silently to passwords.
- TriSend's current auth role allow-list is JobSeeker, Employer, Driver, Rider. A BullionIQ-specific least-privilege role or role-less app registration must be agreed and implemented in TriSend before production onboarding.
- The deployed TriSend auth base URL, BullionIQ appId, role, and registered redirect URI must be configured explicitly; do not guess production values.

## Profile and settings
- Visible settings icon in the dashboard header and Settings navigation.
- Editable full name, email address and date of birth.
- Email changes require verification before becoming the account's notification destination.
- DOB is optional private profile data and must not be used for marketing or age-based targeting.
- Profile fields must be stored server-side against the authenticated TriSend user identity. Browser-local draft data is not an authoritative account profile.

## Email notifications
- TriSend messaging endpoint: POST /v1/messages with channel=email, recipient, subject, body and idempotencyKey.
- TriSend sends email via Resend and persists delivery state.
- BullionIQ sends all account and alert emails through a trusted server-side integration.
- TriSend tenant API key is a backend secret; never expose it in React/browser code or commit it.
- The verified account email is the default notification destination.
- Email alerts are opt-in: BUY signal per metal, threshold price reached, stale market feed and monthly accumulation reminder.
- Use idempotency to prevent duplicate alerts and record delivery outcomes.

## Market intelligence
- Display only validated provider observations; no fabricated fallback prices.
- Benchmark prices are labelled as excluding GST and making charges.
- Gold and silver decisions are independent.
- Missing, stale or insufficient history always suppresses BUY.
- Show source, observation date, freshness and signal reasons.
- Historical charts use stored observations only and show an empty state when fewer than two points exist.

## Purchase planning
- Default target 2 g gold/month and 200 g silver/month.
- Purchase ledger, invoice capture and jeweller comparison are subsequent phases.

## Platform
- Responsive web app and installable Android PWA.
- PWA installability is not equivalent to a native APK or Play Store release.

## Security and acceptance criteria
- No OTPs, passwords, access tokens, refresh tokens, OAuth client secrets or TriSend API keys in localStorage or client bundles.
- Production web sessions use a same-origin backend/BFF and HttpOnly, Secure, SameSite cookies.
- Email signup cannot activate an account before server-side OTP verification.
- Google/Microsoft OAuth uses TriSend state/PKCE and registered redirect URIs.
- All profile edits are authenticated and persisted server-side; email changes are verified.
- No real email sends until server-side TriSend configuration and verified account destination are ready.
- Missing/stale market data never produces BUY.
- All BullionIQ changes remain on this feature branch until the owner explicitly approves merging.

## Out of scope
- Multi-user SaaS subscriptions, payments, automated trading, SMS/WhatsApp notifications, AI forecasting/chatbot, native Android APK and Play Store release.
