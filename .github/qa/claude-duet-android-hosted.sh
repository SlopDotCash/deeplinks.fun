#!/bin/bash
set -euo pipefail
umask 077
qa="${RUNNER_TEMP:?}/claude-duet-android"
image=${GUEST_IMAGE:?}
network=duet-handoff-net
bridge=duethandoff0
device=duet-handoff
mkdir -p "$qa"/{adb-home,data}
export ANDROID_USER_HOME="$qa/adb-home"
adb="$qa/owned-adb"
cat > "$adb" <<'ADB'
#!/bin/bash
exec /usr/bin/adb -P 5038 "$@"
ADB
chmod 700 "$adb"
serial=
booted=0
container_created=0
network_created=0
egress_guard=0
declare -a public_allow=()
guest_ip=
dns_started=0

close_domain_network() {
  for endpoint in "${public_allow[@]}"; do
    read -r ip tcp_port <<<"$endpoint"
    sudo iptables -D DOCKER-USER -i "$bridge" -s "$guest_ip" -d "$ip" -p tcp --dport "$tcp_port" -j RETURN || true
    sudo iptables -t nat -D POSTROUTING -s "$guest_ip" -d "$ip" -p tcp --dport "$tcp_port" -j MASQUERADE || true
  done
  public_allow=()
  if [[ "$dns_started" == 1 ]]; then
    sudo kill "$(cat "$qa/domain-dns.pid")" 2>/dev/null || true
    dns_started=0
  fi
}

finish() {
  close_domain_network
  if [[ "$container_created" == 1 ]]; then
    docker logs --tail 120 "$device" > "$qa/evidence/container-boot.log" 2>&1 || true
    if [[ "$booted" == 0 ]]; then
      docker inspect --format '{{json .State}}' "$device" > "$qa/evidence/boot-container-state.json" 2>&1 || true
      {
        for key in sys.boot_completed init.svc.adbd ro.product.cpu.abi ro.boot.use_memfd dev.bootcomplete; do
          printf '%s: ' "$key"
          timeout 4 docker exec "$device" /system/bin/getprop "$key" || true
        done
        docker port "$device" 5555/tcp || true
        grep -E "^([* ]|cannot|failed|connected|already)" "$qa/adb-connect.log" || true
      } > "$qa/evidence/boot-guest-and-transport.txt" 2>&1
      timeout 8 docker exec "$device" /system/bin/logcat -b main -b system -b crash -d -t 160 \
        > "$qa/evidence/boot-guest-logcat.txt" 2>&1 || true
      timeout 8 docker exec "$device" /system/bin/logcat -b crash -d -t 80 \
        > "$qa/evidence/boot-guest-crash.txt" 2>&1 || true
    fi
    docker rm -f "$device" >/dev/null 2>&1 || true
  fi
  if [[ "$egress_guard" == 1 ]]; then
    sudo iptables -D DOCKER-USER -i "$bridge" -j REJECT || true
  fi
  if [[ "$network_created" == 1 ]]; then docker network rm "$network" >/dev/null 2>&1 || true; fi
  "$adb" kill-server >/dev/null 2>&1 || true
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
test "$(uname -m)" = aarch64
test "$(docker image inspect --format '{{.Architecture}}' "$image")" = arm64
test -z "$(docker ps -aq --filter "name=^/${device}$")"
"$adb" start-server >/dev/null
test -z "$("$adb" devices | awk 'NR > 1 && NF {print $1}')"
docker network create --driver bridge --ipv6=false \
  --opt "com.docker.network.bridge.name=$bridge" \
  --opt com.docker.network.bridge.enable_ip_masquerade=false "$network" > /dev/null
network_created=1
test "$(docker network inspect --format '{{.EnableIPv6}}' "$network")" = false
sudo iptables -I DOCKER-USER 1 -i "$bridge" -j REJECT
egress_guard=1
sudo iptables -C DOCKER-USER -i "$bridge" -j REJECT
dns_gateway=$(docker network inspect --format '{{(index .IPAM.Config 0).Gateway}}' "$network")
docker run -d --name "$device" --platform linux/arm64 --privileged --network "$network" \
  --dns "$dns_gateway" --publish 127.0.0.1:5555:5555 \
  --mount "type=bind,src=$qa/data,dst=/data" "$image" \
  androidboot.use_memfd=1 androidboot.redroid_gpu_mode=guest \
  androidboot.redroid_net_ndns=1 "androidboot.redroid_net_dns1=$dns_gateway" \
  androidboot.redroid_width=540 androidboot.redroid_height=1200 androidboot.redroid_dpi=210 > /dev/null
container_created=1
test "$(docker port "$device" 5555/tcp)" = 127.0.0.1:5555
guest_ip=$(docker inspect --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$device")
python3 - "$guest_ip" "$dns_gateway" <<'PYIP'
import ipaddress, sys
for value in sys.argv[1:]:
    address = ipaddress.ip_address(value)
    assert address.is_private and address.version == 4
PYIP
printf '%s\n' "Loopback-only ADB published. Forwarded egress from the dedicated IPv4 bridge is denied." \
  | tee "$qa/evidence/transport-boundary.txt"
serial=127.0.0.1:5555
end=$((SECONDS + 165))
while (( SECONDS < end )); do
  test "$(docker inspect --format '{{.State.Running}}' "$device")" = true
  if [[ $(timeout 3 docker exec "$device" /system/bin/getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true) == 1 ]]; then
    timeout 4 "$adb" connect "$serial" > "$qa/adb-connect.log" 2>&1 || true
    if [[ $(timeout 4 "$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true) == 1 ]]; then
      booted=1
      break
    fi
  fi
  sleep 3
done
test "$booted" = 1
printf '%s\n' 'Android reported completed boot through direct guest inspection and ADB.'
test "$("$adb" devices | awk 'NR > 1 && NF {print $1,$2}')" = "$serial device"
test "$("$adb" -s "$serial" shell uname -m | tr -d '\r')" = aarch64
test "$("$adb" -s "$serial" shell getprop ro.build.version.sdk | tr -d '\r')" = 35
guest_abi=$("$adb" -s "$serial" shell getprop ro.product.cpu.abi | tr -d '\r')
native_bridge=$("$adb" -s "$serial" shell getprop ro.dalvik.vm.native.bridge | tr -d '\r')
test "$guest_abi" = arm64-v8a
test -z "$native_bridge" || test "$native_bridge" = 0
{
  printf 'guestArchitecture=aarch64\nsdk=35\nprimaryCpuAbi=%s\nbridge=%s\n' "$guest_abi" "${native_bridge:-none}"
  "$adb" -s "$serial" shell getprop ro.product.cpu.abilist
  "$adb" -s "$serial" shell id
} | tee "$qa/evidence/android-runtime.txt"
function a { timeout 16 "$adb" -s "$serial" "$@" </dev/null; }
a shell settings put global window_animation_scale 0
a shell settings put global transition_animation_scale 0
a shell settings put global animator_duration_scale 0
a shell input keyevent KEYCODE_WAKEUP
a shell wm dismiss-keyguard || true
pkg=com.anthropic.aibo
href=$(cat "$qa/evidence/request.txt")
test "$href" = https://claude.ai/duet
if a shell pm path "$pkg" | grep -q '^package:'; then exit 26; fi
browser=org.mozilla.firefox
timeout 100 "$adb" -s "$serial" install --no-incremental "$qa/firefox.apk"
a shell dumpsys package "$browser" | awk '/versionName=|versionCode=/ && !seen[$0]++' > "$qa/evidence/firefox-version.txt"
grep -Fq 'versionName=158.0.2' "$qa/evidence/firefox-version.txt"
a shell cmd package query-activities --brief -a android.intent.action.MAIN \
  -c android.intent.category.APP_BROWSER > "$qa/evidence/browser-candidates.txt" 2>&1 || true
a shell dumpsys role | awk '/android.app.role.BROWSER|org.mozilla.firefox/{print}' > "$qa/evidence/browser-role.txt"
a shell cmd package query-activities --brief -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE -d "$href" > "$qa/evidence/before-install-candidates.txt" 2>&1 || true
timeout 110 "$adb" -s "$serial" install-multiple --no-incremental "$qa"/apk/*.apk
a shell dumpsys package "$pkg" | awk '/versionName=|versionCode=/ && !seen[$0]++' > "$qa/evidence/installed-version.txt"
grep -Fq 'versionName=1.261201.8' "$qa/evidence/installed-version.txt"
grep -Fq 'versionCode=26120108 ' "$qa/evidence/installed-version.txt"
a shell pm path "$pkg" | sed -E 's@^.*/@@' > "$qa/evidence/installed-splits.txt"
for split in base.apk split_config.arm64_v8a.apk split_config.hdpi.apk; do
  grep -qxF "$split" "$qa/evidence/installed-splits.txt"
done
a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/app-links-before.txt"
if a shell pidof "$pkg"; then exit 27; fi
a shell pm path com.android.statementservice | tee "$qa/evidence/stock-verifier.txt"
grep -Eq '^package:/system(_ext)?/' "$qa/evidence/stock-verifier.txt"

{
  for target in 'claude.ai 443' 'claude.com 443' 'api.anthropic.com 443' 'connectivitycheck.gstatic.com 80' 'www.google.com 443' 'www.gstatic.com 443'; do
    read -r domain tcp_port <<<"$target"
    if addresses=$(getent ahostsv4 "$domain"); then
      awk -v domain="$domain" -v port="$tcp_port" '{print domain,port,$1}' <<<"$addresses" | sort -u
    fi
  done
} > "$qa/evidence/domain-network-allowlist.txt"
python3 - "$qa/evidence/domain-network-allowlist.txt" <<'PYALLOW'
import ipaddress, pathlib, sys
rows = [line.split() for line in pathlib.Path(sys.argv[1]).read_text().splitlines()]
assert {"claude.ai"} <= {row[0] for row in rows}
for _, _, value in rows:
    address = ipaddress.ip_address(value)
    assert address.version == 4 and address.is_global
PYALLOW
dns_args=()
while read -r domain tcp_port ip; do
  dns_args+=("--host-record=$domain,$ip")
  public_allow+=("$ip $tcp_port")
  sudo iptables -t nat -A POSTROUTING -s "$guest_ip" -d "$ip" -p tcp --dport "$tcp_port" -j MASQUERADE
  sudo iptables -I DOCKER-USER 1 -i "$bridge" -s "$guest_ip" -d "$ip" -p tcp --dport "$tcp_port" -j RETURN
done < "$qa/evidence/domain-network-allowlist.txt"
sudo dnsmasq --conf-file=/dev/null --listen-address="$dns_gateway" --bind-interfaces \
  --no-resolv --no-hosts --pid-file="$qa/domain-dns.pid" "${dns_args[@]}"
dns_started=1
a shell pm verify-app-links --re-verify "$pkg"
end=$((SECONDS + 110))
while (( SECONDS < end )); do
  a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/app-links-verified.txt"
  if grep -Eq '^ +claude[.]ai: verified' "$qa/evidence/app-links-verified.txt"; then break; fi
  sleep 4
done
a shell pm get-app-link-owners --user 0 claude.ai > "$qa/evidence/claude.ai-owners.txt" 2>&1 || true
sudo iptables -C DOCKER-USER -i "$bridge" -j REJECT
printf '%s\n' 'First-party Claude hosts and stock Android network validation allowed. No account or message interaction.' >> "$qa/evidence/transport-boundary.txt"

grep -Eq '^ +claude[.]ai: verified' "$qa/evidence/app-links-verified.txt"
a shell am force-stop "$pkg"
if a shell pidof "$pkg"; then exit 28; fi
a shell cmd package resolve-activity --brief -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE -d "$href" > "$qa/evidence/stock-resolve.txt" 2>&1 || true
a shell cmd package query-activities --brief -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE -d "$href" > "$qa/evidence/stock-candidates.txt" 2>&1
grep -Fq "$pkg/com.anthropic.claude.aibo.app.AiboMessagesLinkActivity" "$qa/evidence/stock-candidates.txt"
gate='sign[ -]?in|log[ -]?in|continue with (Google|Apple|email)|invitation|invite|waitlist'

observe() {
  local label=$1 visible='' browser_visible='' end
  end=$((SECONDS + 35))
  while (( SECONDS < end )); do
    {
      printf 'elapsed_s=%s\n' "$SECONDS"
      a shell pidof "$pkg" || true
      a shell dumpsys activity activities | awk '/topResumedActivity|mResumedActivity/{print}'
    } >> "$qa/evidence/$label-timeline.txt"
    if a shell uiautomator dump /data/local/tmp/duet-handoff.xml >/dev/null 2>&1; then
      a pull /data/local/tmp/duet-handoff.xml "$qa/evidence/$label-ui.xml" >/dev/null
      python3 - "$qa/evidence/$label-ui.xml" "$qa/evidence/$label" "$pkg" "$browser" <<'PYUI'
from pathlib import Path
import sys
import xml.etree.ElementTree as xml

path, prefix, duet, firefox = sys.argv[1:]
root = xml.parse(path)
for package, suffix in [(duet, "visible-text"), (firefox, "browser-text")]:
    texts = dict.fromkeys(node.attrib.get("text") or node.attrib.get("content-desc")
                          for node in root.iter("node") if node.attrib.get("package") == package)
    Path(f"{prefix}-{suffix}.txt").write_text("\n".join(text for text in texts if text) + "\n")
PYUI
      visible=$(cat "$qa/evidence/$label-visible-text.txt")
      browser_visible=$(cat "$qa/evidence/$label-browser-text.txt")
      if grep -Eiq "$gate" <<<"$visible" ||
        grep -Eiq 'Firefox|just a moment|claude|private browsing|start browsing' <<<"$browser_visible"; then
        break
      fi
    fi
    sleep 1
  done
  printf '%s\n' "$visible" > "$qa/evidence/$label-visible-text.txt"
  printf '%s\n' "$browser_visible" > "$qa/evidence/$label-browser-text.txt"
  a shell dumpsys activity activities | awk '/topResumedActivity|mResumedActivity/{print}' > "$qa/evidence/$label-resumed.txt"
  a exec-out screencap -p > "$qa/evidence/$label.png"
  test -s "$qa/evidence/$label.png"
  a logcat -v threadtime -b crash -d -t 150 > "$qa/evidence/$label-crash.txt" 2>&1 || true
  a logcat -v threadtime -b events -d -t 1200 | awk -v pkg="$pkg" -v browser="$browser" 'index($0,pkg)>0 || index($0,browser)>0' > "$qa/evidence/$label-package-events.txt" || true
  a logcat -v threadtime -b main -b system -d -t 1200 | awk -v pkg="$pkg" -v browser="$browser" -v tag='AiboMessagesLinkActivity' 'index($0,pkg)>0 || index($0,tag)>0 || index($0,browser)>0' \
    > "$qa/evidence/$label-package-log.txt" || true
  cat "$qa/evidence/$label-start.txt" "$qa/evidence/$label-resumed.txt" "$qa/evidence/$label-visible-text.txt" "$qa/evidence/$label-browser-text.txt"
}

a logcat -b crash -b events -b main -b system -c
a shell am start -W -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE -d "$href" > "$qa/evidence/cold-start.txt" 2>&1
grep -Fq 'Status: ok' "$qa/evidence/cold-start.txt"
grep -Fq "$pkg/" "$qa/evidence/cold-start.txt"
observe cold
if grep -Fq "$pkg/" "$qa/evidence/cold-resumed.txt" && grep -Eiq "$gate" "$qa/evidence/cold-visible-text.txt"; then
  exit 0
fi

# Compare an ordinary launcher entry without completing any setup.
a shell am force-stop "$pkg"
a logcat -b crash -b events -b main -b system -c
a shell cmd package resolve-activity --brief -a android.intent.action.MAIN \
  -c android.intent.category.LAUNCHER -p "$pkg" > "$qa/evidence/launcher-resolve.txt" 2>&1 || true
launcher=$(tail -n 1 "$qa/evidence/launcher-resolve.txt")
test "$launcher" = "$pkg/com.anthropic.claude.aibo.app.AiboLauncherActivity"
a shell am start -W -a android.intent.action.MAIN \
  -c android.intent.category.LAUNCHER -n "$launcher" > "$qa/evidence/launcher-start.txt" 2>&1 || true
observe launcher
if grep -Fq "$browser/" "$qa/evidence/cold-resumed.txt" && test -n "$(cat "$qa/evidence/cold-browser-text.txt")"; then
  printf '%s\n' 'The untargeted App Link entered Duet and ended in the installed Firefox browser.'
  exit 0
fi
if ! grep -Fq "$pkg/" "$qa/evidence/launcher-resumed.txt"; then exit 1; fi

# A second App Link uses the open signed-out app only when the control produced one.
a logcat -b crash -b events -b main -b system -c
a shell am start -W -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE -d "$href" > "$qa/evidence/warm-start.txt" 2>&1
observe warm
grep -Fq 'Status: ok' "$qa/evidence/warm-start.txt"
grep -Fq "$pkg/" "$qa/evidence/warm-start.txt"
grep -Fq "$pkg/" "$qa/evidence/warm-resumed.txt"
grep -Eiq "$gate" "$qa/evidence/warm-visible-text.txt"
