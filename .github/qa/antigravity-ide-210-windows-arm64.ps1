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
using System.Text;
public class AntigravityWindow {
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll", SetLastError=true)] public static extern IntPtr SendMessageTimeoutW(IntPtr window,
      uint message, UIntPtr wParam, IntPtr lParam, uint flags, uint timeout, out UIntPtr result);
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

function Invoke-ExactFileReview($window, $case, [string]$expectedHash) {
    $handle = Get-OwnedHandle $window
    if ($handle -eq [IntPtr]::Zero) { return @{ reason = 'Dialog handle is no longer owned by the verified IDE process' } }
    if ($case.start -eq 'cold' -and (!$case.receiver -or $case.receiver.pid -ne $window.pid)) {
        return @{ reason = 'Exact cold URI receiver has not been identified as the dialog owner' }
    }
    if ($case.start -eq 'warm' -and $window.pid -ne $primary) {
        return @{ reason = 'Warm dialog does not belong to the verified cold editor process' }
    }
    $prefix = 'antigravity-ide://file/'
    $target = $fixture + ':' + $case.line + ':' + $case.column
    if (!$case.uri.StartsWith($prefix, [StringComparison]::Ordinal)) { return @{ reason = 'Unexpected file URI prefix' } }
    $fromUri = [Uri]::UnescapeDataString($case.uri.Substring($prefix.Length)).Replace('/', '\')
    $file = Get-Item -LiteralPath $fixture
    if ($fromUri -cne $target -or $file.DirectoryName -ne $scratch -or
        ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -Algorithm SHA256 -LiteralPath $fixture).Hash -cne $expectedHash) {
        return @{ reason = 'Exact published URI does not resolve to the unchanged synthetic file' }
    }

    $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    if ($root.Current.ProcessId -ne $window.pid -or $root.Current.IsOffscreen -or $root.Current.Name -cne 'Antigravity IDE') {
        return @{ reason = 'Live UI Automation root no longer identifies the owned Antigravity IDE dialog' }
    }
    $nodes = @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants,
        [System.Windows.Automation.Condition]::TrueCondition) | Where-Object {
            $_.Current.ProcessId -eq $window.pid -and !$_.Current.IsOffscreen
        })
    $expected = "An external application wants to open '$target' in Antigravity IDE. Do you want to open this file or folder?"
    $messages = @($nodes | Where-Object { ([string]$_.Current.Name -replace '\s+', ' ').Trim() -ceq $expected })
    $buttons = @($nodes | Where-Object { $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button -and
        $_.Current.IsEnabled })
    $yes = @($buttons | Where-Object { $_.Current.Name -ceq 'Yes' })
    $no = @($buttons | Where-Object { $_.Current.Name -ceq 'No' })
    $persistent = @($nodes | Where-Object { $_.Current.Name -ceq 'Allow opening local paths without asking' })
    if ($messages.Count -ne 1 -or $yes.Count -ne 1 -or $no.Count -ne 1 -or $persistent.Count -ne 1) {
        return @{ reason = "Expected file-review controls were not unique. Message=$($messages.Count), Yes=$($yes.Count), No=$($no.Count), preference=$($persistent.Count)" }
    }
    $toggle = $null
    if (!$persistent[0].TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle) -or
        $toggle.Current.ToggleState -ne [System.Windows.Automation.ToggleState]::Off) {
        return @{ reason = 'Permanent confirmation preference could not be verified as unchecked' }
    }

    $foreground = [AntigravityWindow]::GetForegroundWindow() -eq $handle
    $invoke = $null
    if ($yes[0].TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        $invoke.Invoke()
        return @{ method = 'UI Automation InvokePattern'; attempted = $true; delivered = $true; foreground = $foreground; permanentPreference = 'Off' }
    }

    [IntPtr] $button = [int64] $yes[0].Current.NativeWindowHandle
    [uint32] $buttonPid = 0
    $dialogClass = [Text.StringBuilder]::new(64)
    $buttonClass = [Text.StringBuilder]::new(64)
    if ($button -eq [IntPtr]::Zero -or $button -eq $handle -or
        ![AntigravityWindow]::GetWindowThreadProcessId($button, [ref]$buttonPid) -or $buttonPid -ne $window.pid -or
        [AntigravityWindow]::GetAncestor($button, 2) -ne $handle -or
        ![AntigravityWindow]::GetClassName($handle, $dialogClass, $dialogClass.Capacity) -or $dialogClass.ToString() -cne '#32770' -or
        ![AntigravityWindow]::GetClassName($button, $buttonClass, $buttonClass.Capacity) -or $buttonClass.ToString() -ne 'Button' -or
        ![AntigravityWindow]::IsWindowEnabled($button) -or ![AntigravityWindow]::IsWindowVisible($button) -or
        (Get-OwnedHandle $window) -ne $handle) {
        return @{ reason = "Yes lacks InvokePattern and could not be verified as a native Button child of the owned dialog. Button HWND=$button; button PID=$buttonPid; classes=$dialogClass/$buttonClass" }
    }
    [UIntPtr] $reply = [UIntPtr]::Zero
    $sent = [AntigravityWindow]::SendMessageTimeoutW($button, 0x00F5, [UIntPtr]::Zero, [IntPtr]::Zero, 2, 2000, [ref]$reply)
    $errorCode = if ($sent -eq [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::GetLastWin32Error() } else { 0 }
    return @{ method = 'Win32 BM_CLICK on UIA-identified Yes'; attempted = $true; delivered = $sent -ne [IntPtr]::Zero
        foreground = $foreground; buttonHwnd = $button.ToInt64(); permanentPreference = 'Off'; win32Error = $errorCode }
}

function Invoke-OwnedEditorWelcome($window, $case) {
    $handle = Get-OwnedHandle $window
    if ($handle -eq [IntPtr]::Zero -or $window.pid -ne $case.review.pid -or !$case.confirmed -or
        !$case.editorAccessibility -or $case.start -ne 'cold') {
        return @{ reason = 'Welcome is not owned by the confirmed cold restricted editor at the exact file and cursor' }
    }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
    $condition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, 'Get Started')
    $controls = @($root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $condition) |
        Where-Object {
            $_.Current.Name -ceq 'Get Started' -and $_.Current.ProcessId -eq $window.pid -and
            $_.Current.IsEnabled -and !$_.Current.IsOffscreen -and
            $_.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button
        })
    if ($controls.Count -ne 1) {
        return @{ reason = "Expected one enabled Get Started button, found $($controls.Count)" }
    }
    $button = $controls[0]
    $invoke = $null
    if ($button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
        $invoke.Invoke()
        return @{ method = 'UI Automation InvokePattern on Get Started'; clicked = $true }
    }

    if ([AntigravityWindow]::GetForegroundWindow() -ne $handle) {
        [void][AntigravityWindow]::SetForegroundWindow($handle)
    }
    if ([AntigravityWindow]::GetForegroundWindow() -ne $handle) {
        return @{ reason = 'Get Started lacks InvokePattern and the owned editor could not take foreground' }
    }
    try { $point = $button.GetClickablePoint() }
    catch { return @{ reason = 'UI Automation could not provide a clickable point for Get Started' } }
    $x = [int][Math]::Round($point.X)
    $y = [int][Math]::Round($point.Y)
    $hit = [System.Windows.Automation.AutomationElement]::FromPoint([System.Windows.Point]::new($x, $y))
    if (!$hit -or !$hit.Equals($button) -or (Get-OwnedHandle $window) -ne $handle -or
        [AntigravityWindow]::GetForegroundWindow() -ne $handle) {
        return @{ reason = 'Hit-testing Get Started did not return the same button in the owned foreground editor' }
    }
    if (![AntigravityWindow]::SetCursorPos($x, $y) -or [AntigravityWindow]::GetForegroundWindow() -ne $handle) {
        return @{ reason = 'The pointer could not reach the checked Get Started button in the foreground editor' }
    }
    [AntigravityWindow]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
    [AntigravityWindow]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
    return @{ method = 'Pointer on foreground UI Automation hit-tested Get Started'; clicked = $true }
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
                $decision = Invoke-ExactFileReview $review $case $fixtureHash
                if ($decision.reason -and $decision.reason -notin $case.confirmationRejections) {
                    $case.confirmationRejections = @($case.confirmationRejections | Where-Object { $_ }) + $decision.reason
                    Write-Host "Review guard: $($decision.reason)"
                }
                if ($decision.attempted) {
                    $case.confirmation = $decision
                    Write-Host "One-time Yes: $($decision.method), delivered=$($decision.delivered)"
                    if (!$decision.delivered) { throw 'A single attempt to confirm the owned exact fixture failed' }
                    $case.confirmed = $true
                }
                Start-Sleep -Milliseconds 750
                continue
            }

            if (!$case.confirmed) { Start-Sleep -Milliseconds 500; continue }
            $editor = $windows | Where-Object { $_.hwnd -and $_.pid -eq $case.review.pid -and
                ($_.title -match 'Antigravity|7812.txt' -or $_.labels -contains 'Get Started') } | Select-Object -First 1
            if (!$editor) { Start-Sleep -Milliseconds 500; continue }
            $cursorLabel = "Ln $($case.line), Col $($case.column)"
            $labels = $editor.labels -join ' '
            if ($editor.labels -ccontains $fixture -and $editor.labels -ccontains $cursorLabel -and
                $labels -match 'Restricted Mode is intended for safe code browsing') {
                $case.editorAccessibility = @{
                    pid = $editor.pid; hwnd = $editor.hwnd; path = $fixture; position = $cursorLabel
                    restrictedMode = $true; welcomeInTree = $editor.labels -ccontains 'Welcome to Antigravity IDE'
                }
            }
            $capture = Save-OwnedWindow $editor ($case.start + '-checkpoint.png')
            if (!$capture) { Start-Sleep -Milliseconds 500; continue }
            $spoken = ((& $script:ocr (Join-Path $evidence $capture.file) stdout --psm 11 2>$null) -join ' ').Trim()
            $case.lastOcr = $spoken
            if (!$case.getStartedClicked -and $case.editorAccessibility.welcomeInTree -and
                $editor.labels -ccontains 'Get Started' -and $case.start -eq 'cold') {
                $case.welcomeCapture = Save-OwnedWindow $editor 'cold-welcome.png'
                $result = Invoke-OwnedEditorWelcome $editor $case
                if ($result.clicked) {
                    $case.getStartedClicked = $true
                    $case.welcomeInteraction = $result.method
                    Write-Host $result.method
                } elseif ($result.reason -and $result.reason -notin $case.welcomeRejections) {
                    $case.welcomeRejections = @($case.welcomeRejections | Where-Object { $_ }) + $result.reason
                    Write-Host "Welcome guard: $($result.reason)"
                }
                Start-Sleep -Milliseconds 750
                continue
            }
            if ($spoken.Contains($case.marker) -and $spoken -match 'Restricted Mode' -and
                ($spoken -match $cursor -or $case.editorAccessibility.position -ceq $cursorLabel -or
                    $labels -match ('Line ' + $case.line + ', Column ' + $case.column + '\b'))) {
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
    if ($fixtureHash -and (Test-Path -LiteralPath $fixture)) {
        $proof.fixtureUnchanged = (Get-FileHash -Algorithm SHA256 -LiteralPath $fixture).Hash -ceq $fixtureHash
    }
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
