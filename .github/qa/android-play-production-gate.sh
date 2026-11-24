#!/usr/bin/env bash
set -euo pipefail
scratch="$RUNNER_TEMP/play-production-gate"
evidence="$scratch/evidence"
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
export HOME="$scratch/sdk-home"
export ANDROID_AVD_HOME="$scratch/avd"
export ANDROID_USER_HOME="$HOME/.android"
mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_USER_HOME"
adb keygen "$ANDROID_USER_HOME/adbkey"
export ADB_VENDOR_KEYS="$ANDROID_USER_HOME/adbkey"
# The new hosted VM has no other Android devices. Start its adb server before the emulator loads the public key.
adb kill-server >/dev/null 2>&1 || true
adb start-server
serial=emulator-5554
adb_qa() { timeout 18s adb -s "$serial" "$@"; }
image='system-images;android-35;google_apis_playstore;x86_64'
name=DeeplinksPlayProductionQA
printf 'no\n' | avdmanager create avd --name "$name" --package "$image" --device pixel_6 --force
emulator -avd "$name" -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect \
  -memory 2700 -cores 2 >"$evidence/emulator.log" 2>&1 &
epid=$!
cleanup() {
  adb_qa emu kill >/dev/null 2>&1 || true
  kill "$epid" 2>/dev/null || true
  adb kill-server >/dev/null 2>&1 || true
  sed -E -i 's/Sending adb public key .*/Sending the generated QA adb public key/' "$evidence/emulator.log"
}

trap cleanup EXIT
booted=''
for attempt in {1..33}; do
  booted=$(timeout 3s adb -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)
  if [[ "$booted" == 1 ]]; then break; fi
  kill -0 "$epid"
  sleep 2
done
test "$booted" = 1
adb devices -l | tee "$evidence/device.txt"
adb_qa shell getprop ro.build.fingerprint | tee "$evidence/fingerprint.txt"
adb_qa shell pm path com.android.vending | tee "$evidence/play-store-installed.txt"
test -s "$evidence/play-store-installed.txt"
for app in com.openai.chatgpt com.anthropic.claude; do
  installed=$(adb_qa shell pm path "$app" 2>/dev/null | tr -d '\r' || true)
  test -z "$installed"
  printf '%s absent in the fresh official image\n' "$app" | tee -a "$evidence/production-apps.txt"
done
adb_qa shell input keyevent KEYCODE_WAKEUP
adb_qa shell wm dismiss-keyguard
observe() {
  local label=$1 target=$2
  adb_qa shell cmd package resolve-activity --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "$target" \
    | tee "$evidence/$label-resolver.txt"
  adb_qa shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "$target" \
    | tee "$evidence/$label-dispatch.txt"
  sleep 5
  adb_qa shell dumpsys activity activities | rg 'topResumedActivity|mResumedActivity' | tee "$evidence/$label-top-activity.txt" || true
  adb_qa exec-out screencap -p >"$evidence/$label.png"
  if adb_qa shell uiautomator dump /sdcard/deeplinks-qa-ui.xml; then
    adb_qa shell cat /sdcard/deeplinks-qa-ui.xml >"$evidence/$label-ui.xml"
    python3 - "$evidence/$label-ui.xml" <<'PY' | tee "$evidence/$label-visible.txt"
import sys
import xml.etree.ElementTree as ET
for node in ET.parse(sys.argv[1]).iter("node"):
    value = node.get("text") or node.get("content-desc")
    if value:
        print(value)
PY
  fi
}
claude=$(cat "$evidence/claude.url")
observe claude "$claude"
chatgpt=$(cat "$evidence/chatgpt.url")
curl -sS --proto '=https' --max-time 14 \
  -A 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Mobile Safari/537.36' \
  -D - -o /dev/null "$chatgpt" | awk '/^(HTTP\/|[Ll]ocation:)/' >"$evidence/chatgpt-vendor-redirect.txt"
destination=$(sed -nE 's/^[Ll]ocation:[[:space:]]*([^[:space:]]+).*/\1/p' "$evidence/chatgpt-vendor-redirect.txt" | head -1)
if [[ "$destination" == 'https://play.google.com/store/apps/details?id=com.openai.chatgpt' ]]; then
  observe chatgpt-vendor-fallback "$destination"
fi
