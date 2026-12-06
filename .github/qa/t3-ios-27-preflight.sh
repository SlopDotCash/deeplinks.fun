#!/usr/bin/env bash
set -euo pipefail

runtime=com.apple.CoreSimulator.SimRuntime.iOS-27-0
device_name='iPhone 17'
evidence="$RUNNER_TEMP/t3-ios-27-preflight"
mkdir -p "$evidence"
simulator=""

checkpoint() {
  printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "$evidence/checkpoints.log"
}

bounded() {
  local label=$1 limit=$2 status=0
  shift 2
  checkpoint "Start $label"
  python3 - "$limit" "$@" > "$evidence/$label.log" 2>&1 <<'PY' || status=$?
import subprocess
import sys

try:
    result = subprocess.run(sys.argv[2:], timeout=int(sys.argv[1]), check=False)
except subprocess.TimeoutExpired:
    print(f"Command exceeded {sys.argv[1]} seconds", file=sys.stderr)
    sys.exit(124)
sys.exit(result.returncode)
PY
  checkpoint "Finish $label (exit $status)"
  if (( status != 0 )); then
    tail -15 "$evidence/$label.log" >&2
  fi
  return "$status"
}

cleanup() {
  local status=$?
  checkpoint "Preflight exit $status"
  if [[ -n "$simulator" ]]; then
    bounded shutdown 15 xcrun simctl shutdown "$simulator" || true
    bounded delete 15 xcrun simctl delete "$simulator" || true
  fi
}
trap cleanup EXIT

{
  printf 'Runner image: %s / %s\n' "${ImageOS:-unknown}" "${ImageVersion:-unknown}"
  sw_vers
  uname -m
  xcodebuild -version
  xcrun --sdk iphonesimulator --show-sdk-version
} > "$evidence/host.txt"
cat "$evidence/host.txt"
[[ $(uname -m) == arm64 ]]
grep -qx 'Xcode 27.1' "$evidence/host.txt"

bounded runtimes 20 xcrun simctl list runtimes --json
jq -e --arg runtime "$runtime" --arg device "$device_name" '
  .runtimes[]
  | select(.identifier == $runtime and .isAvailable)
  | .supportedDeviceTypes[]
  | select(.name == $device)
  | .identifier
' "$evidence/runtimes.log" > "$evidence/device-from-runtime.json"
device_type=$(jq -er . "$evidence/device-from-runtime.json")

bounded available-devices 20 xcrun simctl list devices available --json
jq -e --arg runtime "$runtime" --arg device "$device_type" '
  any(.devices[$runtime][]; .isAvailable and .deviceTypeIdentifier == $device)
' "$evidence/available-devices.log" > /dev/null

bounded create 30 xcrun simctl create "T3 iOS preflight $GITHUB_RUN_ID" "$device_type" "$runtime"
created=$(cat "$evidence/create.log")
[[ "$created" =~ ^[[:xdigit:]-]{36}$ ]]
simulator=$created

boot_exit=0
bounded boot 180 xcrun simctl bootstatus "$simulator" -b || boot_exit=$?
awk '
  /isTerminal=YES/ { status = $0; getline; message = $0 }
  END { if (status) { print status; print message } }
' "$evidence/boot.log" | tee "$evidence/boot-terminal.txt"

process_ready=false
display_ready=false
for attempt in 1 2; do
  # Always run the first display probe, even if the process RPC times out.
  if [[ "$process_ready" == false ]] &&
     bounded "springboard-$attempt" 20 xcrun simctl spawn "$simulator" launchctl list &&
     awk '$1 ~ /^[0-9]+$/ && $3 == "com.apple.SpringBoard" { print; found = 1 } END { exit !found }' \
       "$evidence/springboard-$attempt.log" > "$evidence/springboard.txt"; then
    process_ready=true
  fi
  if [[ "$display_ready" == false ]] &&
     bounded "screenshot-$attempt" 20 xcrun simctl io "$simulator" screenshot "$evidence/preflight-$attempt.png" &&
     [[ -s "$evidence/preflight-$attempt.png" ]] &&
     sips -g pixelWidth -g pixelHeight "$evidence/preflight-$attempt.png" > "$evidence/display-size.txt"; then
    display_ready=true
  fi
  if [[ "$process_ready" == true && "$display_ready" == true ]]; then
    break
  fi
done

boot_finished=false
if [[ "$boot_exit" == 0 ]] && grep -Eq '^[[:space:]]*Finished[[:space:]]*$' "$evidence/boot-terminal.txt"; then
  boot_finished=true
fi
jq -n --arg runtime "$runtime" --arg deviceType "$device_type" --argjson bootExit "$boot_exit" \
  --argjson bootFinished "$boot_finished" --argjson springBoard "$process_ready" --argjson display "$display_ready" \
  '{runtime: $runtime, deviceType: $deviceType, bootstatusExit: $bootExit, bootFinished: $bootFinished,
    springBoardObserved: $springBoard, displayCaptureObserved: $display, t3CodeBuilt: false, t3CodeInstalled: false}' \
  > "$evidence/preflight.json"

if [[ "$boot_finished" != true || "$process_ready" != true || "$display_ready" != true ]]; then
  bounded coresimulator 20 /usr/bin/log show --last 8m --style compact \
    --predicate 'process == "CoreSimulatorService" OR process == "simdiskimaged"' || true
  checkpoint 'Simulator readiness failed before any T3 Code build or install'
  exit 1
fi
checkpoint 'Observed successful boot, running SpringBoard, and a readable simulator display'
