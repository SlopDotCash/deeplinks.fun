$ErrorActionPreference = 'Stop'
$osArchitecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $osArchitecture -ne 'Arm64') {
    throw 'Expected an isolated GitHub-hosted Windows ARM64 runner'
}

$scratch = Join-Path $env:RUNNER_TEMP 'antigravity-ide'
$evidence = Join-Path $scratch 'evidence'
$install = Join-Path $scratch 'installed'
$installer = Join-Path $scratch 'installer.exe'
$exe = Join-Path $install 'Antigravity IDE.exe'
$scheme = 'Registry::HKEY_CLASSES_ROOT\antigravity-ide'
$profile = Join-Path $scratch 'explicit-profile'
$vendor = 'https://antigravity.google/download/?app=antigravity-ide'
$download = 'https://edgedl.me.gvt1.com/edgedl/release2/j0qc3/antigravity/stable/2.10.0-5643617398816768/windows-arm64/Antigravity%20IDE.exe'
$package = 'https://github.com/SlopDotCash/deeplinks.fun/releases/download/v0.1.106/agent-deeplinks.tgz'
$fixtureName = 'QA Antigravity IDE exact file opener 7812.txt'
$fixture = Join-Path $scratch $fixtureName
New-Item -ItemType Directory $evidence | Out-Null
$proof = [ordered]@{
    stage = 'verify pinned public downloads'
    platform = [System.Environment]::OSVersion.VersionString
    architecture = "$osArchitecture"
    vendor = $vendor
    download = $download
    packageUrl = $package
    packageVersion = '0.1.106'
    expectedExecutable = $exe
    accountUsed = $false
    acceptedTerms = $false
    changedConfirmationSettings = $false
    workspaceTrustGranted = $false
    cases = @()
    registrySnapshots = @()
}

function Get-OwnedIde {
    Get-Process -Name 'Antigravity IDE' -ErrorAction SilentlyContinue |
        Where-Object Path -eq $exe
}

function Get-PeMachine([string] $path) {
    $reader = [System.IO.BinaryReader]::new([System.IO.File]::OpenRead($path))
    try {
        if ($reader.ReadUInt16() -ne 0x5A4D) { throw 'Missing DOS file header' }
        $reader.BaseStream.Position = 0x3C
        $reader.BaseStream.Position = $reader.ReadUInt32()
        if ($reader.ReadUInt32() -ne 0x00004550) { throw 'Missing PE file header' }
        return $reader.ReadUInt16()
    } finally {
        $reader.Dispose()
    }
}

function Read-Registration([string] $label) {
    $row = [ordered]@{ phase = $label; ownedPids = @((Get-OwnedIde).Id); keys = @() }
    foreach ($keyPath in @($scheme, 'Registry::HKEY_CURRENT_USER\Software\Classes\antigravity-ide',
        'Registry::HKEY_LOCAL_MACHINE\Software\Classes\antigravity-ide')) {
        $key = Get-Item -LiteralPath $keyPath -ErrorAction SilentlyContinue
        $commandKey = Get-Item -LiteralPath ($keyPath + '\shell\open\command') -ErrorAction SilentlyContinue
        if ($key) {
            $value = if ($commandKey) { $commandKey.GetValue('') } else { $null }
            $row.keys += [ordered]@{ path = $keyPath; protocolMarker = $key.GetValueNames() -contains 'URL Protocol'; command = $value }
        }
    }
    $proof.registrySnapshots += $row
    $stock = $row.keys | Where-Object { $_.path -eq $scheme -and $_.protocolMarker -and $_.command } |
        Select-Object -First 1
    return $stock.command
}

function Wait-ForRegistration([string] $phase, [int] $attempts) {
    for ($attempt = 0; $attempt -lt $attempts; $attempt++) {
        $command = Read-Registration ("${phase}: ${attempt}")
        if ($command) { return $command }
        Start-Sleep -Milliseconds 1250
    }
    return $null
}

function Get-NativeWindows {
    $root = [System.Windows.Automation.AutomationElement]::RootElement
    foreach ($owner in @(Get-OwnedIde)) {
        $condition = [System.Windows.Automation.PropertyCondition]::new(
            [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $owner.Id)
        $windows = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition)
        foreach ($window in $windows) {
            try {
                if ($window.Current.IsOffscreen) { continue }
                $controls = [System.Collections.Generic.List[string]]::new()
                $nodes = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants,
                    [System.Windows.Automation.Condition]::TrueCondition)
                foreach ($node in $nodes | Select-Object -First 400) {
                    try {
                        $info = $node.Current
                        if (!$info.IsOffscreen -and $info.Name) {
                            $controls.Add($info.Name.Substring(0, [Math]::Min(500, $info.Name.Length)))
                        }
                    } catch { continue }
                }
                [ordered]@{ title = $window.Current.Name; pid = $owner.Id; hwnd = $window.Current.NativeWindowHandle;
                    labels = @($controls | Select-Object -Unique -First 130) }
            } catch { continue }
        }
    }
}

function Initialize-Observation {
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes,System.Windows.Forms,System.Drawing
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public class AntigravityWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
}
'@
    $script:ocr = (Get-Command tesseract.exe -ErrorAction SilentlyContinue).Source
    if (!$script:ocr) { $script:ocr = 'C:\Program Files\Tesseract-OCR\tesseract.exe' }
    if (!(Test-Path -LiteralPath $script:ocr)) { throw 'Tesseract executable is unavailable' }
}

function Get-OwnedHandle($window) {
    [IntPtr] $handle = [int64] $window.hwnd
    [uint32] $pidInWindow = 0
    if ($handle -eq [IntPtr]::Zero -or ![AntigravityWindow]::GetWindowThreadProcessId($handle, [ref]$pidInWindow) -or
        $pidInWindow -ne $window.pid -or !((Get-OwnedIde).Id -contains $pidInWindow)) { return [IntPtr]::Zero }
    return $handle
}

function Save-OwnedWindow($window, [string]$filename) {
    $handle = Get-OwnedHandle $window
    if ($handle -eq [IntPtr]::Zero) { return }
    $rect = [AntigravityWindow+Rect]::new()
    if (![AntigravityWindow]::GetWindowRect($handle, [ref]$rect)) { return }
    $width = $rect.Right - $rect.Left
    $height = $rect.Bottom - $rect.Top
    if ($width -lt 100 -or $height -lt 100 -or $width -gt 3840 -or $height -gt 2160) { return }
    $bitmap = [Drawing.Bitmap]::new($width, $height)
    $graphics = [Drawing.Graphics]::FromImage($bitmap)
    try {
        if ([AntigravityWindow]::GetForegroundWindow() -eq $handle) {
            $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bitmap.Size)
        } else {
            $dc = $graphics.GetHdc()
            try { if (![AntigravityWindow]::PrintWindow($handle, $dc, 2)) { return } }
            finally { $graphics.ReleaseHdc($dc) }
        }
        $bitmap.Save((Join-Path $evidence $filename), [Drawing.Imaging.ImageFormat]::Png)
        return @{ file = $filename; x = $rect.Left; y = $rect.Top }
    } finally { $graphics.Dispose(); $bitmap.Dispose() }
}

function Invoke-OwnedButton($window, [string]$caption) {
    $handle = Get-OwnedHandle $window
    if ($handle -eq [IntPtr]::Zero -or [AntigravityWindow]::GetForegroundWindow() -ne $handle) { return $false }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, $caption)
    $controls = @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition) |
        Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and
            $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and $_.Current.ProcessId -eq $window.pid })
    if ($controls.Count -ne 1) { return $false }
    $invoke = $null
    if ($controls[0].TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        $invoke.Invoke()
        return $true
    }
    return $false
}

function Invoke-OwnedVisibleWelcome($window, $capture) {
    $handle = Get-OwnedHandle $window
    if ($handle -eq [IntPtr]::Zero -or [AntigravityWindow]::GetForegroundWindow() -ne $handle) { return $false }
    $tsv = @(& $script:ocr (Join-Path $evidence $capture.file) stdout --psm 11 tsv 2>$null |
        ConvertFrom-Csv -Delimiter ([char]9))
    $get = @($tsv | Where-Object { $_.level -eq '5' -and $_.text -ceq 'Get' })
    $started = @($tsv | Where-Object { $_.level -eq '5' -and $_.text -ceq 'Started' })
    if ($get.Count -ne 1 -or $started.Count -ne 1 -or $get[0].line_num -ne $started[0].line_num -or
        [Math]::Abs([int]$get[0].top - [int]$started[0].top) -gt 10 -or
        [int]$started[0].left -lt [int]$get[0].left -or [int]$started[0].left - [int]$get[0].left -gt 70) { return $false }
    $x = $capture.x + [int]$started[0].left + ([int]$started[0].width -shr 1)
    $y = $capture.y + [int]$started[0].top + ([int]$started[0].height -shr 1)
    if (![AntigravityWindow]::SetCursorPos($x, $y)) { return $false }
    [AntigravityWindow]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [AntigravityWindow]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    return $true
}

try {
    if (Test-Path -LiteralPath $scheme) { throw 'The runner already has an Antigravity IDE handler' }
    curl.exe -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 210 --max-filesize 230000000 --output $installer $download
    if ($LASTEXITCODE) { throw 'Installer download failed' }
    $digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $installer).Hash.ToLowerInvariant()
    $signature = Get-AuthenticodeSignature -FilePath $installer
    $proof.installer = @{
        sha256 = $digest
        signature = "$($signature.Status)"
        signer = $signature.SignerCertificate.Subject
        peMachine = '0x{0:X4}' -f (Get-PeMachine $installer)
    }
    if ($digest -ne 'bb1da602b1cf91d4f3cf896e4dcec8e25c50a814167d157060845c22e0dad950' -or
        $signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=Google LLC') {
        throw 'Unexpected installer identity'
    }

    $archive = Join-Path $scratch 'agent-deeplinks.tgz'
    curl.exe -fsSL --proto '=https' --proto-redir '=https' --max-time 35 --max-filesize 400000 --output $archive $package
    if ($LASTEXITCODE) { throw 'Published package download failed' }
    $packageHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $archive).Hash.ToLowerInvariant()
    if ($packageHash -ne 'c7b32be7ff9400b22ae1da16ca536318282159adc055d5bfd2b02d9505b41384') { throw 'Published package digest mismatch' }
    tar.exe -xzf $archive -C $scratch
    if ($LASTEXITCODE) { throw 'Published package extraction failed' }
    $manifest = Get-Content -Raw -LiteralPath (Join-Path $scratch 'package\package.json') | ConvertFrom-Json
    if ($manifest.version -cne $proof.packageVersion) { throw 'Published package version mismatch' }
    $proof.packageSha256 = $packageHash
    $proof.fixture = $fixture
    $cases = @(
        [ordered]@{ start = 'cold'; line = 12; column = 8; marker = 'Cold cursor target twelve' },
        [ordered]@{ start = 'warm'; line = 20; column = 4; marker = 'Warm cursor target twenty' }
    )
    $fixtureLines = foreach ($line in 1..27) {
        $target = $cases | Where-Object line -eq $line | Select-Object -First 1
        if ($target) { $target.marker } else { "Synthetic fixture line $line" }
    }
    Set-Content -LiteralPath $fixture -Value $fixtureLines -Encoding utf8
    $fixtureHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $fixture).Hash
    $env:ANTIGRAVITY_QA_LIBRARY = Join-Path $scratch 'package\dist\index.js'
    foreach ($case in $cases) {
        $suffix = ':' + $case.line + ':' + $case.column
        $env:ANTIGRAVITY_QA_TARGET = $fixture + $suffix
        $case.uri = (node --input-type=module -e "import{pathToFileURL}from'node:url';const{getAgentLink}=await import(pathToFileURL(process.env.ANTIGRAVITY_QA_LIBRARY));console.log(getAgentLink('antigravity','desktop',{action:'ide-open',target:process.env.ANTIGRAVITY_QA_TARGET}));").Trim()
        $expectedSuffix = 'QA%20Antigravity%20IDE%20exact%20file%20opener%207812.txt%3A' + $case.line + '%3A' + $case.column
        if ($LASTEXITCODE -or !$case.uri.EndsWith($expectedSuffix) -or
            $case.uri -cnotmatch '^antigravity-ide://file/[A-Za-z]:/.+/') {
            throw "Unexpected published URL: $($case.uri)"
        }
    }
    $proof.cases = $cases

    $proof.stage = 'stock installer'
    Write-Host $proof.stage
    $installTimer = [System.Diagnostics.Stopwatch]::StartNew()
    $setup = Start-Process -PassThru -FilePath $installer -ArgumentList @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
        '/NOCLOSEAPPLICATIONS', ('/DIR="' + $install + '"'), ('/LOG="' + (Join-Path $evidence 'installer.log') + '"'))
    $installerExited = $setup.WaitForExit(540000)
    $proof.installerProcess = @{
        pid = $setup.Id
        elapsedSeconds = [Math]::Round($installTimer.Elapsed.TotalSeconds, 1)
        timedOut = !$installerExited
        exitCode = if ($installerExited) { $setup.ExitCode } else { $null }
    }
    if (!$installerExited -or $setup.ExitCode -ne 0) {
        Get-Content -LiteralPath (Join-Path $evidence 'installer.log') -Tail 20 -ErrorAction SilentlyContinue
        throw 'Setup process did not exit successfully'
    }

    $product = Get-Content -Raw -LiteralPath (Join-Path $install 'resources\app\product.json') | ConvertFrom-Json
    $main = Get-Content -Raw -LiteralPath (Join-Path $install 'resources\app\out\main.js')
    if ($product.urlProtocol -ne 'antigravity-ide' -or $product.ideVersion -ne '2.10.0') { throw 'Installed IDE identity mismatch' }
    $ideMachine = Get-PeMachine $exe
    if ($ideMachine -ne 0xAA64) { throw 'Installed IDE executable must be native ARM64' }
    $exeSignature = Get-AuthenticodeSignature -FilePath $exe
    if ($exeSignature.Status -notin @('Valid','NotSigned') -or
        ($exeSignature.Status -eq 'Valid' -and $exeSignature.SignerCertificate.Subject -notmatch 'CN=Google LLC')) {
        throw 'Unexpected installed executable signature'
    }
    $proof.installedExecutable = @{
        version = $product.ideVersion
        commit = $product.commit
        peMachine = '0x{0:X4}' -f $ideMachine
        sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash.ToLowerInvariant()
        signature = "$($exeSignature.Status)"
        signer = $exeSignature.SignerCertificate.Subject
        fromVerifiedInstaller = $true
        shippedFileConfirmation = $main.Contains('shouldBlockOpenable')
        shippedGoToPosition = $main.Contains('gotoLineMode:!0')
    }

    $proof.stage = 'check account-free IDE startup registration'
    Write-Host $proof.stage
    $handler = Wait-ForRegistration 'installer-started process' 20
    if (!$handler) {
        $boot = Start-Process -FilePath $exe -ArgumentList @('--disable-gpu', ('--user-data-dir="' + $profile + '"'), '--log', 'trace') -PassThru
        $proof.explicitBootPid = $boot.Id
        $handler = Wait-ForRegistration 'explicit startup' 32
    }
    if (!$handler) { throw 'No stock Shell association after waiting for automatic and explicit IDE startup' }
    $proof.handler = $handler
    if (!$handler.StartsWith('"' + $exe + '"', [System.StringComparison]::OrdinalIgnoreCase) -or $handler -notmatch '%1') {
        throw "Unexpected stock handler: $handler"
    }

    Initialize-Observation
    Get-OwnedIde | Stop-Process -Force -ErrorAction SilentlyContinue
    for ($attempt = 0; $attempt -lt 25 -and @(Get-OwnedIde).Count; $attempt++) { Start-Sleep -Milliseconds 350 }
    $proof.ownedProcessesBeforeShell = @(Get-OwnedIde).Count
    if ($proof.ownedProcessesBeforeShell -ne 0) { throw 'Expected the IDE to stop before cold Shell dispatch' }
    $primary = $null
    foreach ($case in $cases) {
        $proof.stage = $case.start + ' default Windows Shell dispatch'
        Write-Host $proof.stage
        $shell = [System.Diagnostics.ProcessStartInfo]::new($case.uri)
        $shell.UseShellExecute = $true
        $shell.WorkingDirectory = $scratch
        $launch = [System.Diagnostics.Process]::Start($shell)
        $case.shellAccepted = $true
        $case.shellProcessId = if ($launch) { $launch.Id } else { $null }
        $case.positionVisible = $false
        $case.confirmed = $false
        $case.getStartedClicked = $false
        $suffix = ':' + $case.line + ':' + $case.column
        $cursor = 'L[nm]\s*' + $case.line + '\s*,?\s*Col\s*' + $case.column + '\b'
        $deadline = (Get-Date).AddSeconds(70)
        while ((Get-Date) -lt $deadline) {
            if (!$case.receiver) {
                $receiver = Get-CimInstance Win32_Process -Filter "Name = 'Antigravity IDE.exe'" |
                    Where-Object { $_.ExecutablePath -eq $exe -and $_.CommandLine -and
                        $_.CommandLine.Contains('"' + $case.uri + '"', [StringComparison]::Ordinal) } | Select-Object -First 1
                if ($receiver) { $case.receiver = @{ pid = $receiver.ProcessId; arguments = $receiver.CommandLine } }
            }
            $windows = @(Get-NativeWindows)
            if ($windows.Count) { $case.lastWindows = $windows }
            $review = $windows | Where-Object {
                $labels = $_.labels -join ' '
                $labels.Contains($fixtureName + $suffix) -and $labels.Contains('Allow opening local paths without asking') -and
                    $labels -match 'external application wants to open|open this file or folder'
            } | Select-Object -First 1
            if (!$case.confirmed -and $review) {
                $case.review = $review
                $case.reviewCapture = Save-OwnedWindow $review ($case.start + '-review.png')
                if (Invoke-OwnedButton $review 'Yes') { $case.confirmed = $true }
                Start-Sleep -Milliseconds 750
                continue
            }

            if (!$case.confirmed) { Start-Sleep -Milliseconds 500; continue }
            $editor = $windows | Where-Object { $_.hwnd -and $_.pid -eq $case.review.pid -and
                ($_.title -match 'Antigravity|7812.txt' -or $_.labels -contains 'Get Started') } | Select-Object -First 1
            if (!$editor) { Start-Sleep -Milliseconds 500; continue }
            $capture = Save-OwnedWindow $editor ($case.start + '-checkpoint.png')
            if (!$capture) { Start-Sleep -Milliseconds 500; continue }
            $spoken = ((& $script:ocr (Join-Path $evidence $capture.file) stdout --psm 11 2>$null) -join ' ').Trim()
            $case.lastOcr = $spoken
            $labels = $editor.labels -join ' '
            $welcome = $spoken -match 'Welcome to Antigravity IDE' -and $spoken -match 'Get Started'
            if ($case.start -eq 'cold' -and !$case.getStartedClicked -and ($welcome -or
                ($labels -match 'Welcome to Antigravity IDE' -and $editor.labels -contains 'Get Started'))) {
                $case.welcomeCapture = Save-OwnedWindow $editor 'cold-welcome.png'
                $case.getStartedClicked = Invoke-OwnedButton $editor 'Get Started'
                if (!$case.getStartedClicked -and $welcome) { $case.getStartedClicked = Invoke-OwnedVisibleWelcome $editor $capture }
                Start-Sleep -Milliseconds 750
                continue
            }
            if ($spoken.Contains($case.marker) -and $spoken -match 'Restricted Mode' -and
                ($spoken -match $cursor -or $labels -match ('Line ' + $case.line + ', Column ' + $case.column + '\b'))) {
                $case.positionVisible = $true
                $case.editor = $editor
                $case.editorScreenshot = $case.start + '-editor.png'
                Copy-Item -LiteralPath (Join-Path $evidence $capture.file) -Destination (Join-Path $evidence $case.editorScreenshot)
                $case.editorScreenshotSha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $evidence $case.editorScreenshot)).Hash.ToLowerInvariant()
                Write-Host "Visible editor cursor $($case.line):$($case.column)"
                break
            }
            Start-Sleep -Milliseconds 700
        }
        if (!$case.confirmed) { throw "The exact $($case.start) one-time file review could not be confirmed" }
        if (!$case.positionVisible) { throw "The exact $($case.start) editor position was not visible" }
        if ($case.start -eq 'cold') {
            if (!$case.receiver -or $case.receiver.pid -ne $case.editor.pid) { throw 'The cold exact URI receiver did not own the editor' }
            $primary = $case.editor.pid
        } elseif ($primary -ne $case.editor.pid) { throw 'The warm link did not return to the existing IDE process' }
    }
    $proof.fixtureUnchanged = (Get-FileHash -Algorithm SHA256 -LiteralPath $fixture).Hash -ceq $fixtureHash
    if (!$proof.fixtureUnchanged) { throw 'The synthetic fixture changed' }
    $proof.stage = 'complete'

} catch {
    $proof.failure = $_.Exception.Message
    throw
} finally {
    $ideLogs = @($profile, (Join-Path $env:APPDATA 'Antigravity IDE')) | Where-Object { Test-Path -LiteralPath $_ } |
        ForEach-Object { Get-ChildItem -LiteralPath $_ -Filter main.log -Recurse -File -ErrorAction SilentlyContinue } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 4
    foreach ($log in $ideLogs) {
        $logged = Select-String -LiteralPath $log.FullName -Pattern 'handleProtocolUrl|resolveInitialProtocolUrls|ElectronURLListener|uncaught exception'
        foreach ($match in $logged | Select-Object -First 12) {
            $proof.stockLogLines = @($proof.stockLogLines) + $match.Line.Substring(0, [Math]::Min(500, $match.Line.Length))
        }
    }
    $proof | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $evidence 'proof.json') -Encoding utf8
    Get-OwnedIde | Stop-Process -Force -ErrorAction SilentlyContinue
}
