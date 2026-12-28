#!/usr/bin/env bash
# Run from repo root on the owner's trusted release machine. Never print credentials.
set -euo pipefail
umask 077
case "${1:-}" in
  init)
    : "${BULLION_KEYSTORE:?Choose an absolute path outside the checkout}"
    : "${BULLION_KEY_ALIAS:?Choose a permanent signing alias}"
    [[ "$BULLION_KEYSTORE" = /* && ! -e "$BULLION_KEYSTORE" ]]
    case "$(realpath -m "$BULLION_KEYSTORE")" in "$(git rev-parse --show-toplevel)"/*) exit 1;; esac
    keytool -genkeypair -storetype PKCS12 -keystore "$BULLION_KEYSTORE" -alias "$BULLION_KEY_ALIAS" \
      -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=BullionIQ Android Release"
    keytool -list -v -keystore "$BULLION_KEYSTORE" -alias "$BULLION_KEY_ALIAS"
    ;;
  build)
    : "${ANDROID_HOME:?Android SDK required}" "${BULLION_CERT_SHA256:?Expected SHA256 certificate fingerprint required}"
    [[ "${2:-}" =~ ^[1-9][0-9]{0,8}$ ]]
    (cd apps/android && gradle --no-daemon "-PreleaseNumber=$2" testReleaseUnitTest lintRelease :app:assembleRelease)
    apk=apps/android/app/build/outputs/apk/release/app-release.apk
    tools="$ANDROID_HOME/build-tools/35.0.0"
    signer=$("$tools/apksigner" verify --print-certs "$apk" | awk '/^Signer #1 certificate SHA-256 digest:/ {print $NF}')
    expected=${BULLION_CERT_SHA256//:/}
    [[ "$signer" =~ ^[a-f0-9]{64}$ && "$signer" = "${expected,,}" ]]
    meta=$("$tools/aapt" dump badging "$apk")
    [[ "$meta" = *"package: name='in.rajeevstech.bullioniq' versionCode='$2'"* && "$meta" != *application-debuggable* ]]
    dir="apps/android/app/build/android-$2"
    mkdir -p "$dir"
    cp "$apk" "$dir/BullionIQ.apk"
    (cd "$dir" && sha256sum BullionIQ.apk > SHA256SUMS.txt)
    echo "Verified release in $dir"
    ;;
  *) echo 'Usage: bash scripts/android-release.sh init | build VERSION_CODE' >&2; exit 2;;
esac
