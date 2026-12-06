$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'hermes-windows-saved-session'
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



  $stage = 'extract signed fixture runtime to scratch'
  $seedRuntime = Join-Path $env:RUNNER_TEMP 'hseed'
  $extract = Join-Path $PSScriptRoot 'hermes-windows-saved-session-extract.py'
  $record.seedRuntimeExtraction = & python $extract $msix $seedRuntime | ConvertFrom-Json
  if ($LASTEXITCODE -ne 0 -or $record.seedRuntimeExtraction.files -lt 1000 -or
      $record.seedRuntimeExtraction.bytes -lt 100MB -or
      $record.seedRuntimeExtraction.pythonExecutableSha256 -notmatch '^[0-9a-f]{64}$' -or
      $record.seedRuntimeExtraction.sessionDbModuleSha256 -notmatch '^[0-9a-f]{64}$') {
    throw 'The signed ARM64 MSIX fixture components were not extracted.'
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
  $record.seedInterpreter = 'Windows ARM64 Python from the publisher MSIX, extracted unchanged to runner scratch'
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

  $stage = 'prepare the pinned SDK and local model'
  $sdkDigest = 'c4b42a53107d74add304fec505be636bb484366e991642ac07d44ca9ab196b32'
  $library = Join-Path $scratch 'library'
  New-Item -ItemType Directory $library | Out-Null
  $sdkArchive = Join-Path $library 'agent-deeplinks.tgz'
  Download-Official 'https://registry.npmjs.org/agent-deeplinks/-/agent-deeplinks-0.1.90.tgz' $sdkArchive 400000 30
  if ((Get-FileHash -LiteralPath $sdkArchive -Algorithm SHA256).Hash.ToLowerInvariant() -cne $sdkDigest) { throw 'SDK digest mismatch.' }
  & tar.exe -xzf $sdkArchive -C $library
  if ($LASTEXITCODE -ne 0) { throw 'SDK extraction failed.' }
  $record.library = @{version='0.1.90'; tarballSha256=$sdkDigest}
  $sdkEntry = Join-Path $library 'package/dist/index.js'
  $uriGenerator = @'
import { pathToFileURL } from 'node:url';
const { getAgentLink } = await import(pathToFileURL(process.argv[1]));
const id = process.argv[2];
const result = getAgentLink('hermes', 'desktop', {session: id});
if (result !== 'hermes://open/' + id) throw Error('SDK did not generate the exact fixture URI');
console.log(result);
'@

  $modelZip = Join-Path $scratch 'llama-cpu-arm64.zip'
  Download-Official 'https://github.com/ggml-org/llama.cpp/releases/download/b12800/llama-b12800-bin-win-cpu-arm64.zip' $modelZip 120000000 110
  if ((Get-FileHash -LiteralPath $modelZip -Algorithm SHA256).Hash.ToLowerInvariant() -cne 'abe7c0fd9a07cb8e5f10dfdef1e97e07bfe43e37e28747bdb2943bf737f49c8e') { throw 'llama.cpp digest mismatch.' }
  $modelDir = Join-Path $scratch 'llama'
  Expand-Archive -LiteralPath $modelZip -DestinationPath $modelDir
  $llama = Get-ChildItem -LiteralPath $modelDir -Recurse -Filter 'llama-server.exe' | Select-Object -First 1
  if (!$llama) { throw 'Published ZIP did not contain llama-server.exe.' }
  $modelWeights = Join-Path $scratch 'fixture.gguf'
  Download-Official 'https://huggingface.co/ggml-org/Qwen3.5-0.8B-GGUF/resolve/1c0b5292de5ccd62235595d1557c0d70d46c3d9d/Qwen3.5-0.8B-Q4_0.gguf' $modelWeights 563036064 180
  if ((Get-FileHash -LiteralPath $modelWeights -Algorithm SHA256).Hash.ToLowerInvariant() -cne '57d1997790d1744fba5b40a7317df71ea5e2acee28c47e78f0cce39c0703f8cf') { throw 'Fixture model digest mismatch.' }
  $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
  $listener.Start()
  $modelPort = $listener.LocalEndpoint.Port
  $listener.Stop()
  $modelContext = 65536
  $modelName = 'qwen3.5-0.8b-qa'
  $modelAddress = 'http://127.0.0.1:' + $modelPort
  $llamaArgs = @('--host','127.0.0.1','--port',"$modelPort",'--model',('"'+$modelWeights+'"'),'--alias',$modelName,'--ctx-size',"$modelContext",'--parallel','1','--threads','2','--n-gpu-layers','0','--no-warmup','--metrics')
  $llamaProcess = Start-Process -FilePath $llama.FullName -WorkingDirectory $llama.DirectoryName -ArgumentList $llamaArgs -PassThru -RedirectStandardOutput (Join-Path $scratch 'model-out.txt') -RedirectStandardError (Join-Path $scratch 'model-error.txt')
  $modelReady = $false
  $modelClock = [Diagnostics.Stopwatch]::StartNew()
  do {
    if ($llamaProcess.HasExited) { throw 'Official loopback model server exited before readiness.' }
    try {
      $mdl = Invoke-RestMethod "$modelAddress/v1/models" -TimeoutSec 2
      if ($modelName -in @($mdl.data.id)) { $modelReady=$true; break }
    } catch {}
    Start-Sleep -Seconds 2
  } while ($modelClock.Elapsed.TotalSeconds -lt 90)
  if (!$modelReady) { throw 'Local model metadata did not become ready.' }
  @(
    'model:', '  provider: custom', ('  default: '+$modelName), ('  base_url: '+$modelAddress+'/v1'),
    ('  context_length: '+$modelContext)
  ) | Set-Content -LiteralPath (Join-Path $homePath 'config.yaml') -Encoding ASCII
  $record.providerConfigured = $true
  $record.modelFixture = @{ provider='Local llama.cpp b12800'; model=$modelName; contextLength=$modelContext; listener='loopback only' }
  Add-Type -AssemblyName System.Windows.Forms

  $blocker = '(?i)backend\s+(checking|connecting|failed|error|offline|stopped|disconnected)|connecting to Hermes|setting up Hermes|failed to start'
  $interactiveGate = '(?i)agree to|accept terms|accept and|allow permissions|sign in to continue'
  $handle = [IntPtr]::Zero
  $chooseLater = "I'll choose a provider later"
  foreach ($index in @(0, 1)) {
    $item = $fixtures[$index]
    $other = $fixtures[1 - $index]
    $uri = & node --input-type=module -e $uriGenerator $sdkEntry $item.id
    if ($LASTEXITCODE -ne 0 -or $uri -cne ('hermes://open/' + $item.id)) { throw 'Unable to generate the SDK fixture URI.' }
    $phase = if ($index -eq 0) { 'cold' } else { 'warm' }
    $stage = $phase + ' stock Shell saved session'
    Write-Host $stage
    $before = @(Get-OwnedProcesses | Select-Object -ExpandProperty ProcessId)
    if ($phase -eq 'cold' -and $before.Count -ne 0) { throw 'A receiver existed before cold dispatch.' }
    if ($phase -eq 'warm' -and $record.windowOwnerPid -notin $before) { throw 'An owned window must be running before warm dispatch.' }
    $case = [ordered]@{ phase = $phase; exactUri = $uri; beforeDispatch = $before; delivered = $false; targetTranscriptVisible = $false }
    $record.cases += $case
    $pattern = '\[deeplink\] delivered open/' + [regex]::Escape($item.id) + '(?:\s|$)'
    $previous = @(Get-DesktopLog $profileRoots | Where-Object { $_ -match $pattern }).Count
    Start-Process -FilePath $uri -ErrorAction Stop
    $case.shellAccepted = $true
    $clock = [Diagnostics.Stopwatch]::StartNew()
    do {
      $process = @(Get-OwnedProcesses | ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
        Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1)
      if ($process.Count -eq 0) { Start-Sleep -Seconds 2; continue }
      $main = $process[0]
      $handle = $main.MainWindowHandle
      $view = @(Get-WindowSnapshot $handle)
      $all = $view -join [Environment]::NewLine
      if ($all -match $interactiveGate) { throw 'The stock app requested interactive account or permission setup.' }
      $tourButtonName = "Let's get to work"
      if ($all -match 'Hermes got a new look' -and $tourButtonName -notin $record.optionalDismissals) {
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
        $buttonType = [System.Windows.Automation.PropertyCondition]::new(
          [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
          [System.Windows.Automation.ControlType]::Button)
        $choices = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $buttonType)
        foreach ($choice in $choices) {
          $label = ([string]$choice.Current.Name -replace '[\u2018\u2019]', "'").Trim()
          if ($label -cne $tourButtonName -or $choice.Current.IsOffscreen -or !$choice.Current.IsEnabled) { continue }
          $invoke = $null
          if (!$choice.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) { continue }
          $null = Save-OwnedWindow $handle 'optional-tour.png'
          $invoke.Invoke()
          $record.optionalDismissals += $tourButtonName
          Write-Host 'Dismissed the stock optional design tour using its owned UI Automation button.'
          break
        }
        if ($tourButtonName -in $record.optionalDismissals) { Start-Sleep -Seconds 2; continue }
      }
      if ($chooseLater -notin $record.optionalDismissals -and $all -match "choose a provider later") {
        $null = [HermesQAWnd]::SetForegroundWindow($handle)
        $element = Get-HitTestedControl $handle $chooseLater '^ControlType\.Button$' -OptionalProviderButton
        $action = $null
        if ($element -and $element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$action)) {
          $action.Invoke()
          $record.optionalDismissals += $chooseLater
          Start-Sleep -Seconds 2
          continue
        }
      }
      $logs = @(Get-DesktopLog $profileRoots)
      $case.delivered = @($logs | Where-Object { $_ -match $pattern }).Count -gt $previous
      $case.targetTranscriptVisible = $item.marker -in $view
      $case.controlTranscriptVisible = $other.marker -in $view
      $record.logInSeededHome = @(Get-ChildItem -LiteralPath $homePath -Filter desktop.log -Recurse -File -ErrorAction SilentlyContinue).Count -gt 0
      $record.appLoggedBackendReady = @($logs | Where-Object { $_ -match '\[backend\] Hermes gateway is ready' }).Count -gt 0
      if ($case.delivered -and $case.targetTranscriptVisible -and !$case.controlTranscriptVisible -and $record.logInSeededHome -and
          $all -notmatch $blocker -and $all -notmatch 'Resume failed|invalid_params|couldn.t finish the reply') {
        $composer = Get-HitTestedControl $handle 'Message' '^ControlType\.(Edit|Document|Group|Custom)$'
        if ($composer) {
          $value = $null
          $case.composerHitTested = $true
          $case.hasEmptyAccessibleValue = $null
          if ($composer.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
            $case.hasEmptyAccessibleValue = !$value.Current.Value -and !$value.Current.IsReadOnly
            if (!$case.hasEmptyAccessibleValue) { throw 'The composer has a draft or is read only.' }
          }
          $case.windowOwnerPid = $main.Id
          if ($phase -eq 'warm' -and $main.Id -ne $record.windowOwnerPid) { throw 'Warm launch did not reuse its owned process.' }
          $record.windowOwnerPid = $main.Id
          $case.screenshot = $phase + '.png'
          if (Save-OwnedWindow $handle $case.screenshot) {
            $case.pixelSha256 = (Get-FileHash -LiteralPath (Join-Path $evidence $case.screenshot) -Algorithm SHA256).Hash.ToLowerInvariant()
            $case.windowCaptured = $true
            break
          }
        }
      }
      Start-Sleep -Seconds 2
    } while ($clock.Elapsed.TotalSeconds -lt 250)
    if (!$case.windowCaptured) {
      $case.lastWindow = $view | Select-Object -First 120
      $case.boundaryCapture = Save-OwnedWindow $handle ($phase + '-unconfirmed.png')
      throw 'The exact saved transcript and hit-testable composer were not both visible.'
    }
  }
  if ($record.cases[0].pixelSha256 -eq $record.cases[1].pixelSha256) { throw 'Two sessions produced the same screenshot bytes.' }
  $metrics = (Invoke-WebRequest "$modelAddress/metrics" -UseBasicParsing -TimeoutSec 5).Content
  $lines = @($metrics -split [char]10 | Where-Object { $_ -match '^llamacpp:(prompt_tokens_total|tokens_predicted_total)\s' })
  if ($lines.Count -ne 2 -or @($lines | Where-Object { [double](($_ -split '\s+')[-1]) -ne 0 }).Count -ne 0) {
    throw 'The local model did not report zero inbound and generated tokens.'
  }
  $record.modelMetrics = $lines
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
  if ($llamaProcess -and !$llamaProcess.HasExited) { Stop-Process -Id $llamaProcess.Id -Force -ErrorAction SilentlyContinue }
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
