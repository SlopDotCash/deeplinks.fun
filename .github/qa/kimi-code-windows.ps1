$ErrorActionPreference = 'Stop'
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

try {
  $download = 'https://github.com/MoonshotAI/kimi-code/releases/download/kimi-code-desktop%401.5.1/KimiCode-1.5.1-win-x64.exe'
  & curl.exe --fail --silent --show-error --location --retry 1 --max-time 165 --max-filesize 135000000 --output $installer $download
  if ($LASTEXITCODE -ne 0) { throw 'Official Kimi Code download failed.' }
  $record.bytes = (Get-Item -LiteralPath $installer).Length
  $signature = Get-AuthenticodeSignature -LiteralPath $installer
  $record.signature = $signature.Status.ToString()
  $record.publisher = $signature.SignerCertificate.Subject
  if ($record.signature -ne 'Valid') { throw 'The official installer Authenticode signature was not valid.' }
  $record.sha256 = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($record.bytes -ne 133897296 -or $record.sha256 -ne 'df89e2161fbaa19638b559da58c3ba1498e34dbb2d0f6b717c63a56eb25a53ed') {
    throw 'The pinned installer did not match its vendor-published size and SHA-256.'
  }
  $setup = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
  $record.installExit = $setup.ExitCode
  if ($setup.ExitCode) { throw 'Stock per-user Kimi Code setup failed.' }
  $installed = Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA 'Programs') -Filter '*.exe' -File -Recurse | Where-Object BaseName -match '^kimi[ -]?code$' | Select-Object -First 1
  if (!$installed) { throw 'The per-user install did not expose Kimi Code.exe.' }
  $expectedExecutable = $installed.FullName
  $record.installedVersion = $installed.VersionInfo.ProductVersion
  $record.registrationAfterSetup = Get-Registration
  if (!$record.registrationAfterSetup) {
    Start-Process -FilePath $expectedExecutable
    for ($attempt = 0; $attempt -lt 36 -and !$record.registrationAfterLaunch; $attempt++) {
      $record.registrationAfterLaunch = Get-Registration
      if (!$record.registrationAfterLaunch) { Start-Sleep -Milliseconds 500 }
    }
  }
  $record.registration = Get-Registration
  if (!$record.registration -or $record.registration -notlike "*$expectedExecutable*") { throw 'Windows did not expose the stock Kimi Code handler.' }
  Stop-OwnedProcesses
  Start-Sleep -Seconds 1
  if (@(Get-OwnedProcesses).Count) { throw 'Could not establish cold launch.' }

  $project = Join-Path $scratch "Kimi Code workspace + & caf$([char]233) $([char]0x2603)"
  New-Item -ItemType Directory -Path $project | Out-Null
  $record.directory = $project
  $record.url = (& node .github/qa/kimi-code-workspace-link.mjs $project).Trim()
  if ($LASTEXITCODE -ne 0 -or !$record.url) { throw 'Package link generation failed.' }
  $variants = @($record.url, $record.url.Replace('kimi-code://open?', 'kimi-code://open/?'))
  Start-Process -FilePath $record.url -ErrorAction Stop
  for ($attempt = 0; $attempt -lt 40 -and !$record.exactProcess; $attempt++) {
    foreach ($process in @(Get-OwnedProcesses)) {
      if ($process.CommandLine -cmatch '(?<![^\s"])(?<uri>kimi-code://[^"\s]+)(?=$|[\s"])' -and $variants -ccontains $Matches['uri']) {
        $record.deliveredUri = $Matches['uri']
        $record.exactProcess = $process | Select-Object ProcessId, ExecutablePath, CommandLine
        break
      }
    }
    if (!$record.exactProcess) { Start-Sleep -Milliseconds 500 }
  }
  if (!$record.exactProcess) { $record.observed = @(Get-OwnedProcesses | Select-Object ProcessId, CommandLine) }
  for ($attempt = 0; $attempt -lt 40 -and !$record.nativeWindow; $attempt++) {
    foreach ($process in @(Get-OwnedProcesses)) {
      $owner = Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue
      if ($owner -and $owner.MainWindowHandle -ne [IntPtr]::Zero -and $owner.MainWindowTitle) {
        $record.nativeWindow = $owner.MainWindowTitle
        $handle = $owner.MainWindowHandle
        break
      }
    }
    if (!$record.nativeWindow) { Start-Sleep -Milliseconds 500 }
  }
  if ($record.nativeWindow -and $record.exactProcess) {
    Start-Sleep -Seconds 9
    $record.workspaceFlow = [ordered]@{ trusted = $false; skippedWelcome = $false }
    $before = Read-AppImage $handle 'before-trust'
    $record.workspaceFlow.before = $before.text
    $state = Get-WorkspaceState $project
    $record.workspaceFlow.catalogBefore = $state
    if ($state.projectsCount -ne 1 -or !$state.matchingRoot -or $state.trustCount -ne 0 -or @(Get-ChildItem -LiteralPath $project -Force).Count -ne 0) {
      throw 'The exact empty scratch project was not the sole untrusted workspace in the app catalog.'
    }
    if ($before.text -notmatch '(?i)Trust this project' -or !$before.trust -or $before.text -notmatch '(?i)Reject') {
      throw 'The owned native window did not show the exact Trust project control.'
    }
    Assert-OwnedForeground $handle $record.exactProcess.ProcessId
    $record.workspaceFlow.focusedWindowPid = $record.exactProcess.ProcessId
    if (![AgentDeeplinksWindow]::ClickIfForeground($handle, [int]$before.trust.x, [int]$before.trust.y)) { throw 'The identified Trust project control could not be safely clicked in its owned foreground window.' }
    $record.workspaceFlow.click = $before.trust
    for ($attempt = 0; $attempt -lt 12 -and !$record.workspaceFlow.trusted; $attempt++) {
      Start-Sleep -Milliseconds 500
      $state = Get-WorkspaceState $project
      $record.workspaceFlow.catalogAfterTrust = $state
      $record.workspaceFlow.trusted = $state.trustCount -eq 1 -and [bool]$state.trustedRoot
    }
    $after = Read-AppImage $handle 'after-trust'
    $record.workspaceFlow.after = $after.text
    if (!$record.workspaceFlow.trusted) { throw 'The visible confirmation did not result in one matching trust record.' }
    if ($after.text -match '(?i)Welcome to Kimi Code' -and $after.text -notmatch '(?i)Trust this project' -and $after.skip) {
      Assert-OwnedForeground $handle $record.exactProcess.ProcessId
      $record.workspaceFlow.skippedWelcome = [AgentDeeplinksWindow]::ClickIfForeground($handle, [int]$after.skip.x, [int]$after.skip.y)
    }
    Start-Sleep -Seconds 5
    $ready = Read-AppImage $handle 'workspace-ready'
    $record.workspaceFlow.ready = $ready.text
    $record.workspaceFlow.visibleProject = $ready.text -match '(?i)Kimi Code workspace'
    $record.workspaceFlow.visibleBlankComposer = $ready.text -match '(?i)Type a message'
    $record.workspaceFlow.stillSignedOut = $ready.text -match '(?i)Not signed in|Sign in'
  }

  if (!$record.exactProcess) { throw 'The installed executable did not expose the byte-exact Shell URI.' }
} finally {
  $record | ConvertTo-Json -Depth 8 | Tee-Object -FilePath (Join-Path $evidence 'runtime.json')
  Stop-OwnedProcesses
}
