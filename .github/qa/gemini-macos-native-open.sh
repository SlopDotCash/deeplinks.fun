#!/bin/bash
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
scratch=$1
evidence="$scratch/evidence"
app="$scratch/Gemini.app"
observer="$scratch/observe"
uri='googlegemini://'
printf '%s\n' "$uri" > "$evidence/candidate-uri.txt"
/usr/bin/swiftc .github/qa/gemini-native-observe.swift -o "$observer"

app_pid() { "$observer" pid "$app"; }
stop_app() {
  local pid
  pid=$(app_pid)
  if [[ -n "$pid" ]]; then kill -TERM "$pid" || true; fi
  for attempt in {1..25}; do
    if [[ -z $(app_pid) ]]; then return; fi
    sleep .2
  done
  test -z "$(app_pid)"
}
trap 'stop_app || true' EXIT

test -z "$(app_pid)"
"$observer" resolve "$uri" > "$evidence/handler.txt"
test "$(cat "$evidence/handler.txt")" = "$app"

observe_phase() {
  local phase=$1 pid='' window='' frontmost=''
  for attempt in {1..27}; do
    pid=$(app_pid)
    frontmost=$("$observer" frontmost "$app")
    window=$("$observer" window "$app")
    if [[ -n "$pid" && -n "$window" ]]; then
      /usr/sbin/screencapture -x -o -l "$window" "$evidence/$phase.png"
      "$observer" recognize "$evidence/$phase.png" > "$evidence/$phase-ocr.txt"
      if [[ -s "$evidence/$phase-ocr.txt" ]]; then break; fi
    fi
    sleep 1
  done
  {
    printf 'pid=%s\n' "$pid"
    printf 'frontmostBundle=%s\n' "$frontmost"
    printf 'ownedVisibleWindow=%s\n' "$window"
  } > "$evidence/$phase.txt"
  [[ -n "$pid" && -n "$window" && -s "$evidence/$phase-ocr.txt" ]]
}

# Exercise the candidate on a fresh runner before an ordinary launch.
printf 'pid=%s\n' "$(app_pid)" > "$evidence/cold-before.txt"
/usr/bin/open "$uri"
if observe_phase cold; then
  cold_pid=$(app_pid)
  # Bring a stock local Finder window to the foreground during the warm control.
  /usr/bin/open -a Finder /System/Applications
  for attempt in {1..16}; do
    if [[ $("$observer" frontmost "$app") == com.apple.finder ]]; then break; fi
    sleep .3
  done
  printf 'pid=%s\nfrontmostBundle=%s\n' "$(app_pid)" "$("$observer" frontmost "$app")" > "$evidence/warm-before.txt"
  /usr/bin/open "$uri"
  observe_phase warm || true
  printf 'samePid=%s\n' "$([[ $(app_pid) == "$cold_pid" ]] && printf true || printf false)" >> "$evidence/warm.txt"
else
  printf 'Cold candidate did not expose a visible text-bearing native window before the observation deadline.\n' > "$evidence/cold-limit.txt"
fi

stop_app
/usr/bin/open -a "$app"
observe_phase ordinary || true

for phase in cold warm ordinary; do
  if [[ -f "$evidence/$phase.txt" ]]; then
    printf '%s\n' "$phase"
    cat "$evidence/$phase.txt"
  fi
done
test -s "$evidence/cold-ocr.txt"
