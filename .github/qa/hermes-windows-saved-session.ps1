$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'hermes-windows-saved-session'
$evidence = Join-Path $scratch 'evidence'
$msix = Join-Path $scratch 'HermesCanary.msix'
$homePath = Join-Path $scratch 'hermes-home'
$name = 'NousResearch.HermesBundledCanary'
$version = '26.1129.16.1541'
$publisher = 'CN=Nous Research Inc., O=Nous Research Inc., L=Austin, S=Texas, C=US'
$expectedBytes = 2761988786
$expectedSha256 = '3c1e65bf01aa417c8fec6d48af050817a7f975beef79c220ec7b496376face86'
$asset = 'https://hermes-assets.nousresearch.com/releases/tag/canary.20261129T161541Z-v0.23.5/HermesBundled-0.23.5%2Bcanary.20261129T161541Z-win-x64.msix'
$package = $null
$executable = $null
$stage = 'preflight'
$record = [ordered]@{
  os = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion').ProductName
  asset = $asset
  sourceCommit = $env:GITHUB_SHA
  appAccount = $false
  version = '0.23.5+canary.20261129T161541Z'
  vendorSourceCommit = '4b8866474cc77db7ae114af514ef0f7bf4fac236'
  promptSubmitted = $false
  providerConfigured = $false
  cases = @()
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

function Save-OwnedWindow([IntPtr]$Handle, [string]$Filename) {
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
    $dc = $graphics.GetHdc()
    try { $saved = [HermesQAWnd]::PrintWindow($Handle, $dc, 2) }
    finally { $graphics.ReleaseHdc($dc) }
    if ($saved) { $bitmap.Save((Join-Path $evidence $Filename), [Drawing.Imaging.ImageFormat]::Png) }
    return $saved
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}

function Get-ScreenshotText([string]$Filename, [string]$Target = '', [string]$Alternate = '') {
  $ocrScript = Join-Path $PSScriptRoot 'hermes-windows-saved-session-pixels.py'
  $path = Join-Path $evidence $Filename
  $data = if ($Target) { & python $ocrScript $path $Target $Alternate } else { & python $ocrScript $path }
  if ($LASTEXITCODE -ne 0) { throw 'The independent screenshot text reader failed.' }
  return ($data | ConvertFrom-Json)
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

function Get-BackendProbe([string]$PackageRoot) {
  $result = [ordered]@{ processes = @(); listeners = @(); httpProbes = @() }
  try {
    $processes = @(Get-CimInstance -Query 'SELECT Name, ExecutablePath, CommandLine, ProcessId, ParentProcessId FROM Win32_Process')
    $prefix = $PackageRoot.TrimEnd('\') + '\'
    $owned = @($processes | Where-Object {
      $_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)
    })
    $ids = @($owned.ProcessId)
    $children = @($processes | Where-Object {
      $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids -and $_.Name -match 'hermes|python|wsl|uv'
    })
    $owned = @($owned + $children)
    $result.processes = @($owned | ForEach-Object {
      [ordered]@{
        name = $_.Name
        pid = $_.ProcessId
        parentPid = $_.ParentProcessId
        executable = $_.ExecutablePath
        gatewayArgument = $_.CommandLine -match '(?i)\bgateway\b'
        dashboardArgument = $_.CommandLine -match '(?i)\bdashboard\b'
      }
    })
    $ids = @($owned.ProcessId)
    if ($ids.Count -eq 0) { return $result }

    $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object {
      $_.OwningProcess -in $ids -and $_.LocalAddress -in @('127.0.0.1','::1')
    } | Select-Object -First 4)
    $result.listeners = @($listeners | ForEach-Object {
      [ordered]@{ pid = $_.OwningProcess; address = $_.LocalAddress; port = $_.LocalPort }
    })
    foreach ($listener in $listeners) {
      $address = $listener.LocalAddress
      if ($address -eq '::1') { $address = '[::1]' }
      $url = "http://${address}:$($listener.LocalPort)/health"
      $probe = [ordered]@{ url = $url; hermesReady = $false }
      try {
        $response = Invoke-WebRequest -Uri $url -UseBasicParsing -MaximumRedirection 0 -TimeoutSec 2
        $probe.status = [int]$response.StatusCode
        if ($response.StatusCode -eq 200 -and $response.Content.Length -le 16384) {
          $bodyText = if ($response.Content -is [byte[]]) {
            [System.Text.Encoding]::UTF8.GetString($response.Content)
          } else { [string]$response.Content }
          $body = ConvertFrom-Json -InputObject $bodyText
          if ($body.status -eq 'ok' -and $body.platform -eq 'hermes-agent') {
            $probe.hermesReady = $true
            $probe.version = $body.version
          }
        }
      } catch {
        if ($_.Exception.Response) { $probe.status = [int]$_.Exception.Response.StatusCode }
        else { $probe.errorType = $_.Exception.GetType().Name }
      }
      $result.httpProbes += $probe
    }
  } catch {
    $result.diagnosticError = $_.Exception.GetType().Name
  }
  return $result
}

try {
  if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'Runner is not x64.' }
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
  Write-Host 'Downloading the checksum-pinned official x64 canary.'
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
      $identity.GetAttribute('Publisher') -ne $publisher -or $identity.GetAttribute('ProcessorArchitecture') -ne 'x64') {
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


  $stage = 'extract signed fixture runtime to scratch'
  $seedRuntime = Join-Path $env:RUNNER_TEMP 'hseed'
  $extract = Join-Path $PSScriptRoot 'hermes-windows-saved-session-extract.py'
  $record.seedRuntimeExtraction = & python $extract $msix $seedRuntime | ConvertFrom-Json
  if ($LASTEXITCODE -ne 0 -or $record.seedRuntimeExtraction.files -lt 1000 -or
      $record.seedRuntimeExtraction.bytes -lt 100MB -or
      $record.seedRuntimeExtraction.pythonExecutableSha256 -cne '8e27038bb76bb11a493001238b8001decbc9c7879487151810c9317135fb276d' -or
      $record.seedRuntimeExtraction.sessionDbModuleSha256 -cne '55373fae961fd8b1d928d0e6dfe0fd5d9ad5588ae3e154b432f9ab9440c003e9') {
    throw 'The signed MSIX fixture components were not extracted.'
  }
  $stage = 'seed disposable sessions through the signed archive SessionDB'
  $env:HERMES_HOME = $homePath
  $env:HERMES_DESKTOP_USER_DATA_DIR = Join-Path $scratch 'electron-data'
  $env:HERMES_DESKTOP_IGNORE_EXISTING = '1'
  $env:HERMES_DESKTOP_ISOLATED_BACKEND = '1'
  $env:HERMES_DESKTOP_CDP_PORT = 'off'
  if ($null -ne [Environment]::GetEnvironmentVariable('HERMES_HOME', 'User')) {
    throw 'The disposable user already has a Hermes home setting.'
  }
  # Explorer can use a stale process environment. The app explicitly supports this stock user-scoped setting.
  [Environment]::SetEnvironmentVariable('HERMES_HOME', $homePath, 'User')
  $userHermesHomeSet = $true
  $profileRoots = @($homePath)
  $fixtures = @(
    [ordered]@{ id = '20261129_193301_a7f6d2'; title = 'Sable scratch session'; marker = 'Sable transcript marker 7285' },
    [ordered]@{ id = '20261129_193302_f1c4a8'; title = 'Pearl scratch session'; marker = 'Pearl transcript marker 1620' }
  )
  $fixtureFile = Join-Path $scratch 'fixtures.json'
  ConvertTo-Json -InputObject $fixtures -Depth 4 | Set-Content -LiteralPath $fixtureFile -Encoding UTF8
  $record.fixtures = $fixtures
  $python = Join-Path $seedRuntime 'python\python.exe'
  $source = Join-Path $seedRuntime 'source'
  $env:PYTHONPATH = $source
  $env:PYTHONNOUSERSITE = '1'
  $env:PYTHONDONTWRITEBYTECODE = '1'
  if (!(Test-Path -LiteralPath $python) -or !(Test-Path -LiteralPath (Join-Path $source 'hermes_state.py'))) {
    throw 'The extracted vendor interpreter or SessionDB source is inaccessible under stock permissions.'
  }
  $record.seedInterpreter = 'Publisher MSIX tools/python-3.14.9%2B20261021-win32-x64/python.exe extracted to runner scratch'
  $seedFile = Join-Path $scratch 'seed.py'
  @'
import sys, json, site, time
site.addsitedir(sys.argv[2])
from hermes_state import SessionDB
with open(sys.argv[1], encoding="utf-8-sig") as source:
    fixtures = json.load(source)
with SessionDB() as db:
    for fixture in fixtures:
        db.create_session(fixture["id"], "cli")
        db.set_session_title(fixture["id"], fixture["title"])
        db.append_message(fixture["id"], "assistant", fixture["marker"])
        time.sleep(.2)
'@ | Set-Content -LiteralPath $seedFile -Encoding UTF8
  & $python $seedFile $fixtureFile (Join-Path $seedRuntime 'site-packages')
  if ($LASTEXITCODE -ne 0) { throw 'The extracted publisher interpreter could not seed the fixture.' }
  Remove-Item Env:PYTHONPATH
  $dbPath = Join-Path $homePath 'state.db'
  $safetyAudit = Join-Path $PSScriptRoot 'hermes-windows-saved-session-audit.mjs'
  $record.databaseBefore = & node $safetyAudit $dbPath $fixtureFile | ConvertFrom-Json
  if ($LASTEXITCODE -ne 0 -or $record.databaseBefore.sessions -ne 2 -or $record.databaseBefore.messages -ne 2 -or
      !$record.databaseBefore.controlMostRecent -or !$record.databaseBefore.fixtureRowsExact) {
    throw 'The saved-session fixtures did not pass the preflight audit.'
  }

  $stage = 'start registered Windows app with stock Shell'
  Start-Process -FilePath 'hermes://launch' -ErrorAction Stop
  $stage = 'wait for scratch Gateway and dismiss only the optional provider chooser'
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $blocker = '(?i)backend\s+(checking|connecting|failed|error|offline|stopped|disconnected)|CONN\s*ECTING|reconnecting|connecting to Hermes|setting up Hermes|failed to start'
  $interactiveGate = '(?i)agree to|accept terms|accept and|allow permissions|sign in to continue'
  $handle = [IntPtr]::Zero
  $chooseLater = "I'll choose a provider later"
  do {
    $app = @(Get-OwnedProcesses | ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
      Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1)
    if ($app.Count -eq 0) { Start-Sleep -Seconds 2; continue }
    $main = $app[0]
    $record.windowOwnerPid = $main.Id
    $handle = $main.MainWindowHandle
    $view = @(Get-WindowSnapshot $handle)
    $all = $view -join "`n"
    $logs = @(Get-DesktopLog $profileRoots)
    $record.logInSeededHome = @(Get-ChildItem -LiteralPath $homePath -Filter desktop.log -Recurse -File -ErrorAction SilentlyContinue).Count -gt 0
    $record.appLoggedBackendReady = @($logs | Where-Object { $_ -match '\[backend\] Hermes gateway is ready' }).Count -gt 0
    $probe = Get-BackendProbe $package.InstallLocation
    $record.ownedBackendHealthReady = @($probe.httpProbes | Where-Object { $_.hermesReady }).Count -gt 0
    $record.connecting = $all -match $blocker
    if ($record.logInSeededHome -and ($record.appLoggedBackendReady -or $record.ownedBackendHealthReady) -and
        !$record.connecting -and $all -notmatch $interactiveGate) {
      if (!(Save-OwnedWindow $handle 'setup-observation.png')) { Start-Sleep -Seconds 2; continue }
      $record.latestSetupPixels = Get-ScreenshotText 'setup-observation.png'
      if ($record.latestSetupPixels.setupVisible -and $record.latestSetupPixels.optionalDismissalTextVisible -and
          $chooseLater -notin $record.optionalDismissals) {
        $null = [HermesQAWnd]::SetForegroundWindow($handle)
        $element = Get-HitTestedControl $handle $chooseLater '^ControlType\.Button$' -OptionalProviderButton
        $action = $null
        $record.exactEnabledChooserHitTest = [bool]$element
        if ($element -and $element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$action)) {
          Copy-Item -LiteralPath (Join-Path $evidence 'setup-observation.png') -Destination (Join-Path $evidence 'provider-gate-before.png')
          $action.Invoke()
          $record.optionalDismissals += $chooseLater
          Start-Sleep -Seconds 1
          continue
        }
      } elseif (!$record.latestSetupPixels.setupVisible -and $record.latestSetupPixels.anyText) {
        $composer = Get-HitTestedControl $handle 'Message' '^ControlType\.(Edit|Document|Group|Custom)$'
        if (!$composer) { $composer = Get-HitTestedControl $handle 'New session' '^ControlType\.(Button|TabItem|Group)$' }
        if ($composer) {
          Copy-Item -LiteralPath (Join-Path $evidence 'setup-observation.png') -Destination (Join-Path $evidence 'ready-workspace.png')
          $record.workspaceReached = $true
          break
        }
      }
    }
    Start-Sleep -Seconds 2
  } while ($clock.Elapsed.TotalSeconds -lt 210)
  $record.workspaceWaitSeconds = [Math]::Round($clock.Elapsed.TotalSeconds, 1)
  if (!$record.workspaceReached) {
    $record.finalWindowCaptured = Save-OwnedWindow $handle 'workspace-unconfirmed.png'
    throw 'The owned signed window did not reach a hit-testable workspace against the seeded home.'
  }

  foreach ($index in @(0, 1)) {
    $item = $fixtures[$index]
    $other = $fixtures[1 - $index]
    $uri = 'hermes://open/' + $item.id
    $stage = 'warm stock Shell saved session ' + ($index + 1)
    $case = [ordered]@{ exactUri = $uri; delivered = $false; targetTranscriptVisible = $false; controlTranscriptVisible = $false }
    $record.cases += $case
    $pattern = '\[deeplink\] delivered open/' + [regex]::Escape($item.id) + '(?:\s|$)'
    $previous = @(Get-DesktopLog $profileRoots | Where-Object { $_ -match $pattern }).Count
    Start-Process -FilePath $uri -ErrorAction Stop
    $case.shellAccepted = $true
    $replay = [Diagnostics.Stopwatch]::StartNew()
    do {
      $logs = @(Get-DesktopLog $profileRoots)
      $deliveries = @($logs | Where-Object { $_ -match $pattern })
      $case.delivered = $deliveries.Count -gt $previous
      $main = Get-Process -Id $record.windowOwnerPid -ErrorAction SilentlyContinue
      if (!$main) { throw 'The warm launch lost its owned app process.' }
      $handle = $main.MainWindowHandle
      $view = @(Get-WindowSnapshot $handle)
      $case.targetTranscriptVisible = $item.marker -in $view
      $case.controlTranscriptVisible = $other.marker -in $view
      if ($case.delivered -and $case.targetTranscriptVisible -and !$case.controlTranscriptVisible -and
          ($view -join "`n") -notmatch $blocker) {
        $case.windowOwnerPid = $main.Id
        $case.screenshot = 'saved-session-' + ($index + 1) + '.png'
        if (Save-OwnedWindow $handle $case.screenshot) {
          $case.pixelCheck = Get-ScreenshotText $case.screenshot $item.marker $other.marker
          $case.windowCaptured = $case.pixelCheck.targetMarkerVisible -and !$case.pixelCheck.alternateMarkerVisible -and
            !$case.pixelCheck.setupVisible
          if ($case.windowCaptured) {
            $case.pixelSha256 = (Get-FileHash -LiteralPath (Join-Path $evidence $case.screenshot) -Algorithm SHA256).Hash.ToLowerInvariant()
            break
          }
        }
      }
      Start-Sleep -Seconds 2
    } while ($replay.Elapsed.TotalSeconds -lt 55)
    if (!$case.windowCaptured) {
      $case.boundaryCapture = Save-OwnedWindow $handle ('unconfirmed-' + ($index + 1) + '.png')
      throw 'The requested session transcript did not satisfy both renderer and visible native criteria.'
    }
  }
  if ($record.cases[0].pixelSha256 -eq $record.cases[1].pixelSha256) {
    throw 'Two different requested transcripts produced the same screenshot bytes.'
  }
  $stage = 'complete'
} catch {
  $record.error = $_.Exception.Message
  throw
} finally {
  $record.stage = $stage
  if ($homePath -and (Test-Path -LiteralPath (Join-Path $homePath 'state.db')) -and $safetyAudit) {
    try { $record.databaseAfter = & node $safetyAudit $dbPath $fixtureFile | ConvertFrom-Json } catch {}
  }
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
  if ($stage -eq 'complete' -and (!$record.databaseAfter -or $record.databaseAfter.sessions -ne 2 -or
      $record.databaseAfter.messages -ne 2 -or !$record.databaseAfter.fixtureRowsExact)) {
    throw 'The saved-session fixtures did not pass the final read-only audit.'
  }
}
