$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Use a fresh GitHub-hosted desktop.' }
$scratch = Join-Path $env:RUNNER_TEMP 'kimi-work-render'
$evidence = Join-Path $scratch 'evidence'
$install = Join-Path $scratch 'installed'
$installer = Join-Path $scratch 'kimi_3.2.31.exe'
$registered = 'Registry::HKEY_CLASSES_ROOT\kimi-work\shell\open\command'
$binary = $null
$since = Get-Date
New-Item -Path $evidence -ItemType Directory | Out-Null
$record = [ordered]@{
  stage = 'preflight'
  os = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').ProductName
  architecture = $env:PROCESSOR_ARCHITECTURE
  accountUsed = $false
  formInput = @()
  usedDefaultFreshRunnerProfile = $true
}

function Get-OwnedKimiProcesses {
  if ($binary) {
    Get-Process -Name $binary.BaseName -ErrorAction SilentlyContinue |
      Where-Object { $_.Path -ieq $binary.FullName }
  }
}

function Get-KimiSurface {
  $uiRoot = [System.Windows.Automation.AutomationElement]::RootElement
  foreach ($app in @(Get-OwnedKimiProcesses)) {
    try {
      $pidFilter = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $app.Id)
      foreach ($window in $uiRoot.FindAll([System.Windows.Automation.TreeScope]::Children, $pidFilter)) {
        $data = $window.Current
        if ($data.IsOffscreen -or $data.NativeWindowHandle -eq 0 -or
            $data.BoundingRectangle.Width -lt 80 -or $data.BoundingRectangle.Height -lt 60) { continue }
        $children = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants,
          [System.Windows.Automation.Condition]::TrueCondition)
        $labels = for ($i = 0; $i -lt [Math]::Min(450, $children.Count); $i++) {
          try {
            $child = $children.Item($i).Current
            if (!$child.IsOffscreen -and $child.Name -and $child.Name.Length -lt 220) {
              [ordered]@{
                text = $child.Name
                type = $child.ControlType.ProgrammaticName
                enabled = $child.IsEnabled
              }
            }
          } catch {}
        }
        [ordered]@{
          pid = $app.Id
          handle = $data.NativeWindowHandle
          title = $data.Name
          bounds = [ordered]@{
            x = $data.BoundingRectangle.X
            y = $data.BoundingRectangle.Y
            width = $data.BoundingRectangle.Width
            height = $data.BoundingRectangle.Height
          }
          labels = @($labels)
        }
      }
    } catch {
      $record.accessibilityReadError = $_.Exception.Message
    }
  }
}

function Save-KimiScreen([string]$Name) {
  $foreground = [KimiWorkQA]::GetForegroundWindow()
  if ($foreground -eq [IntPtr]::Zero -or [KimiWorkQA]::IsIconic($foreground)) { return $false }
  [uint32]$foregroundPid = 0
  [void][KimiWorkQA]::GetWindowThreadProcessId($foreground, [ref]$foregroundPid)
  if (!(@(Get-OwnedKimiProcesses | ForEach-Object Id) -contains $foregroundPid)) { return $false }
  $frame = [KimiWorkQA+Rect]::new()
  if (![KimiWorkQA]::GetWindowRect($foreground, [ref]$frame)) { return $false }
  $screen = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $bounds = [Drawing.Rectangle]::Intersect($screen,
    [Drawing.Rectangle]::FromLTRB($frame.Left, $frame.Top, $frame.Right, $frame.Bottom))
  if ($bounds.Width -lt 80 -or $bounds.Height -lt 60 -or
      $bounds.Width -gt 3840 -or $bounds.Height -gt 2160) { return $false }
  $bitmap = [Drawing.Bitmap]::new($bounds.Width, $bounds.Height)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    if ([KimiWorkQA]::GetForegroundWindow() -ne $foreground) { return $false }
    $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bitmap.Size)
    if ([KimiWorkQA]::GetForegroundWindow() -ne $foreground) { return $false }
    $bitmap.Save((Join-Path $evidence $Name), [Drawing.Imaging.ImageFormat]::Png)
    $record.capturedWindows += [ordered]@{
      filename = $Name
      foregroundPid = $foregroundPid
      handle = $foreground.ToInt64()
      capture = 'Composited screen rectangle of the foreground Kimi HWND'
    }
    return $true
  } catch {
    $record.captureError = $_.Exception.Message
    return $false
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}


function Wait-WorkSurface([string]$name, [int]$expectedPid = 0) {
  $timer = [System.Diagnostics.Stopwatch]::StartNew()
  do {
    $foreground = [KimiWorkQA]::GetForegroundWindow()
    $owned = @(Get-KimiSurface | Where-Object { $_.handle -eq $foreground.ToInt64() -and (!$expectedPid -or $_.pid -eq $expectedPid) })
    foreach ($surface in $owned) {
      $text = ($surface.labels | ForEach-Object text) -join ' | '
      $record[$name + 'LastLabels'] = $text
      if ($text -match '\bKIMI Work\b' -and $text -match '\bSelect project\b' -and
          $text -match 'Log in' -and $text -match 'Phone number' -and $text -match 'Verification code') {
        if (Save-KimiScreen ($name + '.png')) {
          return [ordered]@{pid = $surface.pid; handle = $surface.handle; title = $surface.title; visibleLabels = $text; screenshot = $name + '.png'}
        }
      }
    }
    Start-Sleep -Milliseconds 850
  } while ($timer.Elapsed.TotalSeconds -lt 48)
  [void](Save-KimiScreen ($name + '-last.png'))
  throw ('The owned foreground Work and sign-in surface did not appear for ' + $name)
}

try {
  Add-Type -AssemblyName WindowsBase, UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class KimiWorkQA {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int showCommand);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
}
'@
  if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -or (Test-Path -LiteralPath $registered)) {
    throw 'Expected a fresh x64 runner without an existing Kimi Work handler.'
  }
  if (Get-Process -Name Kimi -ErrorAction SilentlyContinue) {
    throw 'A Kimi process already existed in the fresh runner.'
  }

  $record.stage = 'official installer'
  $artifact = 'https://kimi-img.moonshot.cn/app/download/windows/kimi_3.2.31.exe'
  & curl.exe --fail --silent --show-error --location --proto '=https' --retry 1 --max-time 150 --max-filesize 451000000 --output $installer $artifact
  if ($LASTEXITCODE -ne 0 -or (Get-Item -LiteralPath $installer).Length -ne 450354368) {
    throw 'The vendor installer download failed the size check.'
  }
  $record.installerUrl = $artifact
  $record.installerBytes = (Get-Item -LiteralPath $installer).Length
  $record.installerSha256 = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($record.installerSha256 -cne '265034bcee13d2e409e3fb3e6c3d4e121fc5345885062875c7b0db2668eeb875') {
    throw 'Vendor installer failed the pinned SHA-256 check.'
  }
  $signature = Get-AuthenticodeSignature -LiteralPath $installer
  $record.installerSignature = [ordered]@{
    status = [string]$signature.Status
    publisher = $signature.SignerCertificate.Subject
  }
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'SERIALNUMBER=91110108MACG2KBH8F') {
    throw 'Vendor installer failed Authenticode or publisher identity checks.'
  }
  $setup = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$install") -PassThru
  if (!$setup.WaitForExit(120000) -or $setup.ExitCode -ne 0) {
    throw 'Verified Kimi installer did not exit successfully within 120 seconds.'
  }
  $binary = @($install, (Join-Path $env:LOCALAPPDATA 'Programs\Kimi'), (Join-Path $env:ProgramFiles 'Kimi')) |
    Where-Object { Test-Path -LiteralPath $_ } |
    ForEach-Object { Get-ChildItem -LiteralPath $_ -File -Filter 'Kimi.exe' } |
    Select-Object -First 1
  $record.appVersion = $binary.VersionInfo.ProductVersion
  if (!$binary -or $record.appVersion -notmatch '^3\.2\.31(?:\.|$)') { throw 'Unexpected installed Kimi executable version.' }
  $installedSignature = Get-AuthenticodeSignature -LiteralPath $binary.FullName
  $record.installedSignature = [ordered]@{
    status = [string]$installedSignature.Status
    publisher = $installedSignature.SignerCertificate.Subject
    executableSha256 = (Get-FileHash -LiteralPath $binary.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  }
  if ($installedSignature.Status -ne 'Valid' -or
      $installedSignature.SignerCertificate.Subject -notmatch 'SERIALNUMBER=91110108MACG2KBH8F') {
    throw 'Installed Kimi executable failed Authenticode or publisher identity checks.'
  }
  $record.handler = (Get-Item -LiteralPath $registered).GetValue('')
  if ($record.handler -notlike "*$($binary.FullName)*" -or $record.handler -notmatch '%1') {
    throw 'Stock scheme handler does not refer to the verified install and URI argument.'
  }

  $record.capturedWindows = @()
  $record.setupStartedApp = @(Get-OwnedKimiProcesses).Count -ne 0
  if ($record.setupStartedApp) {
    $record.setupWindows = @(Get-KimiSurface)
    [void](Save-KimiScreen 'setup-autostart.png')
    Get-OwnedKimiProcesses | Stop-Process -Force
  }
  if (@(Get-OwnedKimiProcesses).Count -ne 0) { throw 'Kimi is still running before the measured launch.' }

  $record.stage = 'verify exact published SDK'
  $archive = Join-Path $scratch 'agent-deeplinks.tgz'
  $tarball = 'https://registry.npmjs.org/agent-deeplinks/-/agent-deeplinks-0.1.90.tgz'
  $record.sdkSha256 = 'c4b42a53107d74add304fec505be636bb484366e991642ac07d44ca9ab196b32'
  & curl.exe --fail --silent --show-error --proto '=https' --max-time 30 --max-filesize 230000 --output $archive $tarball
  if ($LASTEXITCODE -ne 0 -or (Get-Item -LiteralPath $archive).Length -ne 211806 -or
      (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ine $record.sdkSha256) {
    throw 'The exact published npm package did not match the pinned digest.'
  }
  & tar.exe -xzf $archive -C $scratch
  if ($LASTEXITCODE -ne 0) { throw 'The verified npm package could not be extracted.' }
  $packageDir = Join-Path $scratch 'package'
  $record.sdkVersion = (Get-Content -LiteralPath (Join-Path $packageDir 'package.json') -Raw | ConvertFrom-Json).version
  $uri = (& node -e 'const u = require("node:url"); import(u.pathToFileURL(process.argv[1])).then(m=>console.log(m.getAgentLink("kimi","desktop")))' (Join-Path $packageDir 'dist/index.js')).Trim()
  if ($LASTEXITCODE -ne 0 -or $record.sdkVersion -cne '0.1.90' -or $uri -cne 'kimi-work://home') {
    throw 'Unexpected published library URL.'
  }
  $record.libraryHref = $uri
  if (@(Get-OwnedKimiProcesses).Count -ne 0) { throw 'Kimi was running before the cold Shell launch.' }

  $record.stage = 'cold stock Shell launch'
  $record.cold = [ordered]@{ processAbsent = $true; shellDispatchedUri = $uri }
  Start-Process -FilePath $uri -ErrorAction Stop
  $record.cold.window = Wait-WorkSurface 'cold-work'
  $workPid = $record.cold.window.pid
  $coldProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $workPid"
  if ($coldProcess.ExecutablePath -ine $binary.FullName -or
      $coldProcess.CommandLine -cnotmatch '(^|[\s"])kimi-work://home/?([\s"]|$)') {
    throw 'The Kimi Work window did not belong to the installed executable that received the cold Shell link.'
  }
  $record.cold.processCommandLine = $coldProcess.CommandLine
  $record.cold.shellDeliveredUri = [regex]::Match($coldProcess.CommandLine, 'kimi-work://home/?').Value

  $record.stage = 'minimize only the verified owned window'
  $coldHandle = [IntPtr]$record.cold.window.handle
  if ([KimiWorkQA]::GetForegroundWindow() -ne $coldHandle) { throw 'The verified cold window lost focus before minimize.' }
  [void][KimiWorkQA]::ShowWindowAsync($coldHandle, 6)
  for ($attempt = 0; $attempt -lt 15 -and ![KimiWorkQA]::IsIconic($coldHandle); $attempt++) {
    Start-Sleep -Milliseconds 200
  }
  $record.warm = [ordered]@{
    shellDispatchedUri = $uri
    originalPid = $workPid
    originalHandle = $coldHandle.ToInt64()
    originalWasMinimized = [KimiWorkQA]::IsIconic($coldHandle)
    originalStillRunning = @(Get-OwnedKimiProcesses | Where-Object Id -eq $workPid).Count -eq 1
  }
  if (!$record.warm.originalWasMinimized -or !$record.warm.originalStillRunning -or
      [KimiWorkQA]::GetForegroundWindow() -eq $coldHandle) {
    throw 'The original native window did not enter the minimized background control state.'
  }

  $record.stage = 'warm stock Shell reactivation'
  Start-Process -FilePath $uri -ErrorAction Stop
  $record.warm.window = Wait-WorkSurface 'warm-work' $workPid
  $record.warm.sameWindow = $record.warm.window.handle -eq $coldHandle.ToInt64()
  $record.warm.originalWasRestored = ![KimiWorkQA]::IsIconic($coldHandle)
  if (!$record.warm.sameWindow -or !$record.warm.originalWasRestored) {
    throw 'Warm dispatch did not restore the minimized native window.'
  }
  $record.stage = 'complete'
} catch {
  $record.error = $_.Exception.Message
  throw
} finally {
  $record | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $evidence 'proof.json') -Encoding UTF8
  Write-Host "Stage: $($record.stage); screenshots: $(@($record.capturedWindows).Count)"
  Get-OwnedKimiProcesses | Stop-Process -Force -ErrorAction SilentlyContinue
}
