$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -cne 'Arm64') {
  throw 'Expected a disposable hosted Windows ARM64 runner.'
}
$scratch = Join-Path $env:RUNNER_TEMP 'opencode-245-arm64-qa'
$install = Join-Path $scratch 'app'
$evidenceDir = Join-Path $scratch 'evidence'
$installer = Join-Path $scratch 'OpenCode-2.4.5-arm64.exe'
$project = Join-Path $scratch 'QA + & café'
$prompt = "OpenCode Windows ARM64 draft + & café %2F`nSecond line stays unsent."
$stockLocal = $env:LOCALAPPDATA
$stockProfile = $env:USERPROFILE
New-Item -ItemType Directory -Path $scratch, $evidenceDir, $project | Out-Null
$record = [ordered]@{ os = [System.Environment]::OSVersion.VersionString; expectedVersion = '2.4.5'; architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString(); installerSignature = $null; exactDispatch = $false;  signedIn = $false; sent = $false; launches = @() }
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

function Find-Composer([string]$Expected) {
  [array]$roots = @(Get-OwnedProcesses | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
  foreach ($process in $roots) {
    try {
      $window = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
      $edit = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
      $items = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $edit)
      foreach ($item in $items) {
        $bounds = $item.Current.BoundingRectangle
        if ($item.Current.Name -cne 'Prompt' -or $item.Current.IsOffscreen -or !$item.Current.IsEnabled -or $item.Current.IsPassword -or $bounds.Width -le 0 -or $bounds.Height -le 0) { continue }
        $value = $null
        $candidates = @()
        if ($item.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
          if ($value.Current.IsReadOnly) { continue }
          $candidates += @{ pattern = 'ValuePattern'; raw = [string]$value.Current.Value; value = ([string]$value.Current.Value).Replace("`r`n", "`n") }
        }
        if (!$candidates.Count -or $candidates[0].value -cne $Expected) {
          $text = $null
          if ($item.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$text)) {
            $raw = $text.DocumentRange.GetText(-1)
            $candidates += @{ pattern = 'TextPattern'; raw = $raw; value = $raw.Replace("`r`n", "`n").TrimEnd([char[]]"`n") }
          }
        }
        $match = $candidates | Where-Object value -CEQ $Expected | Select-Object -First 1
        if ($match) {
          return @{ pid = $process.Id; hwnd = $process.MainWindowHandle.ToInt64(); title = $process.MainWindowTitle;
            control = $item.Current.Name; exactValue = $match.value; observedValue = $match.raw; pattern = $match.pattern }
        }
      }
    } catch {
      $script:lastUIAError = $_.Exception.GetType().FullName
    }
  }
}

function Read-ProjectWindow {
  foreach ($process in @(Get-OwnedProcesses | Where-Object MainWindowHandle -ne 0)) {
    try {
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
      $controls = @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { !$_.Current.IsOffscreen })
      $labels = @($controls | ForEach-Object { $_.Current.Name } | Where-Object { $_ } | Select-Object -Unique -First 150)
      return @{ pid = $process.Id; hwnd = $process.MainWindowHandle.ToInt64(); labels = $labels; controls = $controls }
    } catch { $script:lastUIAError = $_.Exception.GetType().FullName }
  }
}

function Wait-ForView([scriptblock]$accept, [int]$seconds) {
  $deadline = (Get-Date).AddSeconds($seconds)
  do {
    $window = Read-ProjectWindow
    if ($window) {
      $record.lastWindow = @{ pid = $window.pid; hwnd = $window.hwnd; labels = $window.labels }
      if (& $accept $window) { return $window }
    }
    Start-Sleep -Milliseconds 600
  } while ((Get-Date) -lt $deadline)
}

function Test-FixturePath($window) {
  $text = ($window.labels -join ' ').Replace('/', '\')
  return $text.Contains($project, [StringComparison]::OrdinalIgnoreCase)
}

function Test-Review($window) {
  $text = ($window.labels -join "`n").Replace("`r`n", "`n")
  return $text.Contains('A link asked OpenCode to open this folder') -and (Test-FixturePath $window) -and
    $text.Contains($prompt, [StringComparison]::Ordinal) -and
    $window.labels -ccontains 'Open project' -and $window.labels -ccontains 'Cancel'
}

function Invoke-ReviewButton($window, [string]$caption) {
  if (!(Test-Review $window)) { throw 'The exact fixture review is no longer visible.' }
  $owned = Get-OwnedProcesses | Where-Object { $_.Id -eq $window.pid -and $_.MainWindowHandle.ToInt64() -eq $window.hwnd }
  if (!$owned) { throw 'The fixture review window is no longer app-owned.' }
  $buttons = @($window.controls | Where-Object {
    $_.Current.Name -ceq $caption -and $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and
      $_.Current.IsEnabled -and !$_.Current.IsOffscreen
  })
  if ($buttons.Count -ne 1) { throw "Expected one exact owned $caption button." }
  $invoke = $null
  if (!$buttons[0].TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
    throw "The owned $caption control has no InvokePattern."
  }
  $invoke.Invoke()
}

function Save-OwnedWindow($window, [string]$filename) {
  $process = Get-OwnedProcesses | Where-Object { $_.Id -eq $window.pid -and $_.MainWindowHandle.ToInt64() -eq $window.hwnd } |
      Select-Object -First 1
  if (!$process) { return }
  try {
    $rectangle = [WindowsBounds+RECT]::new()
    if (![WindowsBounds]::GetWindowRect($process.MainWindowHandle, [ref]$rectangle)) { return }
    $width = $rectangle.Right - $rectangle.Left
    $height = $rectangle.Bottom - $rectangle.Top
    if ($width -lt 100 -or $height -lt 100 -or $width -gt 3840 -or $height -gt 2160) { return }
    $bitmap = [System.Drawing.Bitmap]::new($width, $height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
      if ([WindowsBounds]::GetForegroundWindow() -eq $process.MainWindowHandle) {
        $graphics.CopyFromScreen($rectangle.Left, $rectangle.Top, 0, 0, $bitmap.Size)
      } else {
        $dc = $graphics.GetHdc()
        try { if (![WindowsBounds]::PrintWindow($process.MainWindowHandle, $dc, 2)) { return } }
        finally { $graphics.ReleaseHdc($dc) }
      }
      $path = Join-Path $evidenceDir $filename
      $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
      return @{ file = $filename; sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash.ToLowerInvariant() }
    } finally {
      $graphics.Dispose()
      $bitmap.Dispose()
    }
  } catch {
    Write-Host "Window capture unavailable: $($_.Exception.GetType().Name)"
  }
}

try {
  $url = 'https://github.com/anomalyco/opencode/releases/download/v2.4.5/opencode-desktop-win-arm64.exe'
  $expectedHash = '7011ef56088ac929aca58ee196b46a6e392290845577a19d09a9a8ebfdf085ea'
  & curl.exe --fail --location --connect-timeout 20 --max-time 180 --output $installer $url
  if ($LASTEXITCODE -ne 0) { throw 'Official Windows installer download failed.' }
  $record.installerBytes = (Get-Item -LiteralPath $installer).Length
  $actualHash = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($record.installerBytes -ne 263776760 -or $actualHash -cne $expectedHash) { throw 'The download did not match the immutable publisher release asset.' }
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
    Where-Object { $_.VersionInfo.ProductVersion -match '^2\.4\.5(\D|$)' } | Select-Object -First 1
  if (!$binary) { throw 'Could not locate the installed 2.4.5 OpenCode executable.' }
  $record.appVersion = $binary.VersionInfo.ProductVersion
  $installedSignature = Get-AuthenticodeSignature -FilePath $binary.FullName
  $record.installedExeSignature = $installedSignature.Status.ToString()
  $record.installedExePublisher = $installedSignature.SignerCertificate.Subject
  if ($record.installedExeSignature -ne 'Valid' -or $record.installedExePublisher -notmatch 'Anomaly Innovations') { throw 'The installed OpenCode executable signature was not valid.' }
  $pe = [System.IO.BinaryReader]::new([System.IO.File]::OpenRead($binary.FullName))
  try {
    $pe.BaseStream.Position = 0x3C
    $offset = $pe.ReadUInt32()
    $pe.BaseStream.Position = $offset
    if ($pe.ReadUInt32() -ne 0x00004550) { throw 'Invalid installed PE signature.' }
    $record.installedMachineId = '0x{0:X4}' -f $pe.ReadUInt16()
    if ($record.installedMachineId -cne '0xAA64') { throw 'The installed program is not native ARM64.' }
  } finally { $pe.Dispose() }
  Write-Host "Installed $($binary.Name) version $($record.appVersion) ($($record.installedMachineId))."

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
  $emptyTemplates = Join-Path $scratch 'empty-git-templates'
  New-Item -ItemType Directory $emptyTemplates | Out-Null
  & git -c "init.templateDir=$emptyTemplates" init -q $project
  if ($LASTEXITCODE -ne 0) { throw 'Scratch Git initialization failed.' }
  & git -C $project -c user.name=Fixture -c user.email=fixture@example.invalid commit --allow-empty -qm 'Scratch OpenCode project'
  if ($LASTEXITCODE -ne 0) { throw 'Scratch Git commit failed.' }
  $env:OPENCODE_QA_PROJECT = $project
  $env:OPENCODE_QA_PROMPT = $prompt
  $nodeCode = "import {pathToFileURL} from 'node:url'; const {getAgentLink}=await import(pathToFileURL(process.env.OPENCODE_QA_SDK_ENTRY)); const directory=process.env.OPENCODE_QA_PROJECT; const prompt=process.env.OPENCODE_QA_PROMPT; const link=getAgentLink('opencode','desktop',{directory,prompt}); if (link!=='opencode://new-session?prompt='+encodeURIComponent(prompt)+'&directory='+encodeURIComponent(directory)) process.exit(1); console.log(link);"
  $link = (& node --input-type=module -e $nodeCode).Trim()
  if ($LASTEXITCODE -ne 0 -or !$link.StartsWith('opencode://new-session?')) { throw 'The release helper did not emit the exact project and draft URI.' }
  $record.initialGitHead = (& git -C $project rev-parse HEAD).Trim()
  $record.initialWorkingTreeEntries = @(Get-ChildItem -Force -LiteralPath $project | Select-Object -ExpandProperty Name)
  if (($record.initialWorkingTreeEntries -join ',') -cne '.git') { throw 'The fixture must contain only a plain Git repository.' }
  $record.libraryVersion = '0.1.96'
  $record.registryTarballSha256 = '95cad6d85cbb1e8918d15e02d11199a3b8b983ad8ae7fd8e6367555148bb8e5e'
  $record.libraryURI = $link
  $record.project = $project
  $record.prompt = $prompt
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
  [DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();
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
  foreach ($phase in @('cold Cancel', 'warm Open project')) {
    $record.phase = $phase
    Write-Host $phase
    $shellOptions = [System.Diagnostics.ProcessStartInfo]::new($link)
    $shellOptions.UseShellExecute = $true
    $shellOptions.WorkingDirectory = $scratch
    $shellProcess = [System.Diagnostics.Process]::Start($shellOptions)
    $case = [ordered]@{ phase = $phase; shellPid = if ($shellProcess) { $shellProcess.Id } else { $null } }
    $record.launches += $case
    if ($phase -eq 'cold Cancel') {
      $deadline = (Get-Date).AddSeconds(18)
      do {
        $match = Get-CimInstance Win32_Process -Filter "Name = '$($binary.Name)'" | Where-Object {
          $_.ExecutablePath -eq $binary.FullName -and $_.CommandLine -and
            ($_.CommandLine.Contains('"' + $link + '"', [StringComparison]::Ordinal) -or
            $_.CommandLine.Contains('"' + $normalizedLink + '"', [StringComparison]::Ordinal))
        } | Select-Object -First 1
        if (!$match) { Start-Sleep -Milliseconds 375 }
      } while (!$match -and (Get-Date) -lt $deadline)
      if (!$match) { throw 'No exact cold draft URL reached the stock registered executable.' }
      $case.dispatch = $match | Select-Object ProcessId, CommandLine, ExecutablePath
    }
    $review = Wait-ForView { param($window) Test-Review $window } 50
    if (!$review) {
      if ($record.lastWindow) { $case.checkpoint = Save-OwnedWindow $record.lastWindow 'unmatched-review.png' }
      throw 'The exact local folder review did not appear.'
    }
    if ($phase -eq 'cold Cancel') {
      if ($case.dispatch.ProcessId -ne $review.pid) { throw 'The cold receiver did not own the review.' }
      $record.primaryPid = $review.pid
      $record.primaryHwnd = $review.hwnd
      $case.reviewImage = Save-OwnedWindow $review 'cold-cancel-review.png'
    } else {
      if ($record.primaryPid -ne $review.pid -or $record.primaryHwnd -ne $review.hwnd) { throw 'The warm review was not in the same stock app window.' }
      $case.reviewImage = Save-OwnedWindow $review 'warm-approval-review.png'
    }
    $case.review = @{ pid = $review.pid; hwnd = $review.hwnd; labels = $review.labels }
    $case.cancelFocused = @($review.controls | Where-Object {
      $_.Current.Name -ceq 'Cancel' -and $_.Current.HasKeyboardFocus
    }).Count -eq 1
    $case.choice = if ($phase -eq 'cold Cancel') { 'Cancel' } else { 'Open project' }
    $expectedComposer = if ($phase -eq 'cold Cancel') { '' } else { $prompt }
    Invoke-ReviewButton $review $case.choice
    $destination = Wait-ForView {
      param($window)
      $composer = Find-Composer $expectedComposer
      if (!$composer -or $composer.pid -ne $window.pid) { return $false }
      $text = $window.labels -join ' '
      if ($text.Contains('A link asked OpenCode to open this folder')) { return $false }
      if ($phase -eq 'cold Cancel') { return $text.Contains('Default Project') -and !(Test-FixturePath $window) }
      return Test-FixturePath $window
    } 35
    if (!$destination) {
      if ($record.lastWindow) { $case.checkpoint = Save-OwnedWindow $record.lastWindow 'unmatched-destination.png' }
      throw "The exact expected composer did not appear after $($case.choice)."
    }
    if ($destination.pid -ne $review.pid -or $destination.hwnd -ne $review.hwnd) { throw 'The review result belongs to another app window.' }
    $case.destination = @{ pid = $destination.pid; hwnd = $destination.hwnd; labels = $destination.labels }
    $case.composer = Find-Composer $expectedComposer
    $filename = if ($phase -eq 'cold Cancel') { 'cold-cancelled.png' } else { 'warm-approved.png' }
    $case.destinationImage = Save-OwnedWindow $destination $filename
    if (!$case.reviewImage -or !$case.destinationImage) { throw 'An owned native screen capture was missing.' }
  }
  $record.finalGitHead = (& git -C $project rev-parse HEAD).Trim()
  $record.finalWorkingTreeEntries = @(Get-ChildItem -Force -LiteralPath $project | Select-Object -ExpandProperty Name)
  $record.finalGitStatus = @(& git -C $project status --short)
  if ($record.finalGitHead -ne $record.initialGitHead -or ($record.finalWorkingTreeEntries -join ',') -cne '.git' -or
      $record.finalGitStatus.Count) { throw 'The scratch Git project changed.' }
  $record.exactDispatch = $true
  $record.result = 'verified-draft-review-cancel-and-approval'

} catch {
  $record.error = $_.Exception.Message
  throw
} finally {
  $record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $evidenceDir 'native-evidence.json') -Encoding utf8
  Stop-OwnedProcesses
}
