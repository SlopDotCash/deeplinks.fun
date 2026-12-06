#!/bin/bash
set -euo pipefail
umask 077
qa=$1
image='docker.io/redroid/redroid@sha256:dc2024a999dd0acb1112a23cddc9537ec8cb60a0dbe5a87ce9fbd75a2f5e94d2'
network=agent-native-arm-qa-net
bridge=agentarmqa0
device=agent-native-arm-qa-device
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
a shell input keyevent KEYCODE_WAKEUP
a shell wm dismiss-keyguard || true
pkg=com.moonshot.kimichat
while IFS=$'\t' read -r label href; do
  a shell cmd package query-activities --brief -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-before-install.txt" 2>&1 || true
done < "$qa/evidence/links.tsv"

timeout 100 "$adb" -s "$serial" install --no-incremental "$qa/kimi.apk" \
  | tee "$qa/evidence/install.txt"
a shell dumpsys package "$pkg" | awk '/versionName=|versionCode=/ && !seen[$0]++' \
  > "$qa/evidence/installed-app.txt"
grep -Fq 'versionName=3.2.0' "$qa/evidence/installed-app.txt"
grep -Fq 'versionCode=391 ' "$qa/evidence/installed-app.txt"
a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/domain-before.txt"
a shell pm path com.android.statementservice > "$qa/evidence/stock-verifier.txt"
grep -Eq '^package:/system(_ext)?/' "$qa/evidence/stock-verifier.txt"

{
  for target in 'www.kimi.ai 443' 'www.kimi.com 443' 'statics.moonshot.cn 443' 'statics.kimi.ai 443' 'kimi-img.moonshot.cn 443' 'kimi-web-img.moonshot.cn 443' 'kimi-file.kimi.ai 443' 'kimi.onelink.me 443' 'appsupport.moonshot.cn 443' 'appsupport.kimi.ai 443'; do
    read -r domain tcp_port <<<"$target"
    if addresses=$(getent ahostsv4 "$domain"); then
      awk -v domain="$domain" -v port="$tcp_port" '{print domain,port,$1}' <<<"$addresses" | sort -u
    fi
  done
} > "$qa/evidence/domain-network-allowlist.txt"
python3 - "$qa/evidence/domain-network-allowlist.txt" <<'PYALLOW'
import ipaddress, pathlib, sys
rows = [line.split() for line in pathlib.Path(sys.argv[1]).read_text().splitlines()]
assert {"www.kimi.ai", "www.kimi.com", "statics.moonshot.cn"} <= {row[0] for row in rows}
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
browser=org.chromium.webview_shell
activity="$browser/.WebViewBrowserActivity"
a shell pm path "$browser" > "$qa/evidence/stock-browser.txt"
grep -Eq '^package:/system(_ext)?/' "$qa/evidence/stock-browser.txt"
a shell dumpsys package "$browser" | awk '/versionName=|versionCode=/ && !seen[$0]++' \
  >> "$qa/evidence/stock-browser.txt"
a shell dumpsys webviewupdate > "$qa/evidence/webview-provider.txt"

function resolve {
  local method=$1 href=$2
  shift 2
  a shell cmd package "$method" --brief -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" "$@"
}

function browser_state {
  a shell dumpsys activity activities | awk '/topResumedActivity|mResumedActivity/'
}

function app_stopped {
  test -z "$(a shell pidof "$pkg" | tr -d '\r')"
}

printf 'label\tvisible_banner\tpost_tap_process\tpost_tap_activity\n' > "$qa/evidence/cta-results.tsv"
while IFS=$'\t' read -r label href; do
  if [[ "$label" != global-base-share && "$label" != cn-base-share ]]; then continue; fi
  row="$qa/evidence/$label"
  a shell am force-stop "$pkg"
  a shell am force-stop "$browser"
  app_stopped
  a shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE \
    -d "'$href'" > "$row-launch.txt" 2>&1
  grep -Fq "$activity" "$row-launch.txt"

  end=$((SECONDS + 35))
  tap=
  while (( SECONDS < end )); do
    if a shell uiautomator dump /data/local/tmp/public-cta.xml > "$qa/uiautomator.log" 2>&1; then
      a exec-out cat /data/local/tmp/public-cta.xml > "$row-before.xml"
      if grep -Fq 'Educational Multiplication Game' "$row-before.xml"; then
        tap=$(python3 - "$row-before.xml" <<'PYCTA'
import re, sys
from xml.etree import ElementTree

tree = ElementTree.parse(sys.argv[1])
buttons = [node for node in tree.iter("node")
           if node.get("text") == "Open App" and node.get("clickable") == "true"]
if len(buttons) == 1:
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", buttons[0].get("bounds")))
    print((x1 + x2)//2, (y1 + y2)//2)
PYCTA
)
        if [[ -n "$tap" ]]; then break; fi
      fi
    fi
    sleep 2
  done
  if [[ -z "$tap" ]]; then
    printf '%s\tfalse\tnot-tapped\tnot-tapped\n' "$label" | tee -a "$qa/evidence/cta-results.tsv"
    continue
  fi
  a exec-out screencap -p > "$row-before.png"
  app_stopped
  a shell logcat -b system -c
  read -r tap_x tap_y <<<"$tap"
  a shell input tap "$tap_x" "$tap_y"
  sleep 12
  a shell logcat -d -b system -s ActivityTaskManager:I > "$row-activity-tasks.log"
  browser_state > "$row-after-foreground.txt" || true
  a shell uiautomator dump /data/local/tmp/public-cta-after.xml > "$qa/uiautomator.log" 2>&1 || true
  a exec-out cat /data/local/tmp/public-cta-after.xml > "$row-after.xml" || true
  a exec-out screencap -p > "$row-after.png"
  pid=$(a shell pidof "$pkg" | tr -d '\r')
  resumed=$(awk '/topResumedActivity/ {print $4; exit}' "$row-after-foreground.txt")
  printf '%s\ttrue\t%s\t%s\n' "$label" "${pid:-stopped}" "${resumed:-unknown}" | tee -a "$qa/evidence/cta-results.tsv"
done < "$qa/evidence/links.tsv"
