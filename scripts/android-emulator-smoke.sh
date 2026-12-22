#!/usr/bin/env bash
set -euo pipefail

# Run on a Linux CI runner with KVM. Synthetic launcher tests never tap Open or sign in.
: "${ANDROID_HOME:?ANDROID_HOME must identify an installed Android SDK}"
sdkmanager="${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager"
if [[ ! -x "$sdkmanager" ]]; then
  sdkmanager="$(find "${ANDROID_HOME}/cmdline-tools" -type f -path '*/bin/sdkmanager' | sort -V | tail -n 1)"
fi
test -x "$sdkmanager"
avdmanager="$(dirname "$sdkmanager")/avdmanager"
test -x "$avdmanager"

# No paid emulator service; the standard hosted runner must expose KVM.
test -c /dev/kvm || { echo 'KVM unavailable; Android emulator smoke cannot be certified.' >&2; exit 1; }
if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
  sudo chgrp "$(id -gn)" /dev/kvm
  sudo chmod g+rw /dev/kvm
fi

"$sdkmanager" "emulator" "platform-tools" "system-images;android-35;google_apis;x86_64"
export PATH="${ANDROID_HOME}/emulator:${ANDROID_HOME}/platform-tools:$PATH"
printf 'no\n' | "$avdmanager" create avd --force --name bullioniq-smoke --package "system-images;android-35;google_apis;x86_64"
emulator -avd bullioniq-smoke -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -accel on -camera-back none -camera-front none -memory 2048 > /tmp/bullioniq-emulator.log 2>&1 &
emulator_pid=$!
cleanup() {
  local result=$?
  if (( result != 0 )); then tail -n 50 /tmp/bullioniq-emulator.log || true; fi
  adb emu kill >/dev/null 2>&1 || true
  kill "$emulator_pid" >/dev/null 2>&1 || true
}
trap cleanup EXIT

timeout 240 adb wait-for-device
timeout 240 bash -c 'until [[ "$(adb shell getprop sys.boot_completed | tr -d "\r")" == 1 ]]; do sleep 4; done'
adb shell input keyevent 82
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
gradle --no-daemon "-PbullionSiteUrl=${SITE_URL:-}" connectedDebugAndroidTest
