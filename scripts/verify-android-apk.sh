#!/usr/bin/env bash
set -euo pipefail
: "${ANDROID_HOME:?ANDROID_HOME required}"
apk="apps/android/app/build/outputs/apk/debug/app-debug.apk"
out="android-artifact"
tools="${ANDROID_HOME}/build-tools/35.0.0"
test -s "$apk"
mkdir -p "$out"
"$tools/apksigner" verify --verbose --print-certs "$apk" > "$out/signature.txt"
badging="$("$tools/aapt" dump badging "$apk")"
grep -F "package: name='in.rajeevstech.bullioniq' versionCode='11' versionName='0.11.0'" <<< "$badging" > /dev/null
grep -F "sdkVersion:'23'" <<< "$badging" > /dev/null
grep -F "targetSdkVersion:'35'" <<< "$badging" > /dev/null
# Verify the configured HTTPS endpoint is actually present in application DEX.
if [[ -n "${SITE_URL:-}" ]]; then
  unzip -p "$apk" 'classes*.dex' | strings | grep -F -- "$SITE_URL" > /dev/null
fi
cp "$apk" "$out/BullionIQ-debug.apk"
(
  cd "$out"
  sha256sum BullionIQ-debug.apk > SHA256SUMS.txt
)
{
  printf 'commit=%s\n' "$(git rev-parse HEAD)"
  printf 'package=in.rajeevstech.bullioniq\nversion=0.11.0\nbuildType=debug\n'
  if [[ -n "${SITE_URL:-}" ]]; then printf 'websiteConfigured=true\nwebsiteUrl=%s\n' "$SITE_URL"; else printf 'websiteConfigured=false\n'; fi
  printf 'minSdk=23\ntargetSdk=35\n'
} > "$out/build-info.txt"
cat "$out/build-info.txt"
cat "$out/SHA256SUMS.txt"
