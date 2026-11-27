# BullionIQ Authentication BFF

A small .NET 10 backend-for-frontend that consumes TriSend passwordless email OTP endpoints. It keeps TriSend auth codes, access tokens and refresh tokens out of browser JavaScript.

## Configuration

Set these environment variables in the BFF hosting environment:

- `TriSend__BaseUrl`: TriSend API origin, e.g. `https://trisend-api.example.com` (no trailing slash).
- `TriSend__AppId`: `bullioniq` (must be enabled in TriSend `Auth:EmailOtp:AllowedApps`).
- `Cors__AllowedOrigins__0`: exact deployed BullionIQ origin, e.g. `https://bullioniq.example.com`.

The TriSend deployment must have migration `004_email_otp.sql` applied and `Auth:EmailOtp:HashPepper`, Resend, and PostgreSQL configured. No secrets belong in the Vite frontend.

## Endpoints

- `POST /auth/email-otp/request` with `{ "email": "..." }`
- `POST /auth/email-otp/verify` with `{ "email": "...", "otp": "123456" }`
- `GET /auth/me`
- `POST /auth/refresh`
- `POST /auth/logout`
- `GET /health`

The verify endpoint exchanges the short-lived TriSend auth code server-side and sets Secure, HttpOnly, SameSite=None cookies. Deploy the BFF behind HTTPS and use the exact frontend origin in CORS. The BFF rejects mutating requests without an allowed Origin.

## Run locally

```powershell
$env:TriSend__BaseUrl = "https://YOUR-TRISEND-API"
$env:TriSend__AppId = "bullioniq"
$env:Cors__AllowedOrigins__0 = "https://YOUR-BULLIONIQ-FRONTEND"
dotnet run --project services/auth-bff
```

For local HTTP-only development, do not weaken the production cookie policy; use HTTPS locally.
