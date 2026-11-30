#!/usr/bin/env bash
set -euo pipefail
test "$RUNNER_ENVIRONMENT" = github-hosted
test "$(uname -m)" = x86_64

export IDE_QA_SCRATCH="$RUNNER_TEMP/antigravity-ide-linux"
scratch="$IDE_QA_SCRATCH"
evidence="$scratch/evidence"
mkdir -p "$evidence" "$scratch/app" "$scratch/library"
vendor='https://antigravity.google/download'
app_url='https://edgedl.me.gvt1.com/edgedl/release2/j0qc3/antigravity/stable/2.8.0-6733682917113856/linux-x64/Antigravity%20IDE.tar.gz'
package_url='https://registry.npmjs.org/agent-deeplinks/-/agent-deeplinks-0.1.77.tgz'
curl -fsSL --proto '=https' --max-time 25 --max-filesize 3000000 "$vendor" -o "$scratch/vendor.html"
grep -Fq "$app_url" "$scratch/vendor.html"
curl -fsSL --proto '=https' --max-time 180 --max-filesize 235000000 "$app_url" -o "$scratch/ide.tgz"
curl -fsSL --proto '=https' --max-time 30 --max-filesize 550000 "$package_url" -o "$scratch/library.tgz"
printf '%s  %s\n' '7baa36baab285cb46101af958b8f7be6305458db9a44d8b3d0938d61f38597d7' "$scratch/ide.tgz" \
  '7d057daa1aec899ad2f7cdf00250eac39f3207dad9dbaa52014ec3eb72ff22ca' "$scratch/library.tgz" |
  sha256sum --check | tee "$evidence/archive-integrity.txt"
tar -tzf "$scratch/ide.tgz" > "$scratch/archive-files.txt"
grep -Ei '\.desktop$|mimeapps\.list$' "$scratch/archive-files.txt" > "$evidence/vendor-desktop-entries.txt" || test "$?" = 1
test ! -s "$evidence/vendor-desktop-entries.txt"
tar -xzf "$scratch/ide.tgz" --no-same-owner -C "$scratch/app"
tar -xzf "$scratch/library.tgz" --no-same-owner -C "$scratch/library"
app_dir="$scratch/app/antigravity-ide"
# Chromium's setuid zygote on the hosted VM splits its helper path at a space.
mv "$scratch/app/Antigravity IDE" "$app_dir"
export IDE_QA_EXE="$app_dir/antigravity-ide"
if [[ ! -x "$IDE_QA_EXE" && -x "$app_dir/antigravity" ]]; then
  export IDE_QA_EXE="$app_dir/antigravity"
fi
find "$app_dir" -maxdepth 1 -type f -executable -printf '%f\n' > "$evidence/vendor-executables.txt"
test -x "$IDE_QA_EXE"
test -f "$app_dir/chrome-sandbox" && test ! -L "$app_dir/chrome-sandbox"
sudo chown root:root "$app_dir/chrome-sandbox"
sudo chmod 4755 "$app_dir/chrome-sandbox"
stat -c '%U:%G %a %n' "$app_dir/chrome-sandbox" > "$evidence/sandbox-mode.txt"
{ lsb_release -ds; uname -m; } > "$evidence/platform.txt"

export XDG_CONFIG_HOME="$scratch/profile/config"
export XDG_DATA_HOME="$scratch/profile/data"
export XDG_CACHE_HOME="$scratch/profile/cache"
export XDG_STATE_HOME="$scratch/profile/state"
export XDG_RUNTIME_DIR="$scratch/runtime"
export XDG_CURRENT_DESKTOP=GNOME
mkdir -p "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_CACHE_HOME" "$XDG_STATE_HOME"
mkdir -m 700 "$XDG_RUNTIME_DIR"
exec xvfb-run -a --server-args='-screen 0 1366x900x24 -nolisten tcp' dbus-run-session -- \
  node .github/qa/antigravity-ide-linux.mjs
