$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'opencode-cold-renderer-qa'
$install = Join-Path $scratch 'app'
$evidenceDir = Join-Path $scratch 'evidence'
$installer = Join-Path $scratch 'OpenCode-2.4.2-arm64.exe'
$project = Join-Path $scratch 'Project + & café'
$stockLocal = $env:LOCALAPPDATA
$stockProfile = $env:USERPROFILE
New-Item -ItemType Directory -Path $scratch, $evidenceDir, $project | Out-Null
$probe = 'OpenCode 2.4.2 Windows ARM64 cold QA + & café ☃ literal %2F'
$record = [ordered]@{ os = [System.Environment]::OSVersion.VersionString; architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString(); expectedVersion = '2.4.2'; installerSignature = $null; exactDispatch = $false; exactVisibleDraft = $false; signedIn = $false; sent = $false; launches = @() }
$binary = $null

function Get-OwnedProcesses {
  if ($binary) {
    Get-Process -Name $binary.BaseName -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $binary.FullName }
  }
}

function Stop-OwnedProcesses {
  Get-OwnedProcesses | Stop-Process -Force -ErrorAction SilentlyContinue
  $ownedRoot = $scratch + [IO.Path]::DirectorySeparatorChar
  Get-Process -Name 'opencode-cli' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($ownedRoot, [StringComparison]::OrdinalIgnoreCase) } |
    Stop-Process -Force -ErrorAction SilentlyContinue
}

function Get-RegistryCommand {
  $key = 'Registry::HKEY_CLASSES_ROOT\opencode\shell\open\command'
  if (Test-Path -LiteralPath $key) { (Get-Item -LiteralPath $key).GetValue('') }
}

function Find-ExactDraft([string]$marker) {
  [array]$roots = @(Get-OwnedProcesses | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
  foreach ($process in $roots) {
    try {
      $window = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
      $edit = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
      $items = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $edit)
      foreach ($item in $items) {
        $bounds = $item.Current.BoundingRectangle
        if ($item.Current.IsOffscreen -or !$item.Current.IsEnabled -or $item.Current.IsPassword -or $bounds.Width -le 0 -or $bounds.Height -le 0) { continue }
        $match = @{ phase = $script:currentPhase; pid = $process.Id; window = $process.MainWindowTitle; control = $item.Current.Name; exactValue = $true; bounds = @{ x = $bounds.X; y = $bounds.Y; width = $bounds.Width; height = $bounds.Height } }
        $value = $null
        if ($item.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
          if (!$value.Current.IsReadOnly -and $value.Current.Value -ceq $marker) {
            return $match
          }
        } else {
          $text = $null
          if ($item.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$text) -and $text.DocumentRange.GetText(-1).TrimEnd([char[]]"`r`n") -ceq $marker) {
            return $match
          }
        }
      }
    } catch {
      $script:lastUIAError = $_.Exception.GetType().FullName
    }
  }
}

function Save-OwnedWindow([int]$draftPid, [uint32]$flags) {
  $capture = [ordered]@{ method = 'PrintWindow'; flags = $flags; eligibleWindow = $false; callSucceeded = $false }
  try {
    $process = Get-OwnedProcesses | Where-Object { $_.Id -eq $draftPid -and $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1
    if (!$process) { return $capture }
    $window = $process.MainWindowHandle
    [uint32]$ownerPid = 0
    if (![WindowsBounds]::GetWindowThreadProcessId($window, [ref]$ownerPid) -or $ownerPid -ne $draftPid) { return $capture }
    $capture.eligibleWindow = $true
    $capture.ownerPid = $ownerPid
    $rectangle = [WindowsBounds+RECT]::new()
    if (![WindowsBounds]::GetWindowRect($window, [ref]$rectangle)) { return $capture }
    $width = $rectangle.Right - $rectangle.Left
    $height = $rectangle.Bottom - $rectangle.Top
    $capture.windowRect = @{ x = $rectangle.Left; y = $rectangle.Top; width = $width; height = $height }
    if ($width -lt 100 -or $height -lt 100 -or $width -gt 3840 -or $height -gt 2160) { return $capture }
    $bitmap = [System.Drawing.Bitmap]::new($width, $height, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
      $sentinel = [System.Drawing.Color]::FromArgb(234, 18, 219)
      $graphics.Clear($sentinel)
      $deviceContext = $graphics.GetHdc()
      try {
        $capture.callSucceeded = [WindowsBounds]::PrintWindow($window, $deviceContext, $flags)
      } finally {
        $graphics.ReleaseHdc($deviceContext)
      }
      $colors = [System.Collections.Generic.HashSet[int]]::new()
      $unpainted = 0
      $step = [Math]::Max(4, [int]([Math]::Min($width, $height) / 45))
      for ($y = 0; $y -lt $height; $y += $step) {
        for ($x = 0; $x -lt $width; $x += $step) {
          $argb = $bitmap.GetPixel($x, $y).ToArgb()
          if ($argb -eq $sentinel.ToArgb()) { $unpainted++ }
          [void]$colors.Add($argb)
        }
      }
      $capture.sampledDistinctColors = $colors.Count
      $capture.sampledUnpainted = $unpainted
      $capture.file = "cold-shell-owned-printwindow-$flags.png"
      $path = Join-Path $evidenceDir $capture.file
      $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
      $capture.sha256 = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()
    } finally {
      $graphics.Dispose()
      $bitmap.Dispose()
    }
  } catch {
    $capture.error = $_.Exception.Message
  }
  return $capture
}

try {
  if ($record.architecture -cne 'Arm64') { throw 'This check requires a native Windows ARM64 runner.' }
  $url = 'https://github.com/anomalyco/opencode/releases/download/v2.4.2/opencode-desktop-win-arm64.exe'
  $expectedHash = 'b335bbcc374cb902ea0689721329182c7b2c2879f2239d8b116a142a332556cd'
  & curl.exe --fail --location --connect-timeout 20 --max-time 180 --output $installer $url
  if ($LASTEXITCODE -ne 0) { throw 'Official Windows installer download failed.' }
  $record.installerBytes = (Get-Item -LiteralPath $installer).Length
  $actualHash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($record.installerBytes -ne 262276208 -or $actualHash -cne $expectedHash) { throw 'The download did not match the immutable publisher release asset.' }
  $record.installerUrl = $url
  $record.installerSha256 = $actualHash
  $signature = Get-AuthenticodeSignature -FilePath $installer
  $record.installerSignature = $signature.Status.ToString()
  $record.publisher = $signature.SignerCertificate.Subject
  if ($signature.Status -ne 'Valid' -or $record.publisher -notmatch 'Anomaly Innovations') { throw "Unexpected Authenticode signature: $($record.installerSignature), $($record.publisher)" }
  Write-Host 'Official installer length, SHA-256, and Anomaly Authenticode signature verified.'
  $setup = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$install") -PassThru
  if (!$setup.WaitForExit(150000) -or $setup.ExitCode -ne 0) { throw 'The stock installer did not finish successfully.' }
  $candidateRoots = @($install, (Join-Path $stockLocal 'Programs\ai.opencode.desktop'), (Join-Path $stockLocal 'Programs\OpenCode'), (Join-Path $env:ProgramFiles 'OpenCode'))
  $binary = $candidateRoots | ForEach-Object { Get-ChildItem -LiteralPath $_ -Filter 'OpenCode.exe' -File -ErrorAction SilentlyContinue } |
    Where-Object { $_.VersionInfo.ProductVersion -match '^2\.4\.2(\D|$)' } | Select-Object -First 1
  if (!$binary) { throw 'Could not locate the installed 2.4.2 OpenCode executable.' }
  $record.appVersion = $binary.VersionInfo.ProductVersion
  $installedSignature = Get-AuthenticodeSignature -FilePath $binary.FullName
  $record.installedExeSignature = $installedSignature.Status.ToString()
  $record.installedExePublisher = $installedSignature.SignerCertificate.Subject
  if ($record.installedExeSignature -ne 'Valid' -or $record.installedExePublisher -notmatch 'Anomaly Innovations') { throw 'The installed OpenCode executable signature was not valid.' }
  $installedFile = [IO.File]::OpenRead($binary.FullName)
  $peReader = [IO.BinaryReader]::new($installedFile)
  try {
    $installedFile.Position = 0x3c
    $headerOffset = $peReader.ReadInt32()
    $installedFile.Position = $headerOffset
    if ($peReader.ReadUInt32() -ne 0x00004550) { throw 'The signed executable did not contain a PE header.' }
    $record.installedMachineId = ('0x{0:X4}' -f $peReader.ReadUInt16())
    if ($record.installedMachineId -cne '0xAA64') { throw 'The installed executable did not target native ARM64.' }
  } finally {
    $peReader.Dispose()
  }
  Write-Host "Installed $($binary.Name) version $($record.appVersion)."

  $record.registrationAfterInstall = Get-RegistryCommand
  $record.windowsProfilePreserved = $env:USERPROFILE -eq $stockProfile
  Remove-Item Env:OPENCODE_SERVER_PASSWORD, Env:ANTHROPIC_API_KEY, Env:OPENAI_API_KEY, Env:OPENCODE_API_KEY, Env:GITHUB_TOKEN, Env:GH_TOKEN -ErrorAction SilentlyContinue
  $env:OPENCODE_DISABLE_AUTOUPDATE = '1'
  $env:OPENCODE_DISABLE_MODELS_FETCH = '1'
  $env:OPENCODE_DISABLE_FREE_MODELS = '1'
  $env:OPENCODE_DISABLE_DEFAULT_PLUGINS = '1'
  $env:ELECTRON_ENABLE_LOGGING = '1'
  $env:ELECTRON_LOG_FILE = Join-Path $evidenceDir 'electron.log'
  $env:GIT_CONFIG_NOSYSTEM = '1'
  $env:GIT_CONFIG_GLOBAL = 'NUL'
  & git init -q $project
  if ($LASTEXITCODE -ne 0) { throw 'Scratch Git initialization failed.' }
  & git -C $project -c user.name=Fixture -c user.email=fixture@example.invalid commit --allow-empty -qm 'Scratch OpenCode project'
  if ($LASTEXITCODE -ne 0) { throw 'Scratch Git commit failed.' }
  $nodeCode = "import {pathToFileURL} from 'node:url'; const {getAgentLink}=await import(pathToFileURL(process.env.OPENCODE_QA_SDK_ENTRY)); const [directory,prompt]=process.argv.slice(1); const link=getAgentLink('opencode','desktop',{directory,prompt}); if (!link || new URL(link).searchParams.get('prompt')!==prompt || new URL(link).searchParams.get('directory')!==directory) process.exit(1); console.log(link);"
  $link = (& node --input-type=module -e $nodeCode $project $probe).Trim()
  if ($LASTEXITCODE -ne 0 -or !$link.StartsWith('opencode://new-session?')) { throw 'The release helper did not emit the expected Windows native URI.' }
  $record.libraryVersion = '0.1.75'
  $record.registryTarballSha256 = 'da31b582f27813b06d551d8a9346653cd8b843318e2d5f50d60ef4e337fe9ed4'
  $record.libraryURI = $link
  $record.project = $project
  $normalizedLink = $link.Replace('opencode://new-session?', 'opencode://new-session/?')

  try {
    Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
    $uiaReady = $true
  } catch {
    $record.uiaAssemblyError = $_.Exception.Message
    $uiaReady = $false
  }
  Add-Type -AssemblyName System.Drawing.Common
  Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
public static class WindowsBounds {
  public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(System.IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool PrintWindow(System.IntPtr h, System.IntPtr dc, uint flags);
}
'@
  if (!$record.registrationAfterInstall) {
    $env:OPENCODE_DESKTOP_TEST_ROOT = Join-Path $scratch 'profile-registration'
    $registration = Start-Process -FilePath $binary.FullName -WorkingDirectory $binary.DirectoryName -PassThru
    $record.registrationProcessId = $registration.Id
    for ($attempt = 0; $attempt -lt 25 -and !(Get-RegistryCommand); $attempt++) { Start-Sleep -Milliseconds 450 }
  }
  $handler = Get-RegistryCommand
  $record.effectiveRegistryCommand = $handler
  if (!$handler -or !$handler.Contains('%1') -or $handler.IndexOf($binary.FullName, [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw 'The stock association did not point to the signed installed executable.' }
  Stop-OwnedProcesses
  for ($attempt = 0; $attempt -lt 12 -and (Get-OwnedProcesses); $attempt++) { Start-Sleep -Milliseconds 250 }
  $record.processesBeforeCold = @(Get-OwnedProcesses | Select-Object -ExpandProperty Id)
  if ($record.processesBeforeCold.Count) { throw 'The installed app was still running before the cold link.' }
  $env:OPENCODE_DESKTOP_TEST_ROOT = Join-Path $scratch 'profile-cold'
  $desktopState = Join-Path $env:OPENCODE_DESKTOP_TEST_ROOT 'desktop'
  $logsPath = Join-Path $desktopState 'logs'
  if (Test-Path -LiteralPath $env:OPENCODE_DESKTOP_TEST_ROOT) { throw 'The cold profile already existed.' }
  $record.freshColdProfile = $true
  $script:currentPhase = 'cold stock Shell'
  $shellOptions = [Diagnostics.ProcessStartInfo]::new($link)
  $shellOptions.UseShellExecute = $true
  $shellOptions.WorkingDirectory = $scratch
  $shellProcess = [Diagnostics.Process]::Start($shellOptions)
  if ($shellProcess) { $record.shellPid = $shellProcess.Id }
  for ($attempt = 0; $attempt -lt 95 -and !$record.exactVisibleDraft; $attempt++) {
    if (!$record.exactDispatch) {
      $match = Get-CimInstance Win32_Process -Filter "Name = '$($binary.Name)'" | Where-Object {
        $_.ExecutablePath -ieq $binary.FullName -and $_.CommandLine -and ($_.CommandLine.Contains('"' + $link + '"', [StringComparison]::Ordinal) -or $_.CommandLine.Contains('"' + $normalizedLink + '"', [StringComparison]::Ordinal))
      } | Select-Object -First 1
      if ($match) { $record.dispatch = $match | Select-Object ProcessId, CommandLine, ExecutablePath; $record.exactDispatch = $true }
    }
    if ($uiaReady -and ($visible = Find-ExactDraft $probe)) {
      $record.visibleDraft = $visible
      $record.exactVisibleDraft = $true
    } else { Start-Sleep -Milliseconds 750 }
  }
  if ($record.exactVisibleDraft) {
    Start-Sleep -Milliseconds 400
    $record.ownedWindowCaptures = @((Save-OwnedWindow $record.visibleDraft.pid 2), (Save-OwnedWindow $record.visibleDraft.pid 0))
    $record.exactDraftAfterCapture = [bool](Find-ExactDraft $probe)
  }
  $record.nativeWindows = @(Get-OwnedProcesses | Where-Object MainWindowHandle -ne 0 | Select-Object Id, MainWindowTitle)
  if (!$record.exactDispatch) { throw 'No exact encoded query reached the stock installed OpenCode process.' }
  if ($shellProcess -and $shellProcess.HasExited) { $record.shellExitCode = $shellProcess.ExitCode }
  if ($script:lastUIAError) { $record.uiaError = $script:lastUIAError }
  if (Test-Path -LiteralPath $logsPath) {
    $record.routeSignals = @(Get-ChildItem -LiteralPath $logsPath -Recurse -File -Filter 'main.log' | ForEach-Object {
      @(Get-Content -LiteralPath $_.FullName -Tail 220 | Where-Object { $_ -notmatch 'authorization|bearer|token[=:]|secret[=:]|password[=:]|credential[=:]|api.?key[=:]' }) | Add-Content -LiteralPath (Join-Path $evidenceDir 'cold-main.log') -Encoding utf8
      Select-String -LiteralPath $_.FullName -Pattern 'deep link received|layers ready|background service ready|first launch onboarding' | ForEach-Object Line
    })
  }
  if (!$record.exactVisibleDraft) { throw 'No visible editable composer matched the exact requested draft.' }
} catch {
  $record.error = $_.Exception.Message
  throw
} finally {
  $record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $evidenceDir 'native-evidence.json') -Encoding utf8
  Stop-OwnedProcesses
}
