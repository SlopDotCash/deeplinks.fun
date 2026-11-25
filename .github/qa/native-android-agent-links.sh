#!/bin/bash
set -euo pipefail
umask 077
qa=$1
image='docker.io/redroid/redroid@sha256:dc2024a999dd0acb1112a23cddc9537ec8cb60a0dbe5a87ce9fbd75a2f5e94d2'
network=agent-native-arm-qa-net
bridge=agentarmqa0
device=agent-native-arm-qa-device
export HOME="$qa/android-host-home"
mkdir -p "$HOME" "$qa"/{home,state,fixture,data}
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
function a { timeout 16 "$adb" -s "$serial" "$@"; }
a shell settings put global window_animation_scale 0
a shell settings put global transition_animation_scale 0
a shell settings put global animator_duration_scale 0
a shell input keyevent KEYCODE_WAKEUP
a shell wm dismiss-keyguard || true
a shell cmd package resolve-activity --brief -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE -d 'https://grok.com/' > "$qa/evidence/pre-grok.txt" 2>&1 || true
a shell cmd package resolve-activity --brief -a android.intent.action.VIEW \
  -c android.intent.category.BROWSABLE -d 'https://applink.muse.ai/' > "$qa/evidence/pre-muse.txt" 2>&1 || true

timeout 110 "$adb" -s "$serial" install --no-incremental "$qa/muse.apk"
timeout 110 "$adb" -s "$serial" install-multiple --no-incremental "$qa"/grok/*.apk
timeout 110 "$adb" -s "$serial" install-multiple --no-incremental "$qa"/grok-bot/*.apk
for pkg in ai.x.grok ai.x.grok.bot com.facebook.aura; do
 a shell dumpsys package "$pkg" | awk '/versionName=|versionCode=/ && !seen[$0]++' | head -5 > "$qa/evidence/$pkg-version.txt"
 a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/$pkg-before.txt"
 a shell pidof "$pkg" && exit 26
done
a shell pm path com.android.statementservice | tee "$qa/evidence/stock-verifier.txt"
grep -Eq '^package:/system(_ext)?/' "$qa/evidence/stock-verifier.txt"

{
  for target in 'grok.com 443' 'applink.muse.ai 443' 'agent.meta.ai 443' 'muse.ai 443' 'www.muse.ai 443' 'connectivitycheck.gstatic.com 80' 'www.google.com 443'; do
    read -r domain tcp_port <<<"$target"
    getent ahostsv4 "$domain" | awk -v domain="$domain" -v port="$tcp_port" '{print domain,port,$1}' | sort -u
  done
} > "$qa/evidence/domain-network-allowlist.txt"
python3 - "$qa/evidence/domain-network-allowlist.txt" <<'PYALLOW'
import ipaddress, pathlib, sys
rows = [line.split() for line in pathlib.Path(sys.argv[1]).read_text().splitlines()]
assert {"grok.com", "applink.muse.ai", "agent.meta.ai"} <= {row[0] for row in rows}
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
for pkg in ai.x.grok com.facebook.aura; do a shell pm verify-app-links --re-verify "$pkg"; done
end=$((SECONDS + 120))
while (( SECONDS < end )); do
 a shell pm get-app-links --user 0 ai.x.grok > "$qa/evidence/ai.x.grok-after.txt"
 a shell pm get-app-links --user 0 com.facebook.aura > "$qa/evidence/com.facebook.aura-after.txt"
 if grep -Eq '^ +grok[.]com: verified' "$qa/evidence/ai.x.grok-after.txt" \
    && grep -Eq '^ +applink[.]muse[.]ai: verified' "$qa/evidence/com.facebook.aura-after.txt"; then break; fi
 sleep 4
done
close_domain_network
sudo iptables -C DOCKER-USER -i "$bridge" -j REJECT
printf '%s\n' 'Verified destination allowances removed before all app launches.' >> "$qa/evidence/transport-boundary.txt"

probe() {
  local label=$1 pkg=$2 href=$3 app_label=$4 coordinates
  printf '%s\n' "$href" > "$qa/evidence/$label-request.txt"
  a shell am force-stop "$pkg"
  a shell cmd package resolve-activity --brief -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-resolve.txt" 2>&1 || true
  a shell cmd package query-activities --brief -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-candidates.txt" 2>&1 || true
  if ! grep -Fq "$pkg/" "$qa/evidence/$label-resolve.txt" && \
     ! grep -Fq 'com.android.internal.app.ResolverActivity' "$qa/evidence/$label-resolve.txt"; then
    printf 'Stock package resolution did not select %s or show a chooser.\n' "$pkg" > "$qa/evidence/$label-result.txt"
    return
  fi
  a shell am start -W -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-start.txt" 2>&1 || true
  if grep -Fq 'com.android.internal.app.ResolverActivity' "$qa/evidence/$label-start.txt"; then
    chooser_capture() {
      local suffix=$1
      a shell uiautomator dump "/data/local/tmp/$label-$suffix.xml" >/dev/null 2>&1 || true
      a pull "/data/local/tmp/$label-$suffix.xml" "$qa/evidence/$label-$suffix.xml" >/dev/null 2>&1 || true
    }
    sleep 2
    chooser_capture chooser
    if coordinates=$(python3 .github/qa/select-android-resolver.py "$qa/evidence/$label-chooser.xml" app "$app_label"); then
      a shell input tap $coordinates
      sleep 2
      chooser_capture after-chooser-selection
      if coordinates=$(python3 .github/qa/select-android-resolver.py "$qa/evidence/$label-after-chooser-selection.xml" once "$app_label"); then
        a shell input tap $coordinates
      fi
    fi
  fi
  sleep 6
  a shell dumpsys activity activities | grep -m4 -E 'topResumedActivity|mResumedActivity' \
    > "$qa/evidence/$label-resumed.txt" || true
  a shell uiautomator dump "/data/local/tmp/$label.xml" >/dev/null 2>&1 || true
  a pull "/data/local/tmp/$label.xml" "$qa/evidence/$label-ui.xml" >/dev/null 2>&1 || true
  a exec-out screencap -p > "$qa/evidence/$label.png" 2>/dev/null || true
  if grep -Fq "$pkg/" "$qa/evidence/$label-resumed.txt"; then
    printf 'Stock ACTION_VIEW displayed window from %s.\n' "$pkg" > "$qa/evidence/$label-result.txt"
  else
    printf 'Stock ACTION_VIEW resolved %s; no package-owned foreground window observed.\n' "$pkg" > "$qa/evidence/$label-result.txt"
  fi
  a shell am force-stop "$pkg"
}
probe grok ai.x.grok 'https://grok.com/' 'Grok'
probe grokbot ai.x.grok.bot 'grokbot://app/v1/prompt?text=Deeplink%20verification' 'Grok Bot'
probe muse com.facebook.aura 'https://applink.muse.ai/' 'Muse'
probe muse-chat com.facebook.aura 'https://agent.meta.ai/chat' 'Muse'
cat "$qa"/evidence/*-result.txt
