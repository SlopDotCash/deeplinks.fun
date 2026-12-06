$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'hermes-windows-mcp'
$evidence = Join-Path $scratch 'evidence'
$msix = Join-Path $scratch 'HermesCanary.msix'
$homePath = Join-Path $scratch 'hermes-home'
$name = 'NousResearch.HermesBundledCanary'
$version = '26.1204.6.4749'
$publisher = 'CN=Nous Research Inc., O=Nous Research Inc., L=Austin, S=Texas, C=US'
$expectedBytes = 1934901476
$expectedSha256 = '1c6211fba90722f91ad753beeff139d23c80d87abbc23a3c838b20bbd248a05a'
$asset = 'https://hermes-assets.nousresearch.com/releases/tag/canary.20261204T064749Z-v0.23.6/HermesBundled-0.23.6%2Bcanary.20261204T064749Z-win-arm64.msix'
$package = $null
$executable = $null
$stage = 'preflight'
$record = [ordered]@{
  os = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').ProductName
  asset = $asset
  sourceCommit = $env:GITHUB_SHA
  architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
  appAccount = $false
  version = '0.23.6+canary.20261204T064749Z'
  vendorSourceCommit = '709cf161f6472271382f0a3e60c6e3e653af7314'
  promptSubmitted = $false
  mcpAccepted = $false
  sdkVersion = '0.1.95'
  sdkSha256 = '744b8c93f4dc174523be28b237449200f7657b1719aaa94b7b025bd1627db13d'
  optionalDismissals = @()
}
New-Item -ItemType Directory -Path $evidence, $homePath -Force | Out-Null

function Free-Bytes([string]$Path) {
  $root = [System.IO.Path]::GetPathRoot($Path)
  return [System.IO.DriveInfo]::new($root).AvailableFreeSpace
}

function Download-Official([string]$Url, [string]$Path, [long]$MaxSize, [int]$Seconds) {
  & curl.exe --silent --show-error --fail --location --retry 2 --retry-delay 2 --retry-max-time $Seconds --connect-timeout 20 --max-time $Seconds --max-filesize $MaxSize --output $Path $Url
  if ($LASTEXITCODE -ne 0) { throw "Official HTTPS download failed for $Url" }
}

function Get-OwnedProcesses {
  if (!$executable) { return }
  $binary = [System.IO.Path]::GetFileName($executable)
  Get-CimInstance Win32_Process -Filter "Name = '$binary'" |
    Where-Object { $_.ExecutablePath -ieq $executable }
}

function Get-WindowSnapshot([IntPtr]$Handle) {
  if ($Handle -eq [IntPtr]::Zero) { return }
  try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $rootElement = [System.Windows.Automation.AutomationElement]::FromHandle($Handle)
    $elements = $rootElement.FindAll([System.Windows.Automation.TreeScope]::Descendants,
      [System.Windows.Automation.Condition]::TrueCondition)
    for ($i = 0; $i -lt [Math]::Min(1200, $elements.Count); $i++) {
      try {
        $current = $elements.Item($i).Current
        if (!$current.IsOffscreen -and $current.Name) { $current.Name }
      } catch {}
    }
  } catch {}
}

function Get-HitTestedControl([IntPtr]$Handle, [string]$Name, [string]$ExpectedType, [switch]$OptionalProviderButton) {
  if ($Handle -eq [IntPtr]::Zero) { return }
  try {
    Add-Type -AssemblyName WindowsBase, UIAutomationClient, UIAutomationTypes
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($Handle)
    $condition = [System.Windows.Automation.PropertyCondition]::new(
      [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
    if ($OptionalProviderButton) { $condition = [System.Windows.Automation.Condition]::TrueCondition }
    $elements = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition)
    $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
    for ($i = 0; $i -lt $elements.Count; $i++) {
      $element = $elements.Item($i)
      $current = $element.Current
      if ($current.IsOffscreen -or !$current.IsEnabled -or
          $current.ControlType.ProgrammaticName -notmatch $ExpectedType) { continue }
      if ($OptionalProviderButton -and ([string]$current.Name -replace '[\u2018\u2019]', "'").Trim() -cne $Name) { continue }
      $point = New-Object System.Windows.Point
      if (!$element.TryGetClickablePoint([ref]$point)) {
        if (!$OptionalProviderButton -or $current.BoundingRectangle.IsEmpty) { continue }
        $box = $current.BoundingRectangle
        $point = [System.Windows.Point]::new($box.Left + ($box.Width / 2), $box.Top + ($box.Height / 2))
      }
      $hit = [System.Windows.Automation.AutomationElement]::FromPoint($point)
      $runtimeId = $element.GetRuntimeId() -join '.'
      for ($depth = 0; $hit -and $depth -lt 6; $depth++) {
        if (($hit.GetRuntimeId() -join '.') -eq $runtimeId) {
          return $element
        }
        $hit = $walker.GetParent($hit)
      }
    }
  } catch {}
}

function Save-OwnedWindow([IntPtr]$Handle, [string]$Filename, [switch]$ForegroundPixels) {
  if ($Handle -eq [IntPtr]::Zero) { return $false }
  Add-Type -AssemblyName System.Drawing
  if (-not ('HermesQAWnd' -as [type])) {
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class HermesQAWnd {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr target, uint flags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@
  }
  $bounds = New-Object HermesQAWnd+Rect
  if (![HermesQAWnd]::GetWindowRect($Handle, [ref]$bounds)) { return $false }
  $width = $bounds.Right - $bounds.Left
  $height = $bounds.Bottom - $bounds.Top
  if ($width -le 0 -or $height -le 0 -or $width -gt 5000 -or $height -gt 5000) { return $false }
  $bitmap = New-Object Drawing.Bitmap($width, $height)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    if ($ForegroundPixels) {
      if ([HermesQAWnd]::GetForegroundWindow() -ne $Handle) {
        $null = [HermesQAWnd]::SetForegroundWindow($Handle)
      }
      if ([HermesQAWnd]::GetForegroundWindow() -ne $Handle) { return $false }
      $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bitmap.Size)
      $saved = $true
    } else {
      $dc = $graphics.GetHdc()
      try { $saved = [HermesQAWnd]::PrintWindow($Handle, $dc, 2) }
      finally { $graphics.ReleaseHdc($dc) }
    }
    if ($saved) { $bitmap.Save((Join-Path $evidence $Filename), [Drawing.Imaging.ImageFormat]::Png) }
    return $saved
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}

function Get-DesktopLog([string[]]$Roots) {
  foreach ($root in $Roots) {
    if (!(Test-Path -LiteralPath $root -PathType Container)) { continue }
    foreach ($log in @(Get-ChildItem -LiteralPath $root -Filter desktop.log -Recurse -Depth 5 -File -ErrorAction SilentlyContinue | Select-Object -First 5)) {
      Get-Content -LiteralPath $log.FullName -Tail 500 -ErrorAction SilentlyContinue
    }
  }
}

function Format-SafeLogLine([string]$Line) {
  $line = $Line -replace '\bBearer\s+[^\s,;]+', 'Bearer [redacted]'
  $line = $line -replace '(?i)(token|secret|key|password|authorization)(["'']?\s*[=:]\s*["'']?)[^\s"'',;]+', '$1$2[redacted]'
  $line = $line -replace '(https?://[^\s?]+)\?[^\s]+', '$1?[redacted]'
  return $line
}

try {
  if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -cne 'Arm64') { throw 'Expected a disposable Windows ARM64 hosted runner.' }
  if (!(Get-Command Add-AppxPackage -ErrorAction SilentlyContinue)) { throw 'Stock Windows MSIX deployment is unavailable.' }
  if (Get-AppxPackage -Name $name) { throw 'A pre-existing Hermes canary would invalidate the cold-install test.' }
  $defaultHomes = @(
    (Join-Path $env:LOCALAPPDATA 'hermes'),
    (Join-Path $env:USERPROFILE '.hermes')
  )
  foreach ($path in $defaultHomes) {
    if (Test-Path -LiteralPath $path) { throw 'Hermes state already exists on the runner.' }
  }
  $record.scratchFreeInitial = Free-Bytes $scratch
  if ($record.scratchFreeInitial -lt ($expectedBytes + 2GB)) { throw 'Insufficient runner disk space for the official package.' }

  $stage = 'download'
  Write-Host 'Downloading the checksum-pinned official ARM64 canary.'
  Download-Official $asset $msix $expectedBytes 420
  $record.bytes = (Get-Item -LiteralPath $msix).Length
  if ($record.bytes -ne $expectedBytes) { throw 'MSIX size mismatch.' }
  $record.sha256 = (Get-FileHash -LiteralPath $msix -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($record.sha256 -cne $expectedSha256) { throw 'The contents differ from the publisher MSIX receipt.' }

  $stage = 'signature'
  $signature = Get-AuthenticodeSignature -LiteralPath $msix
  $record.authenticode = $signature.Status.ToString()
  $record.certificateSubject = $signature.SignerCertificate.Subject
  $record.certificateThumbprint = $signature.SignerCertificate.Thumbprint
  if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -ne $publisher) {
    $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
    $signtool = Get-ChildItem -LiteralPath $kits -Directory |
      Sort-Object Name -Descending |
      ForEach-Object { Get-Item -LiteralPath (Join-Path $_.FullName 'x64\signtool.exe') -ErrorAction SilentlyContinue } |
      Select-Object -First 1
    if (!$signtool) { throw 'PowerShell Authenticode did not validate the publisher, and Windows SDK SignTool is absent.' }
    $toolOutput = @(& $signtool.FullName verify /pa /v $msix)
    $status = $LASTEXITCODE
    $toolOutput | Set-Content -LiteralPath (Join-Path $evidence 'signtool.txt') -Encoding UTF8
    if ($status -ne 0 -or ($toolOutput -join "`n") -notmatch 'Issued to: Nous Research Inc\.') {
      throw 'Microsoft SignTool did not verify a trusted Nous Research signing certificate.'
    }
    $record.signatureVerifiedBy = 'Microsoft SignTool verify /pa'
  } else {
    $record.signatureVerifiedBy = 'Get-AuthenticodeSignature'
  }
  Write-Host "Trusted signature verified by $($record.signatureVerifiedBy)."

  $stage = 'shipped manifest'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::OpenRead($msix)
  try {
    $manifestEntry = $zip.GetEntry('AppxManifest.xml')
    if (!$manifestEntry -or $manifestEntry.Length -gt 1048576) { throw 'No bounded AppxManifest.xml in the MSIX.' }
    $reader = [System.IO.StreamReader]::new($manifestEntry.Open())
    try { $manifestContent = $reader.ReadToEnd() } finally { $reader.Dispose() }
    $uncompressed = 0L
    foreach ($entry in $zip.Entries) { $uncompressed += $entry.Length }
    $record.uncompressedBytes = $uncompressed
  } finally {
    $zip.Dispose()
  }
  [xml]$manifest = $manifestContent
  $manifestContent | Set-Content -LiteralPath (Join-Path $evidence 'shipped-manifest.xml') -Encoding UTF8
  $identity = $manifest.SelectSingleNode("/*[local-name()='Package']/*[local-name()='Identity']")
  if ($identity.GetAttribute('Name') -ne $name -or $identity.GetAttribute('Version') -ne $version -or
      $identity.GetAttribute('Publisher') -ne $publisher -or $identity.GetAttribute('ProcessorArchitecture') -ne 'arm64') {
    throw 'Signed MSIX identity did not match the pinned release.'
  }
  $protocol = $manifest.SelectSingleNode("//*[local-name()='Protocol' and @Name='hermes']")
  if (!$protocol) { throw 'The signed canary does not declare the exact stock hermes protocol.' }
  $application = $protocol.SelectSingleNode("ancestor::*[local-name()='Application']")
  if (!$application -or $application.GetAttribute('Executable') -ne 'app\hermes-canary.exe') {
    throw 'Unable to identify the signed protocol executable.'
  }
  $record.manifestExecutable = $application.GetAttribute('Executable')
  $record.minOS = $manifest.SelectSingleNode("//*[local-name()='TargetDeviceFamily']").GetAttribute('MinVersion')
  $record.installFreeBytes = Free-Bytes $env:SystemDrive
  if ($record.installFreeBytes -lt ($uncompressed + 2GB)) { throw 'System drive lacks space to deploy the signed payload.' }

  $stage = 'Add-AppxPackage'
  Write-Host 'Installing the canary through stock Add-AppxPackage.'
  $installationClock = [Diagnostics.Stopwatch]::StartNew()
  Add-AppxPackage -Path $msix -ErrorAction Stop
  $record.installSeconds = [Math]::Round($installationClock.Elapsed.TotalSeconds, 1)
  Write-Host "Stock MSIX deployment completed after $($record.installSeconds) seconds."
  $package = Get-AppxPackage -Name $name | Select-Object -First 1
  if (!$package -or $package.Version.ToString() -ne $version -or $package.Status.ToString() -ne 'Ok') {
    throw 'Canary did not register as the pinned deployment.'
  }
  $installed = Get-AppxPackageManifest -Package $package.PackageFullName
  if (!$installed.SelectSingleNode("//*[local-name()='Protocol' and @Name='hermes']")) { throw 'Installed package did not register the hermes protocol.' }
  $record.packageFullName = $package.PackageFullName
  $record.packageFamilyName = $package.PackageFamilyName
  $record.registeredScheme = 'hermes'
  $executable = [System.IO.Path]::GetFullPath((Join-Path $package.InstallLocation $record.manifestExecutable))
  if (!$executable.StartsWith(($package.InstallLocation.TrimEnd('\') + '\'), [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Registered executable is outside the expected package.'
  }
  if (@(Get-OwnedProcesses).Count -gt 0) { throw 'The Hermes executable was already running after installation.' }
  $reader = [IO.BinaryReader]::new([IO.File]::OpenRead($executable))
  try {
    $reader.BaseStream.Position = 0x3C
    $position = $reader.ReadUInt32()
    $reader.BaseStream.Position = $position
    if ($reader.ReadUInt32() -ne 0x00004550) { throw 'The installed executable is not a PE image.' }
    $record.installedMachineId = '0x{0:X4}' -f $reader.ReadUInt16()
    if ($record.installedMachineId -cne '0xAA64') { throw 'The installed protocol handler is not an ARM64 executable.' }
  } finally { $reader.Dispose() }




  $stage = 'isolate profile and reserve one loopback endpoint'
  $env:HERMES_HOME = $homePath
  $env:HERMES_DESKTOP_USER_DATA_DIR = Join-Path $scratch 'electron-data'
  $env:HERMES_DESKTOP_IGNORE_EXISTING = '1'
  $env:HERMES_DESKTOP_ISOLATED_BACKEND = '1'
  $env:HERMES_DESKTOP_CDP_PORT = 'off'
  if ($null -ne [Environment]::GetEnvironmentVariable('HERMES_HOME', 'User')) {
    throw 'The disposable user already has a Hermes home setting.'
  }
  [Environment]::SetEnvironmentVariable('HERMES_HOME', $homePath, 'User')
  $userHermesHomeSet = $true
  $configPath = Join-Path $homePath 'config.yaml'
  'mcp_servers: {}' | Set-Content -LiteralPath $configPath -Encoding ASCII

  $sink = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $sink.Start()
  $serverName = 'windows-review-qa'
  $endpoint = 'http://127.0.0.1:' + $sink.LocalEndpoint.Port + '/mcp'
  $sdkEntry = Join-Path $env:RUNNER_TEMP 'hermes-mcp-sdk/package/dist/index.js'
  $installedSdk = Get-Content -Raw -LiteralPath (Join-Path $env:RUNNER_TEMP 'hermes-mcp-sdk/package/package.json') | ConvertFrom-Json
  if ($installedSdk.version -cne $record.sdkVersion) { throw 'Unexpected published SDK version.' }
  $generate = @'
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const { getAgentLink } = await import(pathToFileURL(process.argv[1]));
const [name, endpoint] = process.argv.slice(2);
const config = { url: endpoint };
const href = getAgentLink('hermes','desktop',{action:'mcp-install', target:name, config:JSON.stringify(config)});
assert.equal(href, 'hermes://mcp/install?name=' + name + '&config=' + Buffer.from(JSON.stringify(config)).toString('base64url'));
console.log(href);
'@
  $uri = & node --input-type=module -e $generate $sdkEntry $serverName $endpoint
  if ($LASTEXITCODE -ne 0 -or $uri -notlike 'hermes://mcp/install?name=*') {
    throw 'Published SDK failed to produce the exact documented MCP review link.'
  }
  $record.fixtureName = $serverName
  $record.fixtureEndpoint = $endpoint
  $record.exactPublishedUri = $uri
  $record.coldPids = @(Get-OwnedProcesses | Select-Object -ExpandProperty ProcessId)
  if ($record.coldPids.Count -ne 0) { throw 'Cold dispatch requires no Hermes process from the installed package.' }

  $stage = 'start stock Hermes and wait for optional first-run setup'
  $record.coldLaunchUri = 'hermes://launch'
  Start-Process -FilePath $record.coldLaunchUri -ErrorAction Stop
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $handle = [IntPtr]::Zero
  $reviewTitle = 'Add MCP server?'
  $reviewButton = 'Add server'
  $tourButton = "Let's get to work"
  $record.gatewayReady = $false
  $record.sentWhileWarm = $false
  do {
    $main = @(Get-OwnedProcesses | ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
      Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1)
    if (!$main) { Start-Sleep -Seconds 2; continue }
    $handle = $main[0].MainWindowHandle
    $record.windowPid = $main[0].Id
    $view = @(Get-WindowSnapshot $handle)
    $text = $view -join [Environment]::NewLine
    if ($text -match '(?i)agree to|accept terms|allow permissions|sign in to continue') {
      throw 'The signed app requested account or permission setup.'
    }
    if (!$record.sentWhileWarm) {
      $logs = @(Get-DesktopLog @($homePath))
      $record.gatewayReady = @($logs | Where-Object { $_ -match '\[backend\] Hermes gateway is ready' }).Count -gt 0
      if ($record.gatewayReady -and 'Set up your agent' -in $view -and 'Skip setup' -notin $record.optionalDismissals) {
        $null = Save-OwnedWindow $handle 'optional-setup.png'
        $button = Get-HitTestedControl $handle 'Skip setup' '^ControlType\.Button$'
        $invoke = $null
        if ($button -and $button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
          $invoke.Invoke()
          $record.optionalDismissals += 'Skip setup'
        }
        Start-Sleep -Seconds 2
        continue
      }
      if ($record.gatewayReady -and 'Set up your agent' -notin $view -and 'Skip setup' -in $record.optionalDismissals -and
          ('Chats' -in $view -or 'No chats yet' -in $view)) {
        $record.preDispatchPid = $main[0].Id
        $record.preDispatchWindow = $handle.ToInt64()
        $record.profileConfigBeforeSha256 = (Get-FileHash -LiteralPath $configPath -Algorithm SHA256).Hash.ToLowerInvariant()
        $record.preDispatchNativeMcpDeliveries = @($logs | Where-Object { $_ -match '\[deeplink\] delivered mcp/install' }).Count
        if ($record.preDispatchNativeMcpDeliveries -ne 0) { throw 'MCP was already delivered before the warm trigger.' }
        $stage = 'dispatch exact published MCP URL through warm stock Windows Shell'
        Start-Process -FilePath $uri -ErrorAction Stop
        $record.sentWhileWarm = $true
        $record.shellAccepted = $true
        $record.warmDispatchSeconds = [Math]::Round($clock.Elapsed.TotalSeconds, 1)
      }
      Start-Sleep -Seconds 2
      continue
    }
    if ($main[0].Id -ne $record.preDispatchPid -or $handle.ToInt64() -ne $record.preDispatchWindow) {
      throw 'Warm dispatch did not remain in the same owned process and window.'
    }
    if ($reviewTitle -in $view) {
      $record.reviewVisible = $true
      $record.lastWindow = $view | Select-Object -First 100
      $record.reviewEndpointVisible = $text.Contains($endpoint)
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
      $type = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Edit)
      $record.exactServerName = $false
      foreach ($edit in $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $type)) {
        $value = $null
        if (!$edit.Current.IsOffscreen -and $edit.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value) -and
            $value.Current.Value -ceq $serverName) { $record.exactServerName = $true; break }
      }
      $record.confirmVisible = $reviewButton -in $view
      $record.cancelVisible = 'Cancel' -in $view
      $record.reviewJsonVisible = 'Server JSON' -in $view
      $record.cancelHitTested = [bool](Get-HitTestedControl $handle 'Cancel' '^ControlType\.Button$')
      if ($record.gatewayReady -and $record.reviewEndpointVisible -and $record.exactServerName -and $record.confirmVisible -and
          $record.cancelVisible -and $record.reviewJsonVisible -and $record.cancelHitTested -and
          (Save-OwnedWindow $handle 'foreground-candidate.png' -ForegroundPixels)) {
        $foregroundImage = Join-Path $evidence 'foreground-candidate.png'
        if ((Get-Item -LiteralPath $foregroundImage).Length -ge 19000) {
          Move-Item -LiteralPath $foregroundImage -Destination (Join-Path $evidence 'review.png')
          $record.reviewCaptureMethod = 'CopyFromScreen with Hermes HWND in the foreground'
          $record.reviewCaptured = $true
          $record.reviewPixelSha256 = (Get-FileHash -LiteralPath (Join-Path $evidence 'review.png') -Algorithm SHA256).Hash.ToLowerInvariant()
          break
        }
      }
    }

    Start-Sleep -Seconds 2
  } while ($clock.Elapsed.TotalSeconds -lt 250)

  if (!$record.reviewCaptured) {
    $record.lastWindow = $view | Select-Object -First 100
    $record.boundaryCapture = Save-OwnedWindow $handle 'review-unconfirmed.png'
    throw 'Exact HTTP MCP review did not meet the owned-window proof.'
  }
  $record.secondsAfterWarmDispatch = [Math]::Round($clock.Elapsed.TotalSeconds - $record.warmDispatchSeconds, 1)
  $stage = 'check exact delivery and untouched review side effects'
  $record.warmNativeMcpDeliveries = @(Get-DesktopLog @($homePath) | Where-Object { $_ -match '\[deeplink\] delivered mcp/install' }).Count
  if ($record.warmNativeMcpDeliveries -ne 1) { throw 'Warm MCP delivery was not logged exactly once.' }
  $record.loopbackConnectionPending = $sink.Pending()
  $record.profileConfigAfterSha256 = (Get-FileHash -LiteralPath $configPath -Algorithm SHA256).Hash.ToLowerInvariant()
  $record.fixtureInAnyScratchConfig = [bool](@(
    Get-ChildItem -LiteralPath $homePath -Filter config.yaml -Recurse -File -ErrorAction SilentlyContinue |
      Select-String -SimpleMatch $serverName
  ).Count)
  if ($record.loopbackConnectionPending -or $record.fixtureInAnyScratchConfig -or
      $record.profileConfigBeforeSha256 -cne $record.profileConfigAfterSha256) {
    throw 'Review unexpectedly attempted a connection or persisted the fixture.'
  }
  $stage = 'complete'
} catch {
  $record.error = $_.Exception.Message
  throw
} finally {
  $record.stage = $stage
  if ($sink) { $sink.Stop() }
  if ($homePath) {
    @(Get-DesktopLog @($homePath)) | Where-Object { $_ -match '\[deeplink\]|\[backend\]|\[boot\].*(fail|deadline)' } |
      Select-Object -Last 60 | ForEach-Object { Format-SafeLogLine $_ } |
      Set-Content -LiteralPath (Join-Path $evidence 'safe-runtime.log') -Encoding UTF8
  }
  if ($executable) {
    try { Get-OwnedProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } } catch {}
  }
  if ($userHermesHomeSet) { [Environment]::SetEnvironmentVariable('HERMES_HOME', $null, 'User') }
  $record | ConvertTo-Json -Depth 7 | Set-Content -LiteralPath (Join-Path $evidence 'evidence.json') -Encoding UTF8
}
