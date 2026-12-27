# BullionIQ on Android and iOS

Android version 0.3.0 is an in-app Android workspace, using the same hosted React features, without the browser redirect button. Install the configured APK from the verified GitHub Actions build (see [Android app](../apps/android/README.md)). No duplicate React implementation; online updates load from the canonical HTTPS site.

iPhone / iPad: open the verified site in Safari, choose Share → Add to Home Screen (Open as Web App if shown). This is an installable web app, not an IPA. No App Store distribution or separate hosting.

## Account data

Until shared durable account persistence is implemented, WebView, desktop browsers and iOS web app have distinct local account JSON storage. Export existing browser data, sign in to the same account and import on Android using the separately saved recovery key for new encrypted backups. Back up before uninstalling, clearing storage or switching device. Native JSON/CSV export presents the Android document picker; JSON import uses the selected document. No private JSON is sent to Git or the public site.

Android email OTP and logout use shared TriSend endpoints. Google/Microsoft are website-only until a verified external-browser app callback is configured; do not run provider login inside an embedded Android user agent. Live credentials and real logins, physical device storage picker flows and iOS acceptance remain separate from repository CI.
