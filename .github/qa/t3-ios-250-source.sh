#!/usr/bin/env bash
set -euo pipefail

source_commit=276d1ee5fa90b8f0d46ef42049aca2ce6325aa91
source_tag=mobile-ios-build/production/2.5.0/405429817d1117ad1248c5de64afe1b917f9ebb9
package_version=0.1.105
package_sha=08948d7da825cb647152952e2d8f783802eae0ccc109de6ef2dcde84818395a1
release="https://github.com/SlopDotCash/deeplinks.fun/releases/download/v$package_version/agent-deeplinks.tgz"
runtime=com.apple.CoreSimulator.SimRuntime.iOS-27-0
device_name='iPhone 17'
bundle_id=com.t3tools.t3code
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

qa=$(mktemp -d "${RUNNER_TEMP}/t3-ios-250.XXXXXX")
evidence="${RUNNER_TEMP}/t3-ios-250-evidence"
mkdir -p "$evidence" "$qa/sdk"
simulator=""
href=""
device_type=""
executable_sha=""
installed_sha=""
phase=setup
boot_exit=null
boot_finished=false
release_built=false
install_exit=null
container_exit=null
cold_openurl_exit=null
settings_openurl_exit=null
warm_openurl_exit=null
cold_form=false
settings_baseline=false
warm_form=false
cold_before_pid=unverified
cold_after_pid=unverified
warm_before_pid=unverified
warm_after_pid=unverified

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

capture() {
  local name=$1 expected=$2 attempt screenshot status labels
  for attempt in 1 2; do
    screenshot="$evidence/$name-$attempt.png"
    status=0
    simctl_logged "$name-screenshot-$attempt" 80 io "$simulator" screenshot "$screenshot" || status=$?
    if [[ "$status" != 0 && "$status" != 124 ]] || [[ ! -s "$screenshot" ]]; then
      continue
    fi
    if ! "$qa/check-png" "$screenshot" 2> "$evidence/$name-$attempt-decode.log"; then
      checkpoint "No complete iPhone 17 frame could be decoded for $name (attempt $attempt)"
      continue
    fi
    if ! tesseract "$screenshot" stdout --psm 11 > "$evidence/$name-$attempt.txt" 2> "$evidence/$name-$attempt-ocr.log"; then
      checkpoint "Tesseract could not read $name (attempt $attempt)"
      continue
    fi
    labels=$(tr '\n' ' ' < "$evidence/$name-$attempt.txt" | tr '[:upper:]' '[:lower:]')
    case "$expected" in
      form)
        [[ "$labels" == *"add environment"* && "$labels" == *"address"* && "$labels" == *"pairing code"* ]] || continue
        grep -Eiq '^[[:space:]]*code([[:space:]]+pairing[[:space:]]+code)?[[:space:]]*$' "$evidence/$name-$attempt.txt" || continue
        ;;
      settings)
        [[ "$labels" == *"settings"* && "$labels" == *"environments"* &&
           "$labels" == *"connections"* && "$labels" != *"pairing code"* ]] || continue
        ;;
    esac
    cp "$screenshot" "$evidence/$name.png"
    cp "$evidence/$name-$attempt.txt" "$evidence/$name.txt"
    printf '%s\n' "$status" > "$evidence/$name-screenshot-exit.txt"
    checkpoint "Observed $name from a fully decoded frame (screenshot command exit $status)"
    return 0
  done
  checkpoint "Did not observe the expected $name screen"
  return 1
}

record_pid() {
  local name=$1 candidates rpc_exit=0
  current_pid=unverified
  # iOS simulator apps are host processes. Match only this device's verified
  # installed executable, so the process list need not be saved in the artifact.
  candidates=$(ps axww -o pid=,command= | awk -v binary="$installed_app/$executable" '
    $1 ~ /^[0-9]+$/ {
      pid = $1
      sub(/^[[:space:]]*[0-9]+[[:space:]]+/, "")
      if ($0 == binary || index($0, binary " ") == 1) print pid
    }
  ')
  if [[ "$candidates" =~ ^[0-9]+$ ]]; then
    current_pid=$candidates
    printf 'installed-executable-host-ps\n' > "$evidence/$name-pid-source.txt"
  else
    simctl_logged "$name-processes" 65 spawn "$simulator" launchctl list || rpc_exit=$?
    candidates=$(awk -v id="$bundle_id" '
      $1 ~ /^[0-9]+$/ && index($3, "UIKitApplication:" id "[") == 1 { print $1 }
    ' "$evidence/$name-processes.log")
    if [[ "$candidates" =~ ^[0-9]+$ ]]; then
      current_pid=$candidates
    elif [[ -z "$candidates" && "$rpc_exit" == 0 ]] &&
         grep -Eq '^PID[[:space:]]+Status[[:space:]]+Label' "$evidence/$name-processes.log"; then
      current_pid=absent
    fi
    printf 'launchctl exit %s\n' "$rpc_exit" > "$evidence/$name-pid-source.txt"
  fi
  printf '%s\n' "$current_pid" > "$evidence/$name-pid.txt"
  checkpoint "$name app PID: $current_pid"
}

write_receipt() {
  jq -n --arg sourceCommit "$source_commit" --arg tag "$source_tag" --arg release "$release" \
    --arg packageSha "$package_sha" --arg href "$href" --arg runtime "$runtime" --arg deviceType "$device_type" \
    --arg phase "$phase" --arg executableSha "$executable_sha" --arg installedSha "$installed_sha" \
    --arg coldBefore "$cold_before_pid" --arg coldAfter "$cold_after_pid" \
    --arg warmBefore "$warm_before_pid" --arg warmAfter "$warm_after_pid" \
    --argjson bootExit "$boot_exit" --argjson bootFinished "$boot_finished" \
    --argjson built "$release_built" --argjson installExit "$install_exit" --argjson containerExit "$container_exit" \
    --argjson coldLink "$cold_openurl_exit" --argjson settingsLink "$settings_openurl_exit" --argjson warmLink "$warm_openurl_exit" \
    --argjson coldForm "$cold_form" --argjson baseline "$settings_baseline" --argjson warmForm "$warm_form" --argjson exit "$1" '
    {
      sourceCommit: $sourceCommit, productionSourceTag: $tag, sdkTarball: $release,
      sdkTarballSha256: $packageSha, href: $href, xcodeSdk: "27.1",
      runtime: $runtime, simulatorDeviceType: $deviceType,
      lastPhase: $phase, scriptExit: $exit,
      bootstatusExit: $bootExit, terminalBootFinished: $bootFinished,
      releaseBuilt: $built, simulatorExecutableSha256: $executableSha,
      installExit: $installExit, installedContainerCommandExit: $containerExit, installedExecutableSha256: $installedSha,
      cold: {beforePid: $coldBefore, openurlExit: $coldLink, formObserved: $coldForm, afterPid: $coldAfter},
      warm: {settingsOpenurlExit: $settingsLink, settingsObserved: $baseline, beforePid: $warmBefore,
             openurlExit: $warmLink, formObserved: $warmForm, afterPid: $warmAfter},
      nativeProofComplete: ($phase == "complete" and $exit == 0),
      appStoreBinaryInstalled: false, pairingAttempted: false
    }' > "$evidence/proof.json"
}

cleanup() {
  local result=$?
  checkpoint "Finished QA script in phase $phase (exit $result)"
  write_receipt "$result" || true
  if [[ -n "$simulator" ]]; then
    simctl_logged shutdown 25 shutdown "$simulator" || true
    simctl_logged delete 25 delete "$simulator" || true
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
  tesseract --version
  df -h "$qa"
} | tee "$evidence/host.txt"
[[ $(uname -m) == arm64 ]]
[[ $(xcrun --sdk iphonesimulator --show-sdk-version) == 27.1 ]]
grep -qx 'Xcode 27.1' "$evidence/host.txt"
simctl_logged runtimes 30 list runtimes --json
jq -e --arg runtime "$runtime" --arg name "$device_name" '
  .runtimes[]
  | select(.identifier == $runtime and .isAvailable)
  | .supportedDeviceTypes[]
  | select(.name == $name)
  | .identifier
' "$evidence/runtimes.log" > "$evidence/device-type.json"
device_type=$(jq -er . "$evidence/device-type.json")
simctl_logged available-devices 30 list devices available --json
jq -e --arg runtime "$runtime" --arg device "$device_type" '
  any(.devices[$runtime][]; .isAvailable and .deviceTypeIdentifier == $device)
' "$evidence/available-devices.log" > /dev/null
simctl_logged create 40 create "T3 Code 2.5 link test" "$device_type" "$runtime"
created=$(cat "$evidence/create.log")
[[ "$created" =~ ^[[:xdigit:]-]{36}$ ]]
simulator=$created

phase=build
curl -fsSL --proto '=https' --proto-redir '=https' --retry 1 --connect-timeout 12 --max-time 60 --max-filesize 600000 \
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
  release_built=true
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

phase='simulator-readiness'
swiftc -O "$script_dir/t3-ios-250-screen.swift" -o "$qa/check-png"
boot_exit=0
simctl_logged boot 240 bootstatus "$simulator" -b || boot_exit=$?
awk '
  /isTerminal=YES/ { status = $0; getline; message = $0 }
  END { if (status) { print status; print message } }
' "$evidence/boot.log" | tee "$evidence/boot-terminal.txt"
if [[ "$boot_exit" == 0 ]] && grep -Eq '^[[:space:]]*Finished[[:space:]]*$' "$evidence/boot-terminal.txt"; then
  boot_finished=true
fi
if [[ "$boot_finished" != true ]]; then
  checkpoint 'Simulator did not report a successful terminal boot status'
  exit 1
fi
checkpoint 'Observed successful terminal boot. Proceeding to install.'

phase=install
install_exit=0
simctl_logged simulator-install 240 install "$simulator" "$app" || install_exit=$?
container_exit=0
simctl_logged installed-app 90 get_app_container "$simulator" "$bundle_id" app || container_exit=$?
simulator_bundle_root="$HOME/Library/Developer/CoreSimulator/Devices/$simulator/data/Containers/Bundle/Application"
installed_app=$(awk -v root="$simulator_bundle_root/" 'index($0, root) == 1 { print; exit }' "$evidence/installed-app.log")
if [[ ! -f "$installed_app/$executable" && -d "$simulator_bundle_root" ]]; then
  installed_candidates=$(find "$simulator_bundle_root" -mindepth 2 -maxdepth 2 -type d -name 'T3Code.app')
  if [[ -n "$installed_candidates" && "$installed_candidates" != *$'\n'* ]]; then
    installed_app=$installed_candidates
    checkpoint 'Found the installed bundle on the owned simulator after the container query did not return a usable path'
  fi
fi
if [[ "$installed_app" != "$simulator_bundle_root/"* || ! -f "$installed_app/$executable" ]]; then
  checkpoint 'No installed simulator executable was available to verify'
  exit 1
fi
installed_sha=$(shasum -a 256 "$installed_app/$executable" | awk '{print $1}')
if [[ "$installed_sha" != "$executable_sha" ]]; then
  checkpoint 'Installed simulator executable digest differs from the build'
  exit 1
fi
checkpoint 'Verified the installed simulator executable digest'

phase='cold-link'
record_pid cold-before
cold_before_pid=$current_pid
cold_openurl_exit=0
printf '%s\n' "$href" > "$evidence/cold-openurl.uri.txt"
simctl_logged cold-openurl 100 openurl "$simulator" "$href" || cold_openurl_exit=$?
if capture cold-form form; then cold_form=true; fi
record_pid cold-after
cold_after_pid=$current_pid

if [[ ! "$cold_after_pid" =~ ^[0-9]+$ ]]; then
  checkpoint 'The first dispatch did not establish a running T3 Code process for a warm attempt'
  exit 1
fi
if [[ "$cold_form" != true ]]; then
  checkpoint 'The cold form remains unverified. The identified T3 Code process permits a separate warm attempt.'
fi

phase='warm-baseline'
settings_openurl_exit=0
printf '%s\n' 't3code://settings' > "$evidence/settings-openurl.uri.txt"
simctl_logged settings-openurl 100 openurl "$simulator" 't3code://settings' || settings_openurl_exit=$?
if capture warm-baseline settings; then settings_baseline=true; fi
record_pid warm-before
warm_before_pid=$current_pid
if [[ "$settings_openurl_exit" != 0 || "$warm_before_pid" != "$cold_after_pid" ]]; then
  checkpoint 'Warm dispatch requires a successful Settings command and the same identified T3 Code process'
  exit 1
fi
if [[ "$settings_baseline" != true ]]; then
  checkpoint 'The Settings screen remains unverified. The Settings command and running process are confirmed.'
fi

phase='warm-link'
warm_openurl_exit=0
printf '%s\n' "$href" > "$evidence/warm-openurl.uri.txt"
simctl_logged warm-openurl 100 openurl "$simulator" "$href" || warm_openurl_exit=$?
if capture warm-form form; then warm_form=true; fi
record_pid warm-after
warm_after_pid=$current_pid

if [[ "$cold_before_pid" == absent && "$cold_after_pid" =~ ^[0-9]+$ &&
      "$cold_after_pid" == "$warm_before_pid" && "$warm_before_pid" == "$warm_after_pid" &&
      "$cold_openurl_exit" == 0 && "$settings_openurl_exit" == 0 && "$warm_openurl_exit" == 0 &&
      "$cold_form" == true && "$settings_baseline" == true && "$warm_form" == true ]]; then
  phase=complete
else
  checkpoint 'One or more link, screen or process checkpoints remain incomplete'
  exit 1
fi
