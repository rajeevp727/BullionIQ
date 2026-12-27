#!/usr/bin/env bash
set -euo pipefail

# Run on a Linux CI runner with KVM. In-app workspace smoke tests never send authentication messages.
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
# Use one private AVD location for both command-line tools and emulator. Runner
# image defaults can point avdmanager and emulator at different directories.
avd_root="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/bullioniq-avd.XXXXXX")"
export ANDROID_USER_HOME="$avd_root/.android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
export ANDROID_SDK_HOME="$avd_root"
mkdir -p "$ANDROID_AVD_HOME"
printf 'no\n' | "$avdmanager" create avd --force --name bullioniq-smoke \
  --package "system-images;android-35;google_apis;x86_64" \
  --path "$ANDROID_AVD_HOME/bullioniq-smoke.avd"
test -f "$ANDROID_AVD_HOME/bullioniq-smoke.avd/config.ini"
# Older CLI tools may write the descriptor outside ANDROID_AVD_HOME.
if [[ ! -f "$ANDROID_AVD_HOME/bullioniq-smoke.ini" ]]; then
  printf 'avd.ini.encoding=UTF-8\npath=%s\npath.rel=avd/bullioniq-smoke.avd\ntarget=android-35\n' \
    "$ANDROID_AVD_HOME/bullioniq-smoke.avd" > "$ANDROID_AVD_HOME/bullioniq-smoke.ini"
fi
emulator -list-avds | grep -Fx bullioniq-smoke
emulator -avd bullioniq-smoke -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -accel on -camera-back none -camera-front none -memory 2048 > /tmp/bullioniq-emulator.log 2>&1 &
emulator_pid=$!
cleanup() {
  local result=$?
  if (( result != 0 )); then tail -n 50 /tmp/bullioniq-emulator.log || true; fi
  adb emu kill >/dev/null 2>&1 || true
  kill "$emulator_pid" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# Fail immediately if the emulator exits instead of waiting for a dead device.
deadline=$((SECONDS + 240))
until adb devices | grep -Eq '^emulator-[0-9]+[[:space:]]+device$'; do
  kill -0 "$emulator_pid" 2>/dev/null || { echo 'Emulator exited before connecting.' >&2; exit 1; }
  (( SECONDS < deadline )) || { echo 'Emulator connection timed out.' >&2; exit 1; }
  sleep 4
done
timeout 240 bash -c 'until [[ "$(adb shell getprop sys.boot_completed | tr -d "\r")" == 1 ]]; do sleep 4; done'
adb shell input keyevent 82
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0
gradle --no-daemon "-PbullionSiteUrl=${SITE_URL:-}" connectedDebugAndroidTest
