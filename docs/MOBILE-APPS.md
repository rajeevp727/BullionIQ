# BullionIQ on Android and iOS (F94)

The same online React application serves desktop, Android and iOS from one HTTPS origin. No separate API, native database, native authentication bridge, app store subscription or second hosting resource is necessary. No production URL has been verified or deployment performed.

## Android
- Open the verified production HTTPS URL in Chrome. Use **Install app** or **Add to Home screen** from the browser menu (wording depends on browser/version). Open BullionIQ from the launcher.
- The existing [Android APK launcher](../apps/android/README.md) is still supported. It opens the same canonical URL in a Custom Tab or system browser. Debug APKs remain configuration-pending until a verified URL is supplied. It is not a bundled offline app.

## iPhone / iPad
- Open the verified HTTPS URL in Safari. Use **Share → Add to Home Screen**, enabling **Open as Web App** if shown; then tap the BullionIQ icon.
- A standalone manifest, high-resolution PNG/apple-touch icons, device insets and mobile form styles use the same static build. No IPA, native Swift app, App Store listing or Apple Developer membership is created. This install path is online-only; browsers may differ in install behavior.

## Account data and authentication
The installed web app still performs real TriSend sign-in and uses one IndexedDB JSON record per verified account in its own browser storage context. The Android APK's browser and installed Android web app may use the same or different browser profiles; iOS home-screen apps may have a separate storage/session context from Safari. Do not assume browser contexts or devices share storage. Export a private JSON backup first, then sign into the same account in the destination context and explicitly import it; clearing storage or uninstalling can cause data loss. No server-side data sync, background email, service worker or offline cache of private data. Sign-in requires network access. OAuth return may leave standalone mode depending on the OS/provider; if it cannot complete in the initiating context, use email OTP in that context.

## Physical acceptance (not yet executed)
After a separately approved deployment, exercise both a supported Android phone and iPhone/iPad: home-screen installation, standalone launch and icon, portrait/landscape/cutout and text zoom, OTP and Google/Microsoft login return, account switching, purchase CRUD/restart, settings, chart, alert, export and same-account import, network loss and recovery. Export before switching browsers or uninstalling. Verify no private account JSON in published files and no extra hosting cost. Automated source/build checks and existing isolated Chromium lifecycle tests do not prove physical iOS Safari or Android device acceptance.
