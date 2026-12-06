$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Use an isolated GitHub-hosted desktop.' }
$scratch = Join-Path $env:RUNNER_TEMP 'kimi-code-windows-qa'
$evidence = Join-Path $scratch 'evidence'
$installer = Join-Path $scratch 'KimiCode_Setup.exe'
$env:KIMI_CODE_HOME = Join-Path $scratch 'kimi-home'
$env:KIMI_DISABLE_TELEMETRY = '1'
$env:KIMI_DESKTOP_NO_SHELL_ENV = '1'
Remove-Item Env:KIMI_API_KEY, Env:MOONSHOT_API_KEY, Env:ANTHROPIC_API_KEY, Env:OPENAI_API_KEY, Env:GITHUB_TOKEN, Env:GH_TOKEN -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $scratch | Out-Null
New-Item -ItemType Directory -Path $evidence, $env:KIMI_CODE_HOME | Out-Null
$record = [ordered]@{ os = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').ProductName; signedIn = $false; sent = $false }
$expectedExecutable = $null
$registryPath = 'Registry::HKEY_CLASSES_ROOT\kimi-code\shell\open\command'

function Get-OwnedProcesses {
  if ($expectedExecutable) {
    $name = Split-Path $expectedExecutable -Leaf
    Get-CimInstance Win32_Process -Filter "Name = '$name'" |
      Where-Object { $_.ExecutablePath -ieq $expectedExecutable }
  }
}

function Stop-OwnedProcesses {
  foreach ($row in @(Get-OwnedProcesses)) {
    Stop-Process -Id $row.ProcessId -Force -ErrorAction SilentlyContinue
  }
}

function Get-Registration {
  if (Test-Path $registryPath) { (Get-Item -LiteralPath $registryPath).GetValue('') }
}

function Save-OwnedWindow {
  param([IntPtr]$Handle, [string]$Agent)
  Add-Type -AssemblyName System.Drawing
  if (-not ('AgentDeeplinksWindow' -as [type])) {
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class AgentDeeplinksWindow {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr target, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
  public static bool ClickIfForeground(IntPtr window, int x, int y) {
    Rect bounds;
    if (GetForegroundWindow() != window || !GetWindowRect(window, out bounds)) return false;
    if (x <= 0 || y <= 0 || x >= bounds.Right - bounds.Left || y >= bounds.Bottom - bounds.Top) return false;
    var point = new Point { X = bounds.Left + x, Y = bounds.Top + y };
    if (GetAncestor(WindowFromPoint(point), 2) != window || !SetCursorPos(point.X, point.Y)) return false;
    if (GetForegroundWindow() != window || GetAncestor(WindowFromPoint(point), 2) != window) return false;
    mouse_event(2, 0, 0, 0, UIntPtr.Zero);
    mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    return true;
  }
}
'@
  }
  $bounds = New-Object AgentDeeplinksWindow+Rect
  if (![AgentDeeplinksWindow]::GetWindowRect($Handle, [ref]$bounds)) { return $false }
  $width = $bounds.Right - $bounds.Left
  $height = $bounds.Bottom - $bounds.Top
  if ($width -le 0 -or $height -le 0 -or $width -gt 5000 -or $height -gt 5000) { return $false }
  $bitmap = New-Object Drawing.Bitmap($width, $height)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $dc = $graphics.GetHdc()
    try { $saved = [AgentDeeplinksWindow]::PrintWindow($Handle, $dc, 2) }
    finally { $graphics.ReleaseHdc($dc) }
    if ($saved) { $bitmap.Save((Join-Path $evidence "$Agent-native-window.png"), [Drawing.Imaging.ImageFormat]::Png) }
    return $saved
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}

function Get-WorkspaceState([string]$project) {
  $value = & node .github/qa/kimi-code-windows-observe.mjs state $env:KIMI_CODE_HOME $project
  if ($LASTEXITCODE -ne 0 -or !$value) { throw 'Could not inspect the isolated workspace catalog.' }
  $value | ConvertFrom-Json
}

function Read-AppImage([IntPtr]$handle, [string]$label) {
  if (!(Save-OwnedWindow -Handle $handle -Agent $label)) { throw "Could not capture owned window $label." }
  $file = Join-Path $evidence "$label-native-window.png"
  $value = & node .github/qa/kimi-code-windows-observe.mjs ocr $file
  if ($LASTEXITCODE -ne 0 -or !$value) { throw 'Could not identify text in the captured native window.' }
  $value | ConvertFrom-Json
}

function Assert-OwnedForeground([IntPtr]$handle, [uint32]$expectedPid) {
  $windowPid = [uint32]0
  [void][AgentDeeplinksWindow]::GetWindowThreadProcessId($handle, [ref]$windowPid)
  if ($windowPid -ne $expectedPid) { throw 'The captured window is not owned by the stock Shell process.' }
  if ([AgentDeeplinksWindow]::GetForegroundWindow() -ne $handle) {
    [void][AgentDeeplinksWindow]::SetForegroundWindow($handle)
    Start-Sleep -Milliseconds 250
  }
  if ([AgentDeeplinksWindow]::GetForegroundWindow() -ne $handle) { throw 'The runner did not focus the owned Kimi Code window.' }
}

function Wait-OwnedWindow([int]$ownerPid = 0) {
  for ($attempt = 0; $attempt -lt 55; $attempt++) {
    foreach ($row in @(Get-OwnedProcesses)) {
      if ($ownerPid -and $row.ProcessId -ne $ownerPid) { continue }
      $owner = Get-Process -Id $row.ProcessId -ErrorAction SilentlyContinue
      if ($owner -and $owner.MainWindowHandle -ne [IntPtr]::Zero -and $owner.MainWindowTitle) {
        return [pscustomobject]@{ Handle = $owner.MainWindowHandle; Process = $row; Title = $owner.MainWindowTitle }
      }
    }
    Start-Sleep -Milliseconds 500
  }
  throw 'The installed app did not expose an owned window.'
}

function Wait-ScratchState([string]$project, [bool]$trusted) {
  for ($attempt = 0; $attempt -lt 18; $attempt++) {
    $state = Get-WorkspaceState $project
    $expectedCount = [int]$trusted
    if ($state.projectsCount -eq 1 -and $state.matchingRoot -and $state.trustCount -eq $expectedCount -and
        ([bool]$state.trustedRoot) -eq $trusted) { return $state }
    Start-Sleep -Milliseconds 500
  }
  throw "The exact empty scratch project was not the sole workspace (expected trusted=$trusted)."
}

function Wait-AppImage([IntPtr]$handle, [string]$label, [string]$target) {
  $needle = $target.ToLowerInvariant() -replace '[^a-z]', ''
  for ($attempt = 0; $attempt -lt 20; $attempt++) {
    $view = Read-AppImage $handle $label
    $record[$label + 'LatestText'] = $view.text
    $normalized = $view.text.ToLowerInvariant() -replace '[^a-z]', ''
    if ($normalized.Contains($needle) -and $normalized.Contains('emptykimiqaproject') -and
        $normalized.Contains('referencefiles') -and $normalized.Contains('notsignedin')) { return $view.text }
    Start-Sleep -Milliseconds 700
  }
  throw "The native $label window did not show the expected session and blank signed-out composer."
}

function Invoke-Fixtures([string]$mode, [string]$project) {
  $value = & node .github/qa/kimi-code-windows-sessions.mjs $mode $scratch $project
  if ($LASTEXITCODE -ne 0 -or !$value) { throw "The published SDK and loopback CLI fixture step failed ($mode)." }
  $value | ConvertFrom-Json
}

function Get-VerifiedDownload([string]$url, [string]$file, [long]$bytes, [string]$sha256) {
  & curl.exe --fail --silent --show-error --location --proto '=https' --retry 1 --max-time 100 --max-filesize $bytes --output $file $url
  if ($LASTEXITCODE -ne 0) { throw "The pinned release asset download failed: $url" }
  if ((Get-Item -LiteralPath $file).Length -ne $bytes -or
      (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ine $sha256) {
    throw "The release asset did not match its published size and digest: $url"
  }
}

try {
  $record.stage = 'official installer and stock protocol registration'
  $download = 'https://github.com/MoonshotAI/kimi-code/releases/download/kimi-code-desktop%401.6.0/KimiCode-1.6.0-win-x64.exe'
  $record.bytes = 152686536
  $record.sha256 = '2f7e4002cee16f00c285fba0f1f8b4433bbc425779cf5a80c0dcc76e42f63e07'
  Get-VerifiedDownload $download $installer $record.bytes $record.sha256
  $signature = Get-AuthenticodeSignature -LiteralPath $installer
  $record.signature = $signature.Status.ToString()
  $record.publisher = $signature.SignerCertificate.Subject
  if ($record.signature -ne 'Valid') { throw 'The official installer Authenticode signature was not valid.' }
  $setup = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
  if ($setup.ExitCode) { throw 'Stock per-user Kimi Code setup failed.' }
  $installed = Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA 'Programs') -Filter '*.exe' -File -Recurse |
    Where-Object BaseName -match '^kimi[ -]?code$' | Select-Object -First 1
  if (!$installed) { throw 'The per-user install did not expose Kimi Code.exe.' }
  $expectedExecutable = $installed.FullName
  $record.installedVersion = $installed.VersionInfo.ProductVersion
  if ($record.installedVersion -notmatch '^1\.6\.0(?:\.|$)') { throw 'The installed executable is not the pinned version.' }
  $installedSignature = Get-AuthenticodeSignature -LiteralPath $expectedExecutable
  $record.installedSignature = $installedSignature.Status.ToString()
  $record.installedPublisher = $installedSignature.SignerCertificate.Subject
  if (!(Get-Registration)) {
    Start-Process -FilePath $expectedExecutable
    for ($attempt = 0; $attempt -lt 36 -and !(Get-Registration); $attempt++) { Start-Sleep -Milliseconds 500 }
  }
  $record.registration = Get-Registration
  if (!$record.registration -or $record.registration -notlike "*$expectedExecutable*") { throw 'Windows did not expose the stock Kimi Code handler.' }
  Stop-OwnedProcesses
  Start-Sleep -Seconds 1
  if (@(Get-OwnedProcesses).Count) { throw 'The app remained running after protocol registration.' }

  $record.stage = 'verify the published package and matching official CLI'
  $sdkUrl = 'https://registry.npmjs.org/agent-deeplinks/-/agent-deeplinks-0.1.88.tgz'
  $sdkFile = Join-Path $scratch 'agent-deeplinks.tgz'
  $record.sdk = [ordered]@{ version = '0.1.88'; sha256 = 'ee71e48dad011d9da03e5290db68d942681bc7362c5724f2919aa407202a4203' }
  Get-VerifiedDownload $sdkUrl $sdkFile 210143 $record.sdk.sha256
  & tar.exe -xzf $sdkFile -C $scratch
  if ($LASTEXITCODE -ne 0) { throw 'Could not extract the verified npm package.' }
  $cliUrl = 'https://github.com/MoonshotAI/kimi-code/releases/download/%40moonshot-ai/kimi-code%402.9.0/kimi-code-win32-x64.zip'
  $cliFile = Join-Path $scratch 'cli.zip'
  $record.cli = [ordered]@{ version = '2.9.0'; sha256 = 'dd573eebb75fb0c1bb0f800db0b82d836f1a3d9b79257a2fb9b82f08d9d798c8' }
  Get-VerifiedDownload $cliUrl $cliFile 57813989 $record.cli.sha256
  Expand-Archive -LiteralPath $cliFile -DestinationPath (Join-Path $scratch 'cli')
  $cli = @(Get-ChildItem -LiteralPath (Join-Path $scratch 'cli') -Filter 'kimi.exe' -File -Recurse)
  if ($cli.Count -ne 1) { throw 'The official CLI zip did not expose one kimi.exe.' }
  $cliSignature = Get-AuthenticodeSignature -LiteralPath $cli[0].FullName
  $record.cli.signature = $cliSignature.Status.ToString()
  $record.cli.publisher = $cliSignature.SignerCertificate.Subject
  Set-Content -LiteralPath (Join-Path $scratch 'cli-path.txt') -Value $cli[0].FullName -Encoding ASCII
  $record.cli.versionOutput = & $cli[0].FullName --version
  if ($LASTEXITCODE -ne 0 -or $record.cli.versionOutput -notmatch '\b2\.9\.0\b') { throw 'The pinned CLI did not report version 2.9.0.' }

  $record.stage = 'trust only the explicitly addressed empty scratch project'
  $project = Join-Path $scratch 'Empty Kimi QA Project'
  New-Item -ItemType Directory -Path $project | Out-Null
  $record.scratch = [ordered]@{ directory = $project; url = (Invoke-Fixtures 'workspace-link' $project).url }
  Start-Process -FilePath $record.scratch.url -ErrorAction Stop
  $setupWindow = Wait-OwnedWindow
  $setupHandle = $setupWindow.Handle
  $record.scratch.setupPid = $setupWindow.Process.ProcessId
  $record.scratch.before = Wait-ScratchState $project $false
  if (@(Get-ChildItem -LiteralPath $project -Force).Count -ne 0) { throw 'The test project is not empty.' }
  for ($attempt = 0; $attempt -lt 12; $attempt++) {
    $trustView = Read-AppImage $setupHandle 'before-trust'
    if ($trustView.text -match '(?i)Trust this project' -and $trustView.text -match '(?i)Reject' -and $trustView.trust) { break }
    Start-Sleep -Milliseconds 500
  }
  if (!$trustView.trust -or $trustView.text -notmatch '(?i)Trust this project' -or $trustView.text -notmatch '(?i)Reject') {
    throw 'The installed window did not show the scratch trust review.'
  }
  Assert-OwnedForeground $setupHandle $setupWindow.Process.ProcessId
  if (![AgentDeeplinksWindow]::ClickIfForeground($setupHandle, [int]$trustView.trust.x, [int]$trustView.trust.y)) {
    throw 'The owned foreground scratch trust control could not be clicked.'
  }
  $record.scratch.after = Wait-ScratchState $project $true
  $welcome = Read-AppImage $setupHandle 'after-trust'
  if ($welcome.text -match '(?i)Welcome to Kimi Code' -and $welcome.text -notmatch '(?i)Trust this project' -and $welcome.skip) {
    Assert-OwnedForeground $setupHandle $setupWindow.Process.ProcessId
    $record.scratch.skippedWelcome = [AgentDeeplinksWindow]::ClickIfForeground($setupHandle, [int]$welcome.skip.x, [int]$welcome.skip.y)
  }
  $record.scratch.screen = Wait-AppImage $setupHandle 'scratch-ready' 'Empty Kimi QA Project'
  Stop-OwnedProcesses
  Start-Sleep -Seconds 1
  if (@(Get-OwnedProcesses).Count) { throw 'Kimi Code remained running before fixture seeding.' }

  $record.stage = 'create two idle sessions through the bundled CLI loopback API'
  $record.sessions = (Invoke-Fixtures 'seed' $project).sessions
  if ($record.sessions.Count -ne 2) { throw 'The official CLI did not seed both idle sessions.' }

  $record.stage = 'cold Shell dispatch using the bare local session ID'
  $north = $record.sessions[0]
  $record.cold = [ordered]@{ url = $north.url; processAbsent = (@(Get-OwnedProcesses).Count -eq 0) }
  if (!$record.cold.processAbsent) { throw 'The installed app was not stopped before cold dispatch.' }
  Start-Process -FilePath $north.url -ErrorAction Stop
  $cold = Wait-OwnedWindow
  if ($cold.Process.CommandLine -cnotmatch ('(?<![^\s"])(?:' + [regex]::Escape($north.url) + ')(?=$|[\s"])')) { throw 'The cold app process did not receive the exact saved-session URI.' }
  $record.cold.nativeProcess = $cold.Process | Select-Object ProcessId, ExecutablePath, CommandLine
  $record.cold.windowHandle = $cold.Handle.ToInt64()
  $record.cold.screen = Wait-AppImage $cold.Handle 'cold-session' $north.title

  $record.stage = 'warm Shell dispatch using the copied-format session URI'
  $quartz = $record.sessions[1]
  $record.warm = [ordered]@{ url = $quartz.url; existingPid = $cold.Process.ProcessId }
  Start-Process -FilePath $quartz.url -ErrorAction Stop
  Start-Sleep -Seconds 3
  $warm = Wait-OwnedWindow $cold.Process.ProcessId
  $record.warm.windowHandle = $warm.Handle.ToInt64()
  if ($record.warm.windowHandle -ne $record.cold.windowHandle) { throw 'Warm dispatch did not preserve the original native window.' }
  $record.warm.screen = Wait-AppImage $warm.Handle 'warm-session' $quartz.title
  Stop-OwnedProcesses

  $record.stage = 'audit both original sessions for zero turns'
  $record.after = (Invoke-Fixtures 'audit' $project).sessions
  if ($record.after.Count -ne 2 -or @(Get-ChildItem -LiteralPath $project -Force).Count -ne 0) {
    throw 'The original idle sessions or empty workspace could not be verified.'
  }
  $record.stage = 'complete'
} catch {
  $record.error = $_.Exception.Message
  throw
} finally {
  $record | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $evidence 'runtime.json') -Encoding UTF8
  Stop-OwnedProcesses
}
