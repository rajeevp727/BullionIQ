# BullionIQ Android app

Browser-backed Android application using Custom Tabs to preserve the existing HTTPS origin, web features, browser storage and OAuth navigation. No embedded WebView, database keys, extra backend or native token storage. This is not an offline or fully native rewrite.

## Debug APK
Use the Android APK GitHub Actions workflow, select the branch, and supply the verified production BullionIQ HTTPS URL as site_url. Alternatively set the repository variable BULLIONIQ_SITE_URL. An unconfigured CI APK launches the branded configuration-pending screen only.

Local prerequisites: JDK 17, Gradle 8.9, Android SDK platform 35 and build tools 35.0.0.
From apps/android run:
```sh
gradle -PbullionSiteUrl=https://YOUR-VERIFIED-HOST/ testDebugUnitTest lintDebug assembleDebug
```
APK: app/build/outputs/apk/debug/app-debug.apk. CI publishes this as an Actions artifact. Debug signing only, not intended for Play Store distribution.

## Acceptance
- Confirm the exact deployed website URL, correct TLS and existing TriSend origin/callback registration.
- Install APK on Android 6+ and open the dashboard; verify browser fallback, rotation and return from Google/Microsoft sign-in.
- Verify email OTP, charts, purchase operations, CSV download, settings, themes and configured data sync on a real device.
- A full-screen Trusted Web Activity can be added after domain ownership and production signing are verified through Digital Asset Links.
- Release signing, Play distribution, native notifications and offline data are not implemented.
- No extra cloud service is provisioned. Verify GitHub Actions quota and existing hosting bills.
