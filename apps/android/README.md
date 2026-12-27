# BullionIQ Android app (F98)

The installed Android app opens the verified React dashboard directly inside its own activity, not a Custom Tab or browser launcher. All React workspaces use the same live HTTPS origin; ordinary web releases do not require a new Android build. This is a hybrid app, not a separate native rewrite or an offline app.

The workspace pins main-frame navigation to the compile-time origin, blocks cleartext and mixed content, disables file/content URL access, cross-origin navigation, JavaScript popups, WebView debugging and third-party cookies. There is no unrestricted JavaScript interface or TLS override. The origin- and main-frame-scoped save-only channel accepts bounded JSON/CSV text for the three known export names; the Android system picker selects the target document. JSON import uses the system document picker. Email OTP uses the existing TriSend APIs directly; Google and Microsoft require a verified external-browser callback in a future release and remain available in the website. No authentication secrets or new provider endpoints in this app.

## Build and test

Install version 0.3.0 once, after exporting existing private account JSON from the browser. The app's WebView has a separate IndexedDB storage context; sign in with the same TriSend account and import the backup. Until shared durable storage is implemented, purchases do not automatically sync between platforms. Do not uninstall or clear a data-bearing app before exporting. Debug certificates can differ between CI builds; a signing mismatch requires explicit backup/uninstall/reinstall, not deletion of unrelated browser data.

JDK 17, Gradle 8.9, Android SDK platform 35 and build tools 35.0.0:

```sh
gradle verifySiteUrlPolicy testDebugUnitTest lintDebug assembleDebug
```

CI publishes `BullionIQ-debug.apk`, SHA256SUMS, signature details and build-info. The package remains `in.rajeevstech.bullioniq`, version 0.3.0, min SDK 23, target SDK 35. Artifacts expire in 14 days. APKs are debug-signed for evaluation.

PR CI requires an actual Android 35 emulator WebView to render the live dashboard, exercise the sign-in dialog without sending an OTP, verify native save channel availability and trusted origin, and reject an injected launch URL. Physical phone acceptance, real TriSend sign-in/logout, import/export system picker and release signing remain distinct from CI. Current web release CI verifies full React account lifecycle and compiled UI. No paid service or additional hosting resource.
