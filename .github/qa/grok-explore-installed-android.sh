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
function a { timeout 16 "$adb" -s "$serial" "$@" </dev/null; }
a shell input keyevent KEYCODE_WAKEUP
a shell wm dismiss-keyguard || true
pkg=ai.x.grok
while IFS=$'\t' read -r label href expected; do
  a shell cmd package resolve-activity --brief -a android.intent.action.VIEW \
    -c android.intent.category.BROWSABLE -d "'$href'" > "$qa/evidence/$label-before-install.txt" 2>&1 || true
done < "$qa/evidence/explore-links.tsv"
{
  for google_package in com.google.android.gms com.android.vending; do
    installed_path=$(a shell pm path "$google_package" || true)
    if [[ -n "$installed_path" ]]; then
      printf '%s: %s\n' "$google_package" "$installed_path"
    else
      printf '%s: absent\n' "$google_package"
    fi
  done
} > "$qa/evidence/google-services.txt"

timeout 110 "$adb" -s "$serial" install-multiple --no-incremental "$qa"/grok/*.apk
a shell dumpsys package "$pkg" | awk '/versionName=|versionCode=/ && !seen[$0]++' | head -5 > "$qa/evidence/$pkg-version.txt"
grep -Fq 'versionName=1.2.61-release.00' "$qa/evidence/$pkg-version.txt"
grep -Fq 'versionCode=11261200 ' "$qa/evidence/$pkg-version.txt"
a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/$pkg-before.txt"
if a shell pidof "$pkg"; then exit 26; fi
a shell pm path com.android.statementservice | tee "$qa/evidence/stock-verifier.txt"
grep -Eq '^package:/system(_ext)?/' "$qa/evidence/stock-verifier.txt"

{
  for target in 'grok.com 443' 'connectivitycheck.gstatic.com 80' 'www.google.com 443' 'www.gstatic.com 443' 'cdn.grok.com 443' 'media.x.ai 443' 'assets.grok.com 443' 'assets.grokusercontent.com 443' 'grok-bot-marketplace-public-assets.s3.amazonaws.com 443'; do
    read -r domain tcp_port <<<"$target"
    if addresses=$(getent ahostsv4 "$domain"); then
      awk -v domain="$domain" -v port="$tcp_port" '{print domain,port,$1}' <<<"$addresses" | sort -u
    fi
  done
} > "$qa/evidence/domain-network-allowlist.txt"
python3 - "$qa/evidence/domain-network-allowlist.txt" <<'PYALLOW'
import ipaddress, pathlib, sys
rows = [line.split() for line in pathlib.Path(sys.argv[1]).read_text().splitlines()]
assert {"grok.com"} <= {row[0] for row in rows}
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
end=$((SECONDS + 120))
while (( SECONDS < end )); do
  a shell pm get-app-links --user 0 "$pkg" > "$qa/evidence/$pkg-after.txt"
  if grep -Eq '^ +grok[.]com: verified' "$qa/evidence/$pkg-after.txt"; then break; fi
  sleep 4
done
a shell pm get-app-link-owners --user 0 grok.com > "$qa/evidence/grok.com-owners.txt" 2>&1 || true
grep -Eq '^ +grok[.]com: verified' "$qa/evidence/$pkg-after.txt"
sudo iptables -C DOCKER-USER -i "$bridge" -j REJECT
browser=org.chromium.webview_shell
activity="$browser/.WebViewBrowserActivity"
a shell pm path "$browser" > "$qa/evidence/stock-browser.txt"
a shell dumpsys webviewupdate > "$qa/evidence/webview-provider.txt"
printf 'label\tstock_browser\tcategory_visible\tgrok_pid\n' > "$qa/evidence/results.tsv"
while IFS=$'\t' read -r label href expected; do
  evidence="$qa/evidence/$label"
  a shell am force-stop "$browser"
  for command in resolve-activity query-activities; do
    a shell cmd package "$command" --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE \
      -d "'$href'" > "$evidence-$command.txt" 2>&1 || true
  done
  a shell cmd package query-activities --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE \
    -d "'$href'" -p "$pkg" > "$evidence-grok-candidates.txt" 2>&1 || true
  if a shell pidof "$pkg"; then
    printf '%s\n' 'Grok had a process before the unforced link.' > "$evidence-pristine.txt"
  fi
  a shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "'$href'" \
    > "$evidence-launch.txt" 2>&1 || true
  end=$((SECONDS + 32))
  visible=false
  while (( SECONDS < end )); do
    if a shell uiautomator dump "/data/local/tmp/grok-explore-window.xml" > "$qa/uiautomator.log" 2>&1; then
      a exec-out cat "/data/local/tmp/grok-explore-window.xml" > "$evidence-window.xml"
      if [[ -n "$expected" ]] && grep -Fq "$expected" "$evidence-window.xml"; then
        visible=true
        break
      fi
      if [[ "$label" == clean-* ]] && grep -Eiq 'Google Play|Sign in|Continue|Log in' "$evidence-window.xml"; then
        break
      fi
    fi
    sleep 2
  done
  a shell dumpsys activity activities | awk '/topResumedActivity|mResumedActivity/' > "$evidence-foreground.txt"
  a exec-out screencap -p > "$evidence-screen.png"
  on_browser=false
  if grep -Fq "$activity" "$evidence-launch.txt" && grep -Fq "$activity" "$evidence-foreground.txt"; then on_browser=true; fi
  pid=$(a shell pidof "$pkg" | tr -d '\r' || true)
  printf '%s\t%s\t%s\t%s\n' "$label" "$on_browser" "$visible" "${pid:-stopped}" | tee -a "$qa/evidence/results.tsv"
done < "$qa/evidence/explore-links.tsv"
test "$(wc -l < "$qa/evidence/results.tsv")" -eq 5
