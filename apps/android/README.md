# BullionIQ Android app

Browser-backed Android launcher using Custom Tabs and a system-browser fallback to preserve a verified HTTPS origin, browser storage and OAuth navigation. No embedded WebView, database keys, extra backend, native token storage or production website guessed by the app. This is not an offline or fully native rewrite.

The launcher now requires an explicit **Open BullionIQ** tap instead of reopening a browser on process recreation or when returning from OAuth. It ignores external intent data/extra fields and only opens the compile-time canonical HTTPS website. It supports scrollable content and system bar/cutout insets for Android 15 and large font/landscape layouts.

## Debug APK

PR and Android-related main-push builds use the verified canonical production URL `https://zealous-glacier-0da209200.4.azurestaticapps.net/`. Install the launcher once: normal React releases and market-data updates load from the same HTTPS site, so no new APK is required. The app still opens only the configured origin and does not embed private data or credentials. Android-only changes trigger builds; ordinary web changes do not. A manual dispatch can supply an explicitly verified replacement origin if the canonical host changes. Do not install unreviewed APKs or point them to an unverified host.

Local prerequisites: JDK 17, Gradle 8.9, Android SDK platform 35 and build tools 35.0.0. From apps/android:
```sh
gradle verifySiteUrlPolicy testDebugUnitTest lintDebug assembleDebug
# Only if the verified production URL changes:
# gradle -PbullionSiteUrl=https://YOUR-VERIFIED-HOST/ verifySiteUrlPolicy testDebugUnitTest lintDebug assembleDebug
```
APK: `app/build/outputs/apk/debug/app-debug.apk`. CI publishes `BullionIQ-debug.apk`, `SHA256SUMS.txt`, signature details and `build-info.txt`; confirm package `in.rajeevstech.bullioniq`, version 0.2.0, min SDK 23, target SDK 35 and the configuration flag. Artifacts expire after 14 days. Debug signing is for evaluation only, not Play Store or production distribution; a future build may have a different debug certificate and require uninstall/reinstall (do not delete unrelated data).

## Automated and physical device acceptance

The PR Android workflow compiles unit tests, runs lint, assembles the debug APK, verifies its signature/identity and runs a synthetic Android 35 x86_64 emulator smoke using the standard GitHub runner with KVM. Instrumentation verifies launcher install/open, configuration status, control state, activity recreation and isolation from caller-supplied intent URLs. It never launches the configured external site or sends authentication messages. A manual workflow can enable emulator smoke with `run_emulator`; ordinary main-push builds do not repeat the emulator to limit CI-minute usage. A missing emulator, boot failure or test failure must not be interpreted as a pass.

Physical-device acceptance remains a separate checklist:
- Confirm the actual deployed website URL, TLS and TriSend origin/redirect registration; build a configured APK.
- Verify APK checksum before installing on an authorized Android 6+ test device; only install trusted builds. Test launch, display in portrait/landscape and increased font size, browser fallback, back navigation and re-entry without duplicate navigation.
- Test actual Google/Microsoft sign-in return in the same browser tab and email OTP with authorized dedicated test accounts, charts, purchase CRUD, CSV download, settings, themes, local JSON CRUD, private export/import and network failure/recovery. Native device instrumentation cannot establish these live flows.
- Verify a second account cannot access the first account's private data. Keep browser and existing TriSend authentication protections; no demo identity.
- Play release signing, full-screen Trusted Web Activity (Digital Asset Links), native notifications and true offline native data are not implemented.
- Verify GitHub Actions free-minute quota and existing hosting bills. No paid emulator service or additional hosting provisioned.

For the shared Android/iOS home-screen web app and browser-storage boundaries, see [mobile apps](../../docs/MOBILE-APPS.md).
