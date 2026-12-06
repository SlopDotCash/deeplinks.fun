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
a shell settings put global window_animation_scale 0
a shell settings put global transition_animation_scale 0
a shell settings put global animator_duration_scale 0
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
  for target in 'kimi.onelink.me 443' 'connectivitycheck.gstatic.com 80' 'www.google.com 443' 'www.gstatic.com 443'; do
    read -r domain tcp_port <<<"$target"
    if addresses=$(getent ahostsv4 "$domain"); then
      awk -v domain="$domain" -v port="$tcp_port" '{print domain,port,$1}' <<<"$addresses" | sort -u
    fi
  done
} > "$qa/evidence/domain-network-allowlist.txt"
python3 - "$qa/evidence/domain-network-allowlist.txt" <<'PYALLOW'
import ipaddress, pathlib, sys
rows = [line.split() for line in pathlib.Path(sys.argv[1]).read_text().splitlines()]
assert {"kimi.onelink.me"} <= {row[0] for row in rows}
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
end=$((SECONDS + 90))
while (( SECONDS < end )); do
  a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/domain-after.txt"
  if grep -Eq '^ +kimi[.]onelink[.]me: verified' "$qa/evidence/domain-after.txt"; then break; fi
  sleep 3
done
grep -Eq '^ +kimi[.]onelink[.]me: verified' "$qa/evidence/domain-after.txt"
close_domain_network
sudo iptables -C DOCKER-USER -i "$bridge" -j REJECT
printf '%s\n' 'Only verified-domain and Android connectivity traffic opened during stock App Link verification. All app starts were offline.' >> "$qa/evidence/transport-boundary.txt"

capture_activity() {
  a shell dumpsys activity activities | awk '/topResumedActivity|mResumedActivity/'
}

probe() {
  local label=$1 href=$2 launch=$3
  if [[ "$launch" = cold ]]; then
    a shell am force-stop "$pkg"
    if a shell pidof "$pkg" >/dev/null; then return 21; fi
  else
    a shell pidof "$pkg" > "$qa/evidence/$label-pid-before.txt"
  fi
  a shell cmd package query-activities --brief -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-candidates.txt"
  a shell cmd package resolve-activity --brief -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-resolve.txt"
  a shell am start -W -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-start.txt"
  for attempt in {1..12}; do
    capture_activity > "$qa/evidence/$label-resumed.txt"
    if grep -Fq "$pkg/" "$qa/evidence/$label-resumed.txt"; then break; fi
    sleep 2
  done
  a shell pidof "$pkg" > "$qa/evidence/$label-pid.txt"
  sleep 3
  a exec-out screencap -p > "$qa/evidence/$label.png"
  a shell uiautomator dump "/data/local/tmp/$label.xml" > "$qa/evidence/$label-uia.txt" 2>&1 || true
  a pull "/data/local/tmp/$label.xml" "$qa/evidence/$label-ui.xml" >/dev/null 2>&1 || true
  grep -Fq "$pkg/" "$qa/evidence/$label-candidates.txt"
  grep -Fq "Activity: $pkg/" "$qa/evidence/$label-start.txt"
  grep -Fq "$pkg/" "$qa/evidence/$label-resumed.txt"
  test -s "$qa/evidence/$label-pid.txt"
  test -s "$qa/evidence/$label.png"
  grep -Fq 'text="Welcome to Kimi"' "$qa/evidence/$label-ui.xml"
  grep -Fq 'text="Agree"' "$qa/evidence/$label-ui.xml"
  grep -Fq 'text="Disagree"' "$qa/evidence/$label-ui.xml"
  if [[ "$launch" = warm ]]; then
    cmp "$qa/evidence/$label-pid-before.txt" "$qa/evidence/$label-pid.txt"
  else
    grep -Fx 'LaunchState: COLD' "$qa/evidence/$label-start.txt"
  fi
  printf '%s: %s\n' "$label" 'stock ACTION_VIEW reached the native foreground app'
}

onelink=$(awk -F '\t' '$1 == "onelink" { print $2 }' "$qa/evidence/links.tsv")
probe onelink-cold "$onelink" cold
a shell input keyevent KEYCODE_HOME
for attempt in {1..10}; do
  capture_activity > "$qa/evidence/onelink-warm-background.txt"
  if ! grep -Fq "$pkg/" "$qa/evidence/onelink-warm-background.txt"; then break; fi
  sleep 1
done
test -s "$qa/evidence/onelink-warm-background.txt"
! grep -Fq "$pkg/" "$qa/evidence/onelink-warm-background.txt"
cmp "$qa/evidence/onelink-cold-pid.txt" <(a shell pidof "$pkg")
probe onelink-warm "$onelink" warm

while IFS=$'\t' read -r label href; do
  [[ "$label" != onelink ]] || continue
  probe "$label" "$href" cold
done < "$qa/evidence/links.tsv"
