param(
  [Parameter(Mandatory=$true)]
  [ValidateSet('cold','warm')]
  [string]$Scenario
)
$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'grok-build-win82'
$evidence = Join-Path $scratch 'evidence'
$install = Join-Path $scratch 'installed'
$installer = Join-Path $scratch 'CursorSetup-x64-3.33.23.exe'
$library = Join-Path $scratch 'sdk'
New-Item -ItemType Directory -Path $evidence,$library -Force | Out-Null
$os = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$record = [ordered]@{
  os = $os.ProductName; version = [Environment]::OSVersion.VersionString; scenario = $Scenario
  signedIn = $false; reviewApproved = $false; promptSubmitted = $false
}
$handle = [IntPtr]::Zero
$script:binary = $null

Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class CursorStockLink {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct ShellInfo {
    public int size;
    public uint mask;
    public IntPtr window;
    public string verb, file, parameters, directory;
    public int show;
    public IntPtr instance, idList;
    public string className;
    public IntPtr classKey;
    public uint hotkey;
    public IntPtr icon, process;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("shell32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  private static extern bool ShellExecuteExW(ref ShellInfo info);
  [DllImport("kernel32.dll")] public static extern uint GetProcessId(IntPtr process);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll")] public static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
  private delegate bool WindowCallback(IntPtr window, IntPtr data);
  [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr data);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowTextW(IntPtr window, StringBuilder text, int capacity);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
  public class Window {
    public IntPtr Handle;
    public uint Process;
    public string Title;
    public bool Visible;
    public int Width, Height;
  }
  public static Window[] Windows() {
    var entries = new List<Window>();
    EnumWindows(delegate(IntPtr window, IntPtr data) {
      uint process;
      GetWindowThreadProcessId(window, out process);
      Rect bounds;
      if (!GetWindowRect(window, out bounds)) return true;
      var title = new StringBuilder(256);
      GetWindowTextW(window, title, title.Capacity);
      entries.Add(new Window { Handle = window, Process = process, Title = title.ToString(), Visible = IsWindowVisible(window), Width = bounds.Right - bounds.Left, Height = bounds.Bottom - bounds.Top });
      return true;
    }, IntPtr.Zero);
    return entries.ToArray();
  }
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
  private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder filename, ref int size);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr target, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  public static IntPtr Open(string uri) {
    var info = new ShellInfo();
    info.size = Marshal.SizeOf(typeof(ShellInfo));
    info.mask = 0x140;
    info.verb = "open";
    info.file = uri;
    info.show = 1;
    if (!ShellExecuteExW(ref info)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
    return info.process;
  }
  public static string Image(IntPtr process) {
    var name = new StringBuilder(2048);
    int size = name.Capacity;
    return QueryFullProcessImageNameW(process, 0, name, ref size) ? name.ToString() : null;
  }
}
'@

function Get-StockAssociation {
  $scheme = 'Registry::HKEY_CLASSES_ROOT\cursor'
  $command = Join-Path $scheme 'shell\open\command'
  if (!(Test-Path -LiteralPath $command)) { return $null }
  [ordered]@{
    command = (Get-Item -LiteralPath $command).GetValue('')
    urlProtocol = (Get-Item -LiteralPath $scheme).GetValueNames() -contains 'URL Protocol'
  }
}

function Get-OwnedProcesses {
  if (-not $script:binary) { return }
  $name = [IO.Path]::GetFileName($script:binary)
  Get-CimInstance Win32_Process -Filter "Name = '$name'" |
    Where-Object { $_.ExecutablePath -ieq $script:binary }
}

function Get-OwnedWindows {
  $owned = @(Get-OwnedProcesses | ForEach-Object ProcessId)
  [CursorStockLink]::Windows() | Where-Object { $owned -contains $_.Process }
}

function Save-OwnedWindow($window, [string]$name) {
  $bounds = New-Object CursorStockLink+Rect
  if (![CursorStockLink]::GetWindowRect($window.Handle, [ref]$bounds)) { return $null }
  $width = $bounds.Right - $bounds.Left
  $height = $bounds.Bottom - $bounds.Top
  if ($width -lt 400 -or $height -lt 280 -or $width -gt 5000 -or $height -gt 5000) { return $null }
  $full = Join-Path $evidence "$name.png"
  $crop = Join-Path $scratch 'review-crop.png'
  $bitmap = New-Object Drawing.Bitmap($width, $height)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $dc = $graphics.GetHdc()
    try { $saved = [CursorStockLink]::PrintWindow($window.Handle, $dc, 2) }
    finally { $graphics.ReleaseHdc($dc) }
    if (!$saved) { return $null }
    $bitmap.Save($full, [Drawing.Imaging.ImageFormat]::Png)
    $cropWidth = [Math]::Min([int]($width * 0.9), 660)
    $cropHeight = [Math]::Min([int]($height * 0.58), 330)
    $left = [int](($width - $cropWidth) / 2)
    $top = [int](($height - $cropHeight) / 2)
    $scaled = New-Object Drawing.Bitmap(($cropWidth * 3), ($cropHeight * 3))
    $canvas = [Drawing.Graphics]::FromImage($scaled)
    try {
      $canvas.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $canvas.DrawImage($bitmap, [Drawing.Rectangle]::new(0,0,$scaled.Width,$scaled.Height),
        [Drawing.Rectangle]::new($left,$top,$cropWidth,$cropHeight), [Drawing.GraphicsUnit]::Pixel)
      $scaled.Save($crop, [Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $canvas.Dispose()
      $scaled.Dispose()
    }
    $fullText = (& $script:ocr $full stdout --psm 11 2>$null | Out-String).Trim()
    $cropText = (& $script:ocr $crop stdout --psm 6 2>$null | Out-String).Trim()
    [ordered]@{
      file = "$name.png"; fullText = $fullText; cropText = $cropText; width = $width; height = $height
      frontmost = [CursorStockLink]::GetForegroundWindow() -eq $window.Handle
    }
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}

function Read-AccessibleWindow($window) {
  try {
    $desktop = [System.Windows.Automation.AutomationElement]::FromHandle($window.Handle)
    $items = $desktop.FindAll([System.Windows.Automation.TreeScope]::Descendants,
      [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($item in $items) {
      if ($item.Current.IsOffscreen) { continue }
      if ($item.Current.Name) { $item.Current.Name }
      $value = $null
      if ($item.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
        if ($value.Current.Value) { $value.Current.Value }
      }
      $text = $null
      if ($item.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit -and
          $item.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$text)) {
        $content = $text.DocumentRange.GetText(-1)
        if ($content) { $content }
      }
    }
  } catch {}
}

function Observe-OwnedWindow([string]$label, [int]$pidFilter) {
  $windows = @(Get-OwnedWindows | Where-Object {
    $_.Visible -and $_.Width -ge 400 -and $_.Height -ge 280 -and (!$pidFilter -or $_.Process -eq $pidFilter)
  })
  $window = $windows | Sort-Object -Property @{
    Expression={($_.Handle -eq [CursorStockLink]::GetForegroundWindow())};Descending=$true
  }, @{Expression={$_.Width * $_.Height};Descending=$true} | Select-Object -First 1
  if (!$window) { return $null }
  $accessible = @(Read-AccessibleWindow $window)
  $image = Save-OwnedWindow $window $label
  if (!$image) { return $null }
  $seen = ($accessible -join "`n") + "`n" + $image.fullText + "`n" + $image.cropText
  $lines = $seen -split '?
' | ForEach-Object { $_.Trim() }
  $exact = $true
  foreach ($line in $script:markerLines) {
    if ($lines -cnotcontains $line) { $exact = $false; break }
  }
  $body = ($image.fullText + "`n" + $image.cropText)
  [ordered]@{
    pid = $window.Process; hwnd = $window.Handle.ToInt64(); title = $window.Title
    screenshot = $image; nativeText = $accessible
    reviewTitleVisible = $seen -match 'Create\s+chat\s+with\s+prompt'
    bothPromptLinesExact = $exact
    cancelVisible = $seen -match '\bCancel\b'
    createChatVisible = $seen -match '\bCreate\s+Chat\b'
    signInVisible = ($seen -match '\bLog\s+In\b' -and $seen -match '\bSign\s+Up\b')
  }
}

function Check-StockAssociation($association) {
  $association -and $association.urlProtocol -and
    $association.command.IndexOf($script:binary, [StringComparison]::OrdinalIgnoreCase) -ge 0 -and
    $association.command.Contains('--open-url') -and $association.command.Contains('%1')
}

try {
  if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Run only in the disposable hosted workflow.' }
  $script:ocr = (Get-Command tesseract.exe -ErrorAction SilentlyContinue).Source
  if (!$script:ocr) { $script:ocr = 'C:\Program Files\Tesseract-OCR\tesseract.exe' }
  if (!(Test-Path -LiteralPath $script:ocr)) { throw 'The OCR executable was unavailable.' }
  Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
  foreach ($folder in @('Cursor','Grok Build','GrokBuild','grok-build')) {
    if (Test-Path -LiteralPath (Join-Path $env:APPDATA $folder)) { throw 'The disposable runner already has a Grok Build profile.' }
  }
  $record.associationBeforeInstall = Get-StockAssociation
  if ($record.associationBeforeInstall) { throw 'The disposable runner already has a cursor protocol association.' }

  $sdk = Join-Path $scratch 'library.tgz'
  & curl.exe --fail --silent --show-error --location --proto '=https' --max-time 30 --output $sdk 'https://registry.npmjs.org/agent-deeplinks/-/agent-deeplinks-0.1.82.tgz'
  if ($LASTEXITCODE -ne 0) { throw 'The published npm package download failed.' }
  $record.librarySha256 = (Get-FileHash -LiteralPath $sdk -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($record.librarySha256 -cne '286533b47829db482337ca557a8ddd5ebde82d23232e7c72f7d3fb21612fd934') { throw 'The npm archive digest differs.' }
  & tar.exe -xzf $sdk -C $library
  if ($LASTEXITCODE -ne 0) { throw 'The npm archive did not extract.' }
  $generated = & node .github/qa/grok-build-windows-prompt.mjs $library
  if ($LASTEXITCODE -ne 0) { throw 'The exact published link generator did not pass.' }
  $fixture = $generated | ConvertFrom-Json
  $record.library = $fixture.library
  $record.uri = $fixture.uri
  $script:markerLines = $fixture.marker -split '
'

  $channel = 'https://api2.cursor.sh/updates/download/golden/win32-x64/cursor/3.33'
  $release = 'https://downloads.cursor.com/production/2e11a4762cfadb754c867325465bb36973a214ed/win32/x64/system-setup/CursorSetup-x64-3.33.23.exe'
  $heads = & curl.exe --fail --silent --show-error --head --proto '=https' --max-time 18 $channel
  if ($LASTEXITCODE -ne 0 -or !($heads | Where-Object { $_.Trim() -ieq "location: $release" })) { throw 'The official Windows channel no longer points to the pinned release.' }
  & curl.exe --fail --silent --show-error --location --proto '=https' --connect-timeout 18 --max-time 115 --max-filesize 225000000 --output $installer $release
  if ($LASTEXITCODE -ne 0) { throw 'The official installer download failed.' }
  $record.officialChannel = $channel
  $record.officialRelease = $release
  $record.installerBytes = (Get-Item -LiteralPath $installer).Length
  $record.installerSha256 = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($record.installerBytes -ne 210116672 -or $record.installerSha256 -cne '54a6c18c28776d4a48d104c2376ef2038ba7d8aa6d2c2f114b7dc792f5de6dad') { throw 'The pinned installer length or digest differs.' }
  $signed = Get-AuthenticodeSignature -LiteralPath $installer
  $record.installerAuthenticode = $signed.Status.ToString()
  $record.installerPublisher = $signed.SignerCertificate.Subject
  if ($signed.Status -ne 'Valid' -or $record.installerPublisher -notmatch 'Anysphere|X Corp') { throw 'The official installer signature or publisher was unavailable.' }

  $log = Join-Path $evidence 'installer.log'
  $setup = Start-Process -FilePath $installer -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART','/SP-',"/DIR=`"$install`"","/LOG=`"$log`"") -PassThru
  if (!$setup.WaitForExit(105000) -or $setup.ExitCode -ne 0) { throw 'The stock Windows installer failed or timed out.' }
  $record.setupExitCode = $setup.ExitCode
  $candidates = @(Get-ChildItem -LiteralPath $install -File -Filter '*.exe' | Where-Object { $_.Name -match '^(Cursor|Grok\s*Build)\.exe$' })
  if ($candidates.Count -ne 1) { throw 'Expected one installed desktop executable.' }
  $script:binary = $candidates[0].FullName
  $record.executable = $script:binary
  $record.appVersion = $candidates[0].VersionInfo.ProductVersion
  $record.appProductName = $candidates[0].VersionInfo.ProductName
  if ($record.appVersion -notmatch '^3\.33\.23(\D|$)') { throw 'Installed version disagrees with the pinned artifact.' }
  $signedApp = Get-AuthenticodeSignature -LiteralPath $script:binary
  $record.appAuthenticode = $signedApp.Status.ToString()
  $record.appPublisher = $signedApp.SignerCertificate.Subject
  if ($signedApp.Status -ne 'Valid' -or $record.appPublisher -notmatch 'Anysphere|X Corp') { throw 'The installed app signature or publisher was unavailable.' }
  if (@(Get-OwnedProcesses).Count) { throw 'The installer left an unexpected app instance running.' }
  Remove-Item Env:CURSOR_API_KEY, Env:ANTHROPIC_API_KEY, Env:OPENAI_API_KEY, Env:GH_TOKEN, Env:GITHUB_TOKEN, Env:VSCODE_APPDATA -ErrorAction SilentlyContinue

  $normal = $null
  if ($Scenario -ceq 'warm') {
    $normal = Start-Process -FilePath $script:binary -ArgumentList @('--classic','--skip-welcome','--disable-updates','--disable-telemetry') -PassThru
    $record.classicPid = $normal.Id
    $deadline = (Get-Date).AddSeconds(52)
    do {
      $record.baseline = Observe-OwnedWindow 'warm-baseline' $normal.Id
      if ($record.baseline.signInVisible -and !$record.baseline.reviewTitleVisible) { break }
      Start-Sleep -Milliseconds 650
    } while ((Get-Date) -lt $deadline)
    if (!$record.baseline.signInVisible -or $record.baseline.reviewTitleVisible) { throw 'The warm classic app did not establish its signed-out baseline.' }
  } elseif (!(Check-StockAssociation (Get-StockAssociation))) {
    $bootstrapProfile = Join-Path $scratch 'registration-profile'
    $bootstrap = Start-Process -FilePath $script:binary -ArgumentList @("--user-data-dir=`"$bootstrapProfile`"",'--skip-welcome','--disable-updates','--disable-telemetry') -PassThru
    $record.protocolBootstrapPid = $bootstrap.Id
    $deadline = (Get-Date).AddSeconds(32)
    do {
      if (Check-StockAssociation (Get-StockAssociation)) { break }
      Start-Sleep -Milliseconds 500
    } while ((Get-Date) -lt $deadline)
    Get-OwnedProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 1000
  }

  $record.stockAssociation = Get-StockAssociation
  if (!(Check-StockAssociation $record.stockAssociation)) { throw 'The current build did not provide the stock matching cursor protocol handler.' }
  $record.preDispatchProcesses = @(Get-OwnedProcesses | Select-Object -ExpandProperty ProcessId)
  if ($Scenario -ceq 'cold' -and $record.preDispatchProcesses.Count) { throw 'The cold test requires no preexisting installed process.' }

  $handle = [CursorStockLink]::Open($record.uri)
  $record.shellAccepted = $true
  if ($handle -ne [IntPtr]::Zero) {
    $record.shellPid = [CursorStockLink]::GetProcessId($handle)
    $record.shellImage = [CursorStockLink]::Image($handle)
    if ($record.shellImage -and $record.shellImage -ine $script:binary) { throw 'The stock handler launched a different process.' }
    $launch = Get-CimInstance Win32_Process -Filter "ProcessId = $($record.shellPid)"
    if ($launch) {
      $record.shellProcess = $launch | Select-Object ProcessId,ExecutablePath,CommandLine
    }
  }
  if ($Scenario -ceq 'cold' -and (!$record.shellProcess -or $record.shellProcess.CommandLine -cnotmatch [regex]::Escape($record.uri))) {
    $deadline = (Get-Date).AddSeconds(12)
    do {
      $observed = Get-OwnedProcesses | Where-Object { $_.CommandLine -cmatch [regex]::Escape($record.uri) } | Select-Object -First 1
      if ($observed) {
        $record.shellProcess = $observed | Select-Object ProcessId,ExecutablePath,CommandLine
        break
      }
      Start-Sleep -Milliseconds 350
    } while ((Get-Date) -lt $deadline)
  }
  $record.exactUriInShellProcess = [bool]($record.shellProcess -and $record.shellProcess.CommandLine -cmatch [regex]::Escape($record.uri))
  if ($Scenario -ceq 'cold' -and !$record.exactUriInShellProcess) { throw 'The cold installed process did not record the exact URL argument.' }

  $deadline = (Get-Date).AddSeconds(39)
  $label = $Scenario + '-destination'
  do {
    $record.destination = Observe-OwnedWindow $label $(if ($normal) { $normal.Id } else { 0 })
    $view = $record.destination
    $record.exactReview = [bool]($view.reviewTitleVisible -and $view.bothPromptLinesExact -and $view.cancelVisible -and $view.createChatVisible)
    if ($record.exactReview) { break }
    Start-Sleep -Milliseconds 650
  } while ((Get-Date) -lt $deadline)
  if ($Scenario -ceq 'warm') {
    $record.sameProcessAndWindow = $record.destination.pid -eq $record.baseline.pid -and $record.destination.hwnd -eq $record.baseline.hwnd
    if (!$record.sameProcessAndWindow -or !$record.exactReview) { throw 'The owned warm classic window did not display the exact native review.' }
  } elseif (!$record.exactReview -and !$record.destination.signInVisible) {
    throw 'The owned cold process did not reach a visible sign-in or review checkpoint.'
  }
} catch {
  $record.error = $_.Exception.Message
  throw
} finally {
  if ($handle -ne [IntPtr]::Zero) { [void][CursorStockLink]::CloseHandle($handle) }
  $record | ConvertTo-Json -Depth 12 | Tee-Object -FilePath (Join-Path $evidence 'proof.json')
  Get-OwnedProcesses | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}
