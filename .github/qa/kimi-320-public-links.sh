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
  for target in 'www.kimi.ai 443' 'www.kimi.com 443' 'statics.moonshot.cn 443' 'statics.kimi.ai 443' 'kimi-img.moonshot.cn 443' 'kimi-web-img.moonshot.cn 443' 'kimi-file.kimi.ai 443'; do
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

a shell am force-stop "$pkg"
app_stopped
printf 'label\tresolved_to_browser\tnative_filter\tdispatched_browser\tvisible_target\tapp_stopped\n' \
  > "$qa/evidence/results.tsv"
while IFS=$'\t' read -r label href; do
  row="$qa/evidence/$label"
  resolve query-activities "$href" > "$row-resolved-candidates.txt" 2>&1 || true
  resolve resolve-activity "$href" > "$row-default-activity.txt" 2>&1 || true
  resolve query-activities "$href" -p "$pkg" > "$row-kimi-candidates.txt" 2>&1 || true
  if [[ "$label" == onelink-control ]]; then
    grep -Fq "$pkg/" "$row-kimi-candidates.txt"
    continue
  fi

  default_browser=false
  native_filter=false
  delivered=false
  visible=false
  grep -Fq "$activity" "$row-default-activity.txt" && default_browser=true
  grep -Fq "$pkg/" "$row-kimi-candidates.txt" && native_filter=true
  a shell am force-stop "$browser"
  a shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE \
    -d "'$href'" > "$row-launch.txt" 2>&1 || true
  if grep -Fq "$activity" "$row-launch.txt"; then
    delivered=true
  fi

  marker='multiplic'
  if [[ "$label" == plus-assistant ]]; then marker='小客服'; fi
  if [[ "$delivered" == true ]]; then
    end=$((SECONDS + 32))
    while (( SECONDS < end )); do
      if a shell uiautomator dump /data/local/tmp/public-window.xml > "$qa/uiautomator.log" 2>&1 && \
        a exec-out cat /data/local/tmp/public-window.xml > "$row-window.xml"; then
        if grep -Eiq 'text="[^"]*'"$marker" "$row-window.xml"; then
          visible=true
          break
        fi
      fi
      sleep 2
    done
  fi
  browser_state > "$row-foreground.txt" || true
  a exec-out screencap -p > "$row-screen.png"
  stopped=false
  app_stopped && stopped=true
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$label" "$default_browser" "$native_filter" "$delivered" "$visible" "$stopped" \
    | tee -a "$qa/evidence/results.tsv"
done < "$qa/evidence/links.tsv"
a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/domain-after.txt"
test "$(awk -F '\t' '$2=="true" && $3=="false" && $4=="true" && $6=="true" {count++} END {print count+0}' "$qa/evidence/results.tsv")" = 5
