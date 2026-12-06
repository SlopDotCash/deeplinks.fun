$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -cne 'Arm64') {
  throw 'Expected a disposable hosted Windows arm64 runner.'
}
$scratch = Join-Path $env:RUNNER_TEMP 'opencode-245-session-qa'
$install = Join-Path $scratch 'app'
$evidenceDir = Join-Path $scratch 'evidence'
$installer = Join-Path $scratch 'OpenCode-2.4.5-arm64.exe'
$project = Join-Path $scratch 'Saved Session Fixture'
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

function Find-BlankComposer {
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
        if ($item.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
          if (!$value.Current.IsReadOnly -and $value.Current.Value -ceq '') {
            return @{ pid = $process.Id; hwnd = $process.MainWindowHandle.ToInt64(); title = $process.MainWindowTitle; control = $item.Current.Name; exactValue = '' }
          }
        } else {
          $text = $null
          if ($item.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$text) -and $text.DocumentRange.GetText(-1).TrimEnd([char[]]"`r`n") -ceq '') {
            return @{ pid = $process.Id; hwnd = $process.MainWindowHandle.ToInt64(); title = $process.MainWindowTitle; control = $item.Current.Name; exactValue = '' }
          }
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
    if ($record.installedMachineId -cne '0xAA64') { throw 'The installed program is not native arm64.' }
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
  $env:ELECTRON_LOG_FILE = Join-Path $scratch 'electron.log'
  $env:GIT_CONFIG_NOSYSTEM = '1'
  $env:GIT_CONFIG_GLOBAL = 'NUL'
  $emptyTemplates = Join-Path $scratch 'empty-git-templates'
  New-Item -ItemType Directory $emptyTemplates | Out-Null
  & git -c "init.templateDir=$emptyTemplates" init -q $project
  if ($LASTEXITCODE -ne 0) { throw 'Scratch Git initialization failed.' }
  & git -C $project -c user.name=Fixture -c user.email=fixture@example.invalid commit --allow-empty -qm 'Scratch OpenCode project'
  if ($LASTEXITCODE -ne 0) { throw 'Scratch Git commit failed.' }
  $env:OPENCODE_QA_PROJECT = $project
  $record.libraryVersion = '0.1.88'
  $record.releaseTarballSha256 = 'ee71e48dad011d9da03e5290db68d942681bc7362c5724f2919aa407202a4203'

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
  Stop-OwnedProcesses
  for ($attempt = 0; $attempt -lt 12 -and (Get-OwnedProcesses); $attempt++) { Start-Sleep -Milliseconds 250 }
  if (Get-OwnedProcesses) { throw 'The signed receiver was still running before fixture launch.' }
  $env:OPENCODE_QA_OWNED_ROOT = $scratch
  $env:OPENCODE_DESKTOP_TEST_ROOT = Join-Path $scratch 'profile'
  $registrationFile = Join-Path $stockProfile '.local\state\opencode\service.json'
  if (Test-Path -LiteralPath $registrationFile) { throw 'Disposable runner already has an OpenCode service registration.' }
  $record.registrationAbsentBeforeStartup = $true
  $record.registrationLocation = '.local/state/opencode/service.json in the hosted runner home'
  $seedProcess = Start-Process -FilePath $binary.FullName -WorkingDirectory $binary.DirectoryName -PassThru
  $record.seedProcessId = $seedProcess.Id
  for ($attempt = 0; $attempt -lt 25 -and !(Get-RegistryCommand); $attempt++) { Start-Sleep -Milliseconds 450 }
  $handler = Get-RegistryCommand
  $record.effectiveRegistryCommand = $handler
  if (!$handler -or !$handler.Contains('%1') -or $handler.IndexOf($binary.FullName, [StringComparison]::OrdinalIgnoreCase) -lt 0) { throw 'The stock association did not point to the signed installed executable.' }
  $fixtureFile = Join-Path $evidenceDir 'fixtures.json'
  & node .github/qa/opencode-windows-session-fixture.mjs seed $fixtureFile
  if ($LASTEXITCODE -ne 0) { throw 'Could not create idle sessions in the signed app sidecar.' }
  [array]$fixtures = Get-Content -LiteralPath $fixtureFile -Raw | ConvertFrom-Json
  if ($fixtures.Count -ne 2) { throw 'Expected two idle saved sessions.' }
  $record.fixtures = $fixtures
  foreach ($item in $fixtures) {
    if ($item.phase -ceq 'cold') {
      Stop-OwnedProcesses
      for ($attempt = 0; $attempt -lt 32 -and (Get-OwnedProcesses); $attempt++) { Start-Sleep -Milliseconds 250 }
      if (Get-OwnedProcesses) { throw 'The signed receiver was still running before cold dispatch.' }
    }
    $case = [ordered]@{ phase = $item.phase; href = $item.href; beforeDispatch = @(Get-OwnedProcesses | Select-Object -ExpandProperty Id) }
    $record.launches += $case
    Write-Host "Stock Windows Shell dispatch: $($item.phase)"
    $shellOptions = [System.Diagnostics.ProcessStartInfo]::new($item.href)
    $shellOptions.UseShellExecute = $true
    $shellOptions.WorkingDirectory = $scratch
    $shellProcess = [System.Diagnostics.Process]::Start($shellOptions)
    if ($shellProcess) { $case.shellPid = $shellProcess.Id }
    if ($item.phase -ceq 'cold') {
      $deadline = (Get-Date).AddSeconds(18)
      do {
        $match = Get-CimInstance Win32_Process -Filter "Name = '$($binary.Name)'" | Where-Object {
          $_.ExecutablePath -eq $binary.FullName -and $_.CommandLine -and
            ($_.CommandLine.Contains('"' + $item.href + '"', [StringComparison]::Ordinal) -or
              $_.CommandLine.Contains('"' + $item.href + '/"', [StringComparison]::Ordinal))
        } | Select-Object -First 1
        if (!$match) { Start-Sleep -Milliseconds 375 }
      } while (!$match -and (Get-Date) -lt $deadline)
      if (!$match) { throw 'No exact cold saved-session URL reached the stock registered executable.' }
      $case.dispatch = $match | Select-Object ProcessId, CommandLine, ExecutablePath
    }
    $destination = Wait-ForView {
      param($window)
      $blank = Find-BlankComposer
      $blank -and $blank.pid -eq $window.pid -and ($window.labels -ccontains $item.title)
    } 55
    if (!$destination) {
      if ($record.lastWindow) { $case.checkpoint = Save-OwnedWindow $record.lastWindow "unmatched-$($item.phase).png" }
      throw "The fixture title and blank editable composer did not appear after the $($item.phase) shell dispatch."
    }
    if ($item.phase -ceq 'warm' -and $case.beforeDispatch -notcontains $destination.pid) { throw 'Warm dispatch did not reuse the prior app process.' }
    if ($item.phase -ceq 'cold' -and $case.dispatch.ProcessId -ne $destination.pid) { throw 'The cold receiver did not own the visible destination.' }
    $case.destination = @{ pid = $destination.pid; hwnd = $destination.hwnd; labels = $destination.labels }
    $case.blankPrompt = Find-BlankComposer
    $case.destinationImage = Save-OwnedWindow $destination "$($item.phase)-session.png"
    if (!$case.destinationImage) { throw 'An owned native screen capture was missing.' }
  }
  & node .github/qa/opencode-windows-session-fixture.mjs verify $fixtureFile
  if ($LASTEXITCODE -ne 0) { throw 'The sidecar did not confirm both sessions remained empty.' }
  $record.messageCounts = @(0, 0)
  $record.exactDispatch = $true
  $record.result = 'verified-warm-and-cold-saved-session'

} catch {
  $record.error = $_.Exception.Message
  $diagnostics = [ordered]@{}
  if ($registrationFile) { $diagnostics.registrationExists = Test-Path -LiteralPath $registrationFile }
  if ($env:OPENCODE_DESKTOP_TEST_ROOT) {
    $diagnostics.scratchStateExists = Test-Path -LiteralPath (Join-Path $env:OPENCODE_DESKTOP_TEST_ROOT 'state\opencode')
  }
  if ($env:ELECTRON_LOG_FILE -and (Test-Path -LiteralPath $env:ELECTRON_LOG_FILE)) {
    $log = Get-Content -LiteralPath $env:ELECTRON_LOG_FILE -Raw
    $diagnostics.rendererEvaluatedOnboarding = $log.Contains('first launch onboarding evaluated')
    $diagnostics.rendererStartedFirstLaunchDraft = $log.Contains('starting first launch draft')
    $diagnostics.backgroundServiceFailed = $log -match 'background service failed|failed to start server'
  }
  $record.startupDiagnostics = $diagnostics
  throw
} finally {
  $record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $evidenceDir 'native-evidence.json') -Encoding utf8
  Stop-OwnedProcesses
}
