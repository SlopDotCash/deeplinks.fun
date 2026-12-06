#!/usr/bin/env bash
set -euo pipefail

source_commit=276d1ee5fa90b8f0d46ef42049aca2ce6325aa91
source_tag=mobile-ios-build/production/2.5.0/405429817d1117ad1248c5de64afe1b917f9ebb9
package_version=0.1.103
package_sha=ed663216ecd5c313914caad165fa2962388a03e481d64c35010bc896428c8b01
runtime=com.apple.CoreSimulator.SimRuntime.iOS-27-1
bundle_id=com.t3tools.t3code
# iPhone Duo exposes two internal displays. Display 1 is the primary LCD.
simulator_display=1

qa=$(mktemp -d "${RUNNER_TEMP}/t3-ios-250.XXXXXX")
evidence="${RUNNER_TEMP}/t3-ios-250-evidence"
mkdir -p "$evidence" "$qa/sdk"
simulator=""
checkpoint() {
  printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "$evidence/checkpoints.log"
}

simctl_logged() {
  local name=$1 limit=$2 result=0
  shift 2
  checkpoint "Start $name"
  python3 - "$limit" "$@" > "$evidence/$name.log" 2>&1 <<'PY' || result=$?
import subprocess
import sys

try:
    result = subprocess.run(['xcrun', 'simctl', *sys.argv[2:]], timeout=int(sys.argv[1]))
except subprocess.TimeoutExpired:
    print(f'simctl did not return within {sys.argv[1]} seconds', file=sys.stderr)
    sys.exit(124)
sys.exit(result.returncode)
PY
  checkpoint "Finish $name (exit $result)"
  if (( result != 0 )); then
    tail -15 "$evidence/$name.log" >&2
  fi
  return "$result"
}

cleanup() {
  local result=$?
  checkpoint "Finished QA script (exit $result)"
  if [[ -n "$simulator" ]]; then
    simctl_logged shutdown 30 shutdown "$simulator" || true
  fi
  return "$result"
}
trap cleanup EXIT

{
  printf 'Image: %s / %s\n' "${ImageOS:-unknown}" "${ImageVersion:-unknown}"
  sw_vers
  xcodebuild -version
  xcrun --sdk iphonesimulator --show-sdk-version
  pod --version
  df -h "$qa"
} | tee "$evidence/host.txt"
[[ $(uname -m) == arm64 ]]
[[ $(xcrun --sdk iphonesimulator --show-sdk-version) == 27.1 ]]
grep -qx 'Xcode 27.1' "$evidence/host.txt"
xcrun simctl list runtimes --json > "$evidence/runtimes.json"
jq -e --arg runtime "$runtime" 'any(.runtimes[]; .identifier == $runtime and .isAvailable)' "$evidence/runtimes.json"

xcrun simctl list devices available --json > "$qa/devices.json"
device_type=$(jq -er --arg runtime "$runtime" \
  '[.devices[$runtime][] | select(.name == "iPhone Duo") | .deviceTypeIdentifier][0]' "$qa/devices.json")
simulator=$(xcrun simctl create "T3 Code 2.5 link test" "$device_type" "$runtime")

release="https://github.com/SlopDotCash/deeplinks.fun/releases/download/v$package_version/agent-deeplinks.tgz"
curl -fsSL --proto '=https' --retry 1 --connect-timeout 12 --max-time 60 --max-filesize 600000 \
  "$release" -o "$qa/agent-deeplinks.tgz"
printf '%s  %s\n' "$package_sha" "$qa/agent-deeplinks.tgz" | shasum -a 256 -c
tar -xzf "$qa/agent-deeplinks.tgz" -C "$qa/sdk" --strip-components=1
href=$(node --input-type=module - "$qa/sdk" "$package_version" <<'JS'
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const [, , path, version] = process.argv;
const manifest = JSON.parse(await readFile(`${path}/package.json`, 'utf8'));
const { getAgentLink } = await import(pathToFileURL(`${path}/dist/index.js`));
assert.equal(manifest.version, version);
const href = getAgentLink('t3-code', 'ios', { action: 'add-environment' });
assert.equal(href, 't3code://settings/environment-new');
process.stdout.write(href);
JS
)
printf '%s\n' "$href" > "$evidence/sdk-url.txt"

git init -q "$qa/t3code"
git -C "$qa/t3code" fetch --depth=1 --no-tags https://github.com/pingdotgg/t3code.git "refs/tags/$source_tag"
git -C "$qa/t3code" checkout --quiet --detach FETCH_HEAD
[[ $(git -C "$qa/t3code" rev-parse HEAD) == "$source_commit" ]]
cd "$qa/t3code"
pnpm --filter '@t3tools/mobile...' install --frozen-lockfile --network-concurrency=6 2>&1 | tee "$evidence/install.log"
pnpm --filter @t3tools/mobile exec expo prebuild --platform ios --no-install 2>&1 | tee "$evidence/prebuild.log"

cd "$qa/t3code/apps/mobile/ios"
pod install 2>&1 | tee "$evidence/pods.log"
xcodebuild -workspace T3Code.xcworkspace -scheme T3Code -showdestinations \
  -derivedDataPath "$qa/build" 2>&1 | tee "$evidence/destinations.log"
grep -Fq "$simulator" "$evidence/destinations.log"
checkpoint 'Start Release simulator build'
if xcodebuild -workspace T3Code.xcworkspace -scheme T3Code -configuration Release \
  -destination "id=$simulator" -derivedDataPath "$qa/build" -jobs 2 -hideShellScriptEnvironment \
  ARCHS=arm64 ONLY_ACTIVE_ARCH=YES CODE_SIGNING_ALLOWED=NO COMPILER_INDEX_STORE_ENABLE=NO \
  build > "$evidence/build.log" 2>&1; then
  checkpoint 'Release simulator build succeeded'
else
  build_result=$?
  checkpoint "Release simulator build failed (exit $build_result)"
  tail -40 "$evidence/build.log" >&2
  exit "$build_result"
fi
git -C "$qa/t3code" diff --exit-code

app="$qa/build/Build/Products/Release-iphonesimulator/T3Code.app"
info="$app/Info.plist"
[[ $(plutil -extract CFBundleIdentifier raw "$info") == "$bundle_id" ]]
[[ $(plutil -extract CFBundleShortVersionString raw "$info") == 2.5.0 ]]
plutil -extract CFBundleURLTypes json -o - "$info" | jq -e 'any(.[]; .CFBundleURLSchemes | index("t3code") != null)'
executable=$(plutil -extract CFBundleExecutable raw "$info")
executable_sha=$(shasum -a 256 "$app/$executable" | awk '{print $1}')

cat > "$qa/ReadScreen.swift" <<'SWIFT'
import Foundation
import Vision

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
let image = URL(fileURLWithPath: CommandLine.arguments[1])
try VNImageRequestHandler(url: image).perform([request])
for result in request.results ?? [] {
    if let text = result.topCandidates(1).first?.string {
        print(text)
    }
}
SWIFT
swiftc -O "$qa/ReadScreen.swift" -o "$qa/read-screen"

simctl_logged boot 300 bootstatus "$simulator" -b

# Completion of bootstatus does not establish that SpringBoard and the simulator
# display can answer a request. Probe both before installing or delivering links.
ready=false
for attempt in {1..5}; do
  if simctl_logged "boot-processes-$attempt" 15 spawn "$simulator" launchctl list &&
     awk '$1 ~ /^[0-9]+$/ && $3 == "com.apple.SpringBoard" { found = 1 } END { exit !found }' "$evidence/boot-processes-$attempt.log" &&
     simctl_logged "boot-display-$attempt" 15 io "$simulator" screenshot --display="$simulator_display" "$evidence/pre-install.png" &&
     [[ -s "$evidence/pre-install.png" ]]; then
    ready=true
    break
  fi
  checkpoint 'Simulator readiness pending (SpringBoard or display unavailable)'
  sleep 2
done
if [[ "$ready" != true ]]; then
  checkpoint 'Simulator booted but did not report a ready SpringBoard and display'
  exit 1
fi

simctl_logged install 300 install "$simulator" "$app"
simctl_logged installed-app 30 get_app_container "$simulator" "$bundle_id" app
installed_app=$(cat "$evidence/installed-app.log")
installed_sha=$(shasum -a 256 "$installed_app/$executable" | awk '{print $1}')
if [[ "$installed_sha" != "$executable_sha" ]]; then
  checkpoint 'Installed simulator executable digest differs from the build'
  exit 1
fi
checkpoint 'Verified the installed simulator executable digest'

record_pid() {
  local name=$1
  simctl_logged "$name-processes" 15 spawn "$simulator" launchctl list
  current_pid=$(awk -v id="$bundle_id" \
    '$1 ~ /^[0-9]+$/ && index($3, "UIKitApplication:" id "[") == 1 { print $1 }' "$evidence/$name-processes.log")
  checkpoint "$name app PID: ${current_pid:-absent}"
}
capture() {
  local case_name=$1
  local expected_screen=$2
  local labels read_screen=false
  for attempt in {1..12}; do
    if ! simctl_logged "$case_name-screenshot-$attempt" 15 io "$simulator" screenshot --display="$simulator_display" "$qa/screen.png"; then
      sleep 1
      continue
    fi
    cp "$qa/screen.png" "$evidence/$case_name.png"
    if ! "$qa/read-screen" "$evidence/$case_name.png" > "$evidence/$case_name.txt" 2> "$evidence/$case_name-ocr.log"; then
      checkpoint "OCR failed for $case_name (attempt $attempt)"
      sleep 1
      continue
    fi
    read_screen=true
    labels=$(tr '\n' ' ' < "$evidence/$case_name.txt" | tr '[:upper:]' '[:lower:]')
    if [[ $expected_screen == form ]]; then
      if [[ "$labels" == *"add environment"* && "$labels" == *"address"* && "$labels" == *"pairing code"* ]]; then
        checkpoint "Observed $case_name form"
        return 0
      fi
    elif [[ "$labels" == *"settings"* && "$labels" != *"pairing code"* ]]; then
      checkpoint "Observed $case_name Settings baseline"
      return 0
    fi
    sleep 1
  done
  if [[ "$read_screen" == true ]]; then
    checkpoint "Screenshots and OCR succeeded but $case_name did not show the expected screen"
    cat "$evidence/$case_name.txt" >&2
  else
    checkpoint "No screenshot could be read for $case_name"
  fi
  return 1
}

record_pid cold-before
[[ -z "$current_pid" ]]
simctl_logged cold-openurl 45 openurl "$simulator" "$href"
capture cold-form form
record_pid cold-after
pid=$current_pid
[[ "$pid" =~ ^[0-9]+$ ]]
simctl_logged settings-openurl 45 openurl "$simulator" 't3code://settings'
capture warm-baseline settings
record_pid warm-before
[[ "$current_pid" == "$pid" ]]
simctl_logged warm-openurl 45 openurl "$simulator" "$href"
capture warm-form form
record_pid warm-after
[[ "$current_pid" == "$pid" ]]

jq -n --arg commit "$source_commit" --arg tag "$source_tag" --arg release "$release" \
  --arg packageSha "$package_sha" --arg href "$href" --arg executableSha "$executable_sha" \
  --arg runtime "$runtime" --arg deviceType "$device_type" --argjson pid "$pid" \
  '{
    sourceCommit: $commit, productionSourceTag: $tag, sdkTarball: $release,
    sdkTarballSha256: $packageSha, href: $href, simulatorExecutableSha256: $executableSha,
    runtime: $runtime, simulatorDeviceType: $deviceType, coldAppAbsentBeforeDispatch: true,
    warmSettingsBaselineObserved: true, samePidOnWarmDispatch: true, pid: $pid,
    visibleFormLabels: ["Add environment", "Address", "Pairing code"],
    appStoreBinaryInstalled: false, pairingAttempted: false
  }' > "$evidence/proof.json"
