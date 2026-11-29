$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'grok-bot-windows-arm-qa'
$evidence = Join-Path $scratch 'evidence'
$installer = Join-Path $scratch 'Grok_Bot_Setup.exe'
New-Item -ItemType Directory -Path $evidence -Force | Out-Null
$windowsVersion = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$record = [ordered]@{
  os = $windowsVersion.ProductName
  osDisplayVersion = $windowsVersion.DisplayVersion
  osBuild = $windowsVersion.CurrentBuildNumber
  osRevision = $windowsVersion.UBR
  processorArchitecture = (Get-CimInstance Win32_Processor | Select-Object -First 1).Architecture
  libraryVersion = '0.1.76'
  libraryArchiveSha256 = '176ea98c0710cb04dd6c0c391d76234c5721e0416bdf5bff15e03f8178cd9cb2'
  action = 'settings'
  target = 'appearance'
  signedIn = $false
  termsChanged = $false
  settingChanged = $false
  sent = $false
}
$expectedPublisher = 'Anysphere, Inc.'
$expectedExecutable = $null
$registryPath = 'Registry::HKEY_CLASSES_ROOT\grokbot\shell\open\command'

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

function Get-PeMachine {
  param([string]$Path)
  $file = [IO.File]::OpenRead($Path)
  $reader = New-Object IO.BinaryReader($file)
  try {
    if ($reader.ReadUInt16() -ne 0x5A4D) { throw 'Missing MZ executable header.' }
    $null = $file.Seek(0x3C, [IO.SeekOrigin]::Begin)
    $peOffset = $reader.ReadUInt32()
    $null = $file.Seek($peOffset, [IO.SeekOrigin]::Begin)
    if ($reader.ReadUInt32() -ne 0x00004550) { throw 'Missing PE executable signature.' }
    return ('0x{0:x4}' -f $reader.ReadUInt16())
  } finally {
    $reader.Dispose()
    $file.Dispose()
  }
}

function Get-VendorSignature {
  param([string]$Path)
  $signature = Get-AuthenticodeSignature -LiteralPath $Path
  $certificate = $signature.SignerCertificate
  $publisher = $null
  $subject = $null
  $thumbprint = $null
  if ($certificate) {
    $publisher = $certificate.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
    $subject = $certificate.Subject
    $thumbprint = $certificate.Thumbprint
  }
  return [ordered]@{
    status = $signature.Status.ToString()
    publisher = $publisher
    subject = $subject
    thumbprint = $thumbprint
    sha256 = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
    machine = (Get-PeMachine -Path $Path)
  }
}

function Read-OwnedWindowControlNames {
  param([IntPtr]$Handle)
  Add-Type -AssemblyName UIAutomationClient
  Add-Type -AssemblyName UIAutomationTypes
  $window = [Windows.Automation.AutomationElement]::FromHandle($Handle)
  $elements = $window.FindAll([Windows.Automation.TreeScope]::Descendants,
    [Windows.Automation.Condition]::TrueCondition)
  $elements | ForEach-Object {
    if (!$_.Current.IsOffscreen -and $_.Current.Name) { $_.Current.Name }
  } | Sort-Object -Unique | Select-Object -First 80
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

try {
  if ($record.processorArchitecture -ne 12) { throw 'Expected the native ARM64 Windows runner.' }
  $record.registryBefore = Get-Registration
  if ($record.registryBefore) { throw 'A Grok Bot scheme association already exists in this runner.' }
  $record.cleanUserData = !(Test-Path (Join-Path $env:APPDATA 'Grok Bot'))
  if (!$record.cleanUserData) { throw 'This runner already has a Grok Bot profile.' }

  $record.releaseFeed = 'https://api2.cursor.sh/updates/api/download/stable/win32-arm64-user/sand'
  $expectedDownload = 'https://downloads.cursor.com/grokbot/stable/win32-arm64/1.3.0/Grok_Bot_1.3.0_Setup.exe'
  $feed = Invoke-RestMethod -Uri $record.releaseFeed -Headers @{ Accept = 'application/json' } -TimeoutSec 20
  if ($feed.version -ne '1.3.0' -or $feed.commitSha -ne 'bfb372966cec77c6ec2750957965f2a2268da17d' -or
      $feed.downloadUrl -cne $expectedDownload) { throw 'The official release feed no longer matches the exact pinned ARM64 release.' }
  $record.download = $expectedDownload
  $record.commitSha = $feed.commitSha
  & curl.exe --fail --silent --show-error --location --proto '=https' --retry 1 --max-time 130 --max-filesize 124000000 --output $installer $expectedDownload
  if ($LASTEXITCODE -ne 0) { throw 'Official Grok Bot download failed.' }
  $record.bytes = (Get-Item -LiteralPath $installer).Length
  $record.installer = Get-VendorSignature -Path $installer
  if ($record.installer.status -ne 'Valid' -or $record.installer.publisher -cne $expectedPublisher -or
      $record.bytes -ne 123435032 -or
      $record.installer.sha256 -cne 'ffbf081608f7f55c43db7bec85bb3640a1a515ee6f5ebe33a1c1a441127b7cb8') {
    throw 'The pinned installer did not match its known size, digest, and vendor signature.'
  }
  $setup = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
  $record.installExit = $setup.ExitCode
  if ($setup.ExitCode) { throw 'Stock per-user Grok Bot setup failed.' }
  $installed = Get-ChildItem -LiteralPath (Join-Path $env:LOCALAPPDATA 'Programs') -Filter '*.exe' -File -Recurse | Where-Object BaseName -match '^grok[ -]?bot$' | Select-Object -First 1
  if (!$installed) { throw 'The per-user install did not expose Grok Bot.exe.' }
  $expectedExecutable = $installed.FullName
  $record.installedVersion = $installed.VersionInfo.ProductVersion
  $record.installedExecutable = Get-VendorSignature -Path $expectedExecutable
  if ($record.installedVersion -notmatch '^1\.3\.0(?:\.0)?$' -or
      $record.installedExecutable.machine -ne '0xaa64' -or $record.installedExecutable.status -ne 'Valid' -or
      $record.installedExecutable.publisher -cne $expectedPublisher -or
      $record.installedExecutable.sha256 -cne '3df4080c285338d27eace27dbfb23205b85cd484f3099d2e0550e33ce6ad5a0c') {
    throw 'The installed executable did not match the signed ARM64 Grok Bot 1.3.0 release.'
  }
  $record.registrationAfterSetup = Get-Registration
  if (!$record.registrationAfterSetup) {
    Start-Process -FilePath $expectedExecutable
    for ($attempt = 0; $attempt -lt 36 -and !$record.registrationAfterLaunch; $attempt++) {
      $record.registrationAfterLaunch = Get-Registration
      if (!$record.registrationAfterLaunch) { Start-Sleep -Milliseconds 500 }
    }
  }
  $record.registration = Get-Registration
  if (!$record.registration -or $record.registration -notlike "*$expectedExecutable*") { throw 'Windows did not expose the stock Grok Bot handler.' }
  Stop-OwnedProcesses
  Start-Sleep -Seconds 1
  if (@(Get-OwnedProcesses).Count) { throw 'Could not establish cold launch.' }

  $record.url = (& node .github/qa/grok-bot-link.mjs).Trim()
  if ($LASTEXITCODE -ne 0 -or !$record.url) { throw 'Package link generation failed.' }
  Start-Process -FilePath $record.url -ErrorAction Stop
  for ($attempt = 0; $attempt -lt 40 -and !$record.exactProcess; $attempt++) {
    foreach ($process in @(Get-OwnedProcesses)) {
      if ($process.CommandLine -cmatch '(?<![^\s"])(?<uri>grokbot://[^"\s]+)(?=$|[\s"])' -and $Matches['uri'] -ceq $record.url) {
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
      if ($owner -and $record.exactProcess.ProcessId -eq $owner.Id -and $owner.MainWindowHandle -ne [IntPtr]::Zero -and $owner.MainWindowTitle) {
        $record.nativeWindow = $owner.MainWindowTitle
        $record.nativeWindowOwnerPid = $owner.Id
        $handle = $owner.MainWindowHandle
        break
      }
    }
    if (!$record.nativeWindow) { Start-Sleep -Milliseconds 500 }
  }
  if ($record.nativeWindow) {
    Start-Sleep -Seconds 10
    $record.screenshot = Save-OwnedWindow -Handle $handle -Agent 'grok-bot'
    if ($record.screenshot) {
      $record.screenshotSha256 = (Get-FileHash -LiteralPath (Join-Path $evidence 'grok-bot-native-window.png') -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    try {
      $record.visibleNames = @(Read-OwnedWindowControlNames -Handle $handle)
    } catch {
      $record.accessibilityUnavailable = $_.Exception.Message
    }
  }
  if (!$record.exactProcess) { throw 'The installed executable did not expose the byte-exact Shell URI.' }
  if ($record.nativeWindow -notmatch 'Grok Bot' -or !$record.screenshot) {
    throw 'Could not capture an owned native Grok Bot window for review.'
  }
} finally {
  Stop-OwnedProcesses
  $record.ownedProcessesAfterCleanup = @(Get-OwnedProcesses).Count
  $json = $record | ConvertTo-Json -Depth 8
  $json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $evidence 'runtime.json')
  $json
}
