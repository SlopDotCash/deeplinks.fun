$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'zcode-windows-arm64-412-editor'
$install = Join-Path $scratch 'installed'
$evidence = Join-Path $scratch 'evidence'
$installer = Join-Path $scratch 'ZCode-4.1.2-win-arm64.exe'
$workspaceName = 'ZCodeFirst412'
$workspace = Join-Path $env:RUNNER_TEMP $workspaceName
$warmWorkspaceName = 'ZCodeWarm412'
$warmWorkspace = Join-Path $env:RUNNER_TEMP $warmWorkspaceName
$binary = $null
New-Item -ItemType Directory -Path $evidence, $workspace, $warmWorkspace -Force | Out-Null
$record = [ordered]@{
  stage = 'preflight'
  os = (Get-CimInstance Win32_OperatingSystem).Caption
  hostArchitecture = (Get-CimInstance Win32_ComputerSystem).SystemType
  defaultFreshVMProfile = $true
  ordinaryLaunchArguments = @()
  signedIn = $false
  credentialsEntered = $false
  promptSubmitted = $false
  editorSelected = $false
  optionalSteps = @()
  sdkVersion = '0.1.97'
  sdkSha256 = '2ed7644c130453bb279ac896da352af517da090eb37e92af868b74fbb0a74058'
  captureBounds = [ordered]@{}
  confirmedFolderOpen = $false
  stockWarmDispatch = $false
  reviewAccessibility = $false
}
Add-Type -AssemblyName WindowsBase, UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class ZCodeShellQA {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ShellInfo {
        public uint size;
        public uint mask;
        public IntPtr owner;
        public string verb;
        public string file;
        public string parameters;
        public string directory;
        public int show;
        public IntPtr instance;
        public IntPtr idList;
        public string className;
        public IntPtr classKey;
        public uint hotkey;
        public IntPtr iconOrMonitor;
        public IntPtr process;
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool ShellExecuteExW(ref ShellInfo info);
    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern uint GetProcessId(IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool QueryFullProcessImageNameW(IntPtr process, uint flags, StringBuilder filename, ref int size);
    public static IntPtr Open(string url) {
        var info = new ShellInfo {
            size = (uint)Marshal.SizeOf<ShellInfo>(), mask = 0x40 | 0x100,
            file = url, verb = "open", show = 1
        };
        if (!ShellExecuteExW(ref info)) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        return info.process;
    }
    public static string ReadImageName(IntPtr process) {
        var name = new StringBuilder(32768);
        int size = name.Capacity;
        return QueryFullProcessImageNameW(process, 0, name, ref size) ? name.ToString() : null;
    }
}
'@

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class ZCodeQAWnd {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  private delegate bool EnumWindowsCallback(IntPtr window, IntPtr data);

  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsCallback callback, IntPtr data);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr dc, uint flags);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr window, StringBuilder text, int size);

  public static string Caption(IntPtr window) {
    var text = new StringBuilder(512);
    GetWindowText(window, text, text.Capacity);
    return text.ToString();
  }

  public static string WindowClass(IntPtr window) {
    var text = new StringBuilder(256);
    GetClassName(window, text, text.Capacity);
    return text.ToString();
  }

  public static bool IsOwnedBy(IntPtr window, IntPtr owner, uint expectedPid) {
    if (window == IntPtr.Zero || !IsWindowVisible(window)) return false;
    uint processId;
    GetWindowThreadProcessId(window, out processId);
    if (processId != expectedPid) return false;
    for (int depth = 0; window != IntPtr.Zero && depth < 8; depth++) {
      if (window == owner) return true;
      window = GetWindow(window, 4); // GW_OWNER, not the next unrelated window.
    }
    return false;
  }

  public static IntPtr FindReview(IntPtr owner, uint expectedPid) {
    IntPtr result = IntPtr.Zero;
    EnumWindows((window, data) => {
      if (window == owner || WindowClass(window) != "#32770" ||
          Caption(window) != "Open external ZCode link?" ||
          !IsOwnedBy(window, owner, expectedPid)) return true;
      result = window;
      return false;
    }, IntPtr.Zero);
    return result;
  }
}
'@

function Save-CompositedWindow([IntPtr]$Handle, [IntPtr]$Owner, [uint32]$ProcessId, [string]$Filename, [switch]$ClipToScreen) {
  if (![ZCodeQAWnd]::IsOwnedBy($Handle, $Owner, $ProcessId)) { return $false }
  $bounds = New-Object ZCodeQAWnd+Rect
  if (![ZCodeQAWnd]::GetWindowRect($Handle, [ref]$bounds)) { return $false }
  $original = [Drawing.Rectangle]::FromLTRB($bounds.Left, $bounds.Top, $bounds.Right, $bounds.Bottom)
  $screen = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $visible = if ($ClipToScreen) { [Drawing.Rectangle]::Intersect($screen, $original) } else { $original }
  $foreground = [ZCodeQAWnd]::GetForegroundWindow()
  $foregroundOwned = [ZCodeQAWnd]::IsOwnedBy($foreground, $Owner, $ProcessId)
  $screenCapture = $foregroundOwned -and $screen.Contains($visible) -and
    $visible.Width -ge 45 -and $visible.Height -ge 35 -and $visible.Width -le 3840 -and $visible.Height -le 2160
  $area = if ($screenCapture) { $visible } else { $original }
  $record.captureContext = [ordered]@{ foregroundOwned = $foregroundOwned; window = $original.ToString(); screen = $screen.ToString() }
  if ($area.Width -lt 45 -or $area.Height -lt 35 -or $area.Width -gt 3840 -or $area.Height -gt 2160) { return $false }
  $bitmap = New-Object Drawing.Bitmap($area.Width, $area.Height)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    if ($screenCapture) {
      $graphics.CopyFromScreen($area.Left, $area.Top, 0, 0, $bitmap.Size)
    } else {
      $dc = $graphics.GetHdc()
      try { $rendered = [ZCodeQAWnd]::PrintWindow($Handle, $dc, 2) }
      finally { $graphics.ReleaseHdc($dc) }
      if (!$rendered) { return $false }
      $colors = New-Object 'System.Collections.Generic.HashSet[int]'
      for ($x = 10; $x -lt $bitmap.Width; $x += [Math]::Max(8, [int]($bitmap.Width / 24))) {
        for ($y = 10; $y -lt $bitmap.Height; $y += [Math]::Max(8, [int]($bitmap.Height / 20))) {
          [void]$colors.Add($bitmap.GetPixel($x, $y).ToArgb())
        }
      }
      if ($colors.Count -lt 5 -or ![ZCodeQAWnd]::IsOwnedBy($Handle, $Owner, $ProcessId)) { return $false }
    }
    $bitmap.Save((Join-Path $evidence $Filename), [Drawing.Imaging.ImageFormat]::Png)
    $record.captureBounds[$Filename] = [ordered]@{ left = $area.Left; top = $area.Top; width = $area.Width;
      height = $area.Height; clipped = ($area -ne $original); method = $(if ($screenCapture) { 'composited screen' } else { 'owned PrintWindow' }) }
    return $true
  } catch {
    $record.captureError = $_.Exception.Message
    return $false
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}


function Read-PeMachine([string]$Path) {
  $stream = [IO.File]::OpenRead($Path)
  $reader = [IO.BinaryReader]::new($stream)
  try {
    if ($reader.ReadUInt16() -ne 0x5a4d) { throw 'The executable has no MZ header.' }
    $stream.Position = 0x3c
    $stream.Position = $reader.ReadUInt32()
    if ($reader.ReadUInt32() -ne 0x00004550) { throw 'The executable has no PE header.' }
    return ('0x{0:X4}' -f $reader.ReadUInt16())
  } finally { $reader.Dispose() }
}

function Get-OwnedProcesses {
  if (!$binary) { return }
  Get-Process -Name $binary.BaseName -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -ieq $binary.FullName }
}

function Get-ProtocolCommand {
  $key = 'Registry::HKEY_CLASSES_ROOT\zcode\shell\open\command'
  if (Test-Path -LiteralPath $key) { return (Get-Item -LiteralPath $key).GetValue('') }
}

function Get-NativeWindows {
  $ui = [System.Windows.Automation.AutomationElement]::RootElement
  foreach ($app in @(Get-OwnedProcesses)) {
    try {
      $pidFilter = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $app.Id)
      foreach ($window in $ui.FindAll([System.Windows.Automation.TreeScope]::Children, $pidFilter)) {
        $current = $window.Current
        if ($current.IsOffscreen -or $current.NativeWindowHandle -eq 0 -or
            $current.BoundingRectangle.Width -lt 50 -or $current.BoundingRectangle.Height -lt 40) { continue }
        $labels = @($current.Name)
        $signinHit = $false
        $projectSidebar = $false
        $projectSelector = $false
        $warmProjectSidebar = $false
        $warmProjectSelector = $false
        $workspaceSelectorLabels = @()
        $emptyComposer = $false
        $children = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants,
          [System.Windows.Automation.Condition]::TrueCondition)
        for ($i = 0; $i -lt [Math]::Min($children.Count, 600); $i++) {
          try {
            $child = $children.Item($i)
            $data = $child.Current
            if ($data.IsOffscreen) { continue }
            $windowBox = $current.BoundingRectangle
            $childBox = $data.BoundingRectangle
            $relativeLeft = ($childBox.Left - $windowBox.Left) / $windowBox.Width
            if ($data.Name -ceq $workspaceName -or $data.Name -ceq $workspace) {
              if ($relativeLeft -ge 0 -and $relativeLeft -lt 0.27) { $projectSidebar = $true }
              elseif ($relativeLeft -ge 0.27 -and $relativeLeft -lt 0.82) { $projectSelector = $true }
            }
            if ($data.Name -ceq $warmWorkspaceName -or $data.Name -ceq $warmWorkspace) {
              if ($relativeLeft -ge 0 -and $relativeLeft -lt 0.27) { $warmProjectSidebar = $true }
              elseif ($relativeLeft -ge 0.27 -and $relativeLeft -lt 0.82) { $warmProjectSelector = $true }
            }
            if ($relativeLeft -ge 0.27 -and $relativeLeft -lt 0.82 -and
                $data.Name -cin @('Choose workspace','Select project',$workspaceName,$workspace,$warmWorkspaceName,$warmWorkspace)) {
              $workspaceSelectorLabels += $data.Name
            }
            if (!$emptyComposer -and $relativeLeft -gt 0.25 -and $childBox.Width -gt 160 -and
                $data.ControlType -eq [System.Windows.Automation.ControlType]::Edit) {
              $value = $null
              $text = $null
              if ($child.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
                if ([string]::IsNullOrWhiteSpace($value.Current.Value)) { $emptyComposer = $true }
              } elseif ($child.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$text)) {
                if ([string]::IsNullOrWhiteSpace($text.DocumentRange.GetText(32))) { $emptyComposer = $true }
              }
            }
            if (!$data.Name) { continue }
            $labels += $data.Name
            if ($data.Name -match '(?i)^(log\s*in|sign\s*in) (with|via) (the )?browser$|^use api key$' -and $data.IsEnabled) {
              $point = New-Object System.Windows.Point
              if ($child.TryGetClickablePoint([ref]$point)) {
                $hit = [System.Windows.Automation.AutomationElement]::FromPoint($point)
                $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
                $target = $child.GetRuntimeId() -join '.'
                for ($depth = 0; $hit -and $depth -lt 6; $depth++) {
                  if (($hit.GetRuntimeId() -join '.') -eq $target) { $signinHit = $true; break }
                  $hit = $walker.GetParent($hit)
                }
              }
            }
          } catch {}
        }
        [ordered]@{
          pid = $app.Id
          handle = $current.NativeWindowHandle
          title = $current.Name
          labels = @($labels | Where-Object { $_ } | Select-Object -Unique)
          loginControlHitTest = $signinHit
          projectSidebar = $projectSidebar
          projectSelector = $projectSelector
          warmProjectSidebar = $warmProjectSidebar
          warmProjectSelector = $warmProjectSelector
          workspaceSelectorLabels = @($workspaceSelectorLabels | Select-Object -Unique)
          emptyComposer = $emptyComposer
        }
      }
    } catch {}
  }
}

function Save-Checkpoint([string]$Stage, $Window) {
  $record.stage = $Stage
  if ($Window) {
    $record.lastVisibleLabels = @($Window.labels | Select-Object -First 35)
  }
  $record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $evidence 'proof.json') -Encoding UTF8
  $annotation = [ordered]@{ stage = $Stage; pid = $Window.pid; labels = $record.lastVisibleLabels; editorSelected = $record.editorSelected }
  Write-Host ('::notice title=ZCode Windows 4.1.2::' + (($annotation | ConvertTo-Json -Depth 4 -Compress).Replace('%','%25')))
}

function Invoke-OwnedLabel([IntPtr]$Handle, [IntPtr]$Owner, [uint32]$OwnerPid, [string]$Name) {
  if ($Name -cnotin @('Open folder','Cancel','Use API key','Skip for now','Exit onboarding')) { throw 'Unexpected local control' }
  if (![ZCodeQAWnd]::IsOwnedBy($Handle, $Owner, $OwnerPid)) { return $false }
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($Handle)
  $filter = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::NameProperty, $Name)
  $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $filter)
  $matches = @()
  foreach ($node in $nodes) {
    $data = $node.Current
    if ($data.Name -cne $Name -or $data.ProcessId -ne $OwnerPid -or $data.IsOffscreen -or !$data.IsEnabled -or
        $data.ControlType.ProgrammaticName -cnotin @('ControlType.Button','ControlType.Hyperlink')) { continue }
    $invocation = $null
    if ($node.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invocation)) {
      $matches += $invocation
    }
  }
  if ($matches.Count -ne 1 -or ![ZCodeQAWnd]::IsOwnedBy($Handle, $Owner, $OwnerPid)) { return $false }
  $matches[0].Invoke()
  return $true
}

function Pixel-Lightness($Bitmap, [int]$X, [int]$Y) {
  $pixel = $Bitmap.GetPixel($X, $Y)
  return ($pixel.R + $pixel.G + $pixel.B) / 3.0
}

function Test-StockCloseGlyph([string]$Filename, [int]$X, [int]$Y) {
  $image = [Drawing.Bitmap]::new($Filename)
  try {
    if ($X -lt 12 -or $Y -lt 12 -or $X -ge ($image.Width - 12) -or $Y -ge ($image.Height - 12)) { return $false }
    for ($dy = -2; $dy -le 2; $dy++) {
      for ($dx = -2; $dx -le 2; $dx++) {
        $cx = $X + $dx
        $cy = $Y + $dy
        if ((Pixel-Lightness $image $cx $cy) -lt 90) { continue }
        foreach ($step in @(2, 3, 4)) {
          $arms = @(
            (Pixel-Lightness $image ($cx - $step) ($cy - $step)),
            (Pixel-Lightness $image ($cx + $step) ($cy - $step)),
            (Pixel-Lightness $image ($cx - $step) ($cy + $step)),
            (Pixel-Lightness $image ($cx + $step) ($cy + $step))
          )
          $dark = @(
            (Pixel-Lightness $image ($cx - 6) $cy),
            (Pixel-Lightness $image ($cx + 6) $cy),
            (Pixel-Lightness $image $cx ($cy - 6)),
            (Pixel-Lightness $image $cx ($cy + 6))
          )
          if (@($arms | Where-Object { $_ -ge 46 }).Count -eq 4 -and
              @($dark | Where-Object { $_ -lt 60 }).Count -eq 4) { return $true }
        }
      }
    }
    return $false
  } finally {
    $image.Dispose()
  }
}

$promoSubtitle = 'Bring ideas to life with smoother design, development, and collaboration across tasks.'

function Dismiss-StockPromo($Window) {
  if ($Window.title -ne 'ZCode' -or $Window.labels -notcontains 'Introducing' -or
      $Window.labels -notcontains $promoSubtitle -or $Window.labels -notcontains 'Get started' -or
      $Window.labels -notcontains 'Close') { return $false }
  $record.promoDismissalGate = 'Exact artwork-independent promo copy matched'
  $handle = [IntPtr]$Window.handle
  $bounds = New-Object ZCodeQAWnd+Rect
  if (![ZCodeQAWnd]::GetWindowRect($handle, [ref]$bounds)) { return $false }
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
  if ($root.Current.ProcessId -ne $Window.pid) { return $false }
  $capture = 'promo-before-dismissal.png'
  if (![ZCodeQAWnd]::IsOwnedBy([ZCodeQAWnd]::GetForegroundWindow(), $handle, $Window.pid)) {
    [void][ZCodeQAWnd]::SetForegroundWindow($handle)
    Start-Sleep -Milliseconds 300
  }
  if (!(Save-CompositedWindow $handle $handle $Window.pid $capture)) { return $false }
  $record.promoDismissalGate = 'Native promo image captured'
  $closeName = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::NameProperty, 'Close')
  $buttons = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $closeName)
  $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
  for ($i = 0; $i -lt $buttons.Count; $i++) {
    $button = $buttons.Item($i)
    $properties = $button.Current
    if ($properties.IsOffscreen -or !$properties.IsEnabled -or
        $properties.ControlType.ProgrammaticName -ne 'ControlType.Button') { continue }
    $rect = $properties.BoundingRectangle
    $x = [int][Math]::Round($rect.Left + $rect.Width / 2 - $bounds.Left)
    $y = [int][Math]::Round($rect.Top + $rect.Height / 2 - $bounds.Top)
    $relativeX = $x / ($bounds.Right - $bounds.Left)
    $relativeY = $y / ($bounds.Bottom - $bounds.Top)
    # The promo-close button sits inside its centered card. Window close is in the frame's far right.
    if ($relativeX -lt 0.59 -or $relativeX -gt 0.84 -or $relativeY -lt 0.085 -or $relativeY -gt 0.22 -or
        $rect.Width -lt 14 -or $rect.Width -gt 50 -or $rect.Height -lt 14 -or $rect.Height -gt 50) { continue }
    $record.promoDismissalGate = 'Owned accessible Close lies within modal bounds'
    $point = New-Object System.Windows.Point
    if (!$button.TryGetClickablePoint([ref]$point)) { continue }
    $hit = [System.Windows.Automation.AutomationElement]::FromPoint($point)
    $controlId = $button.GetRuntimeId() -join '.'
    $match = $false
    for ($depth = 0; $hit -and $depth -lt 6; $depth++) {
      if (($hit.GetRuntimeId() -join '.') -eq $controlId) { $match = $true; break }
      $hit = $walker.GetParent($hit)
    }
    if (!$match) { continue }
    $record.promoDismissalGate = 'Modal Close passed native hit test'
    $saved = $record.captureBounds[$capture]
    $imageX = $x + $bounds.Left - $saved.left
    $imageY = $y + $bounds.Top - $saved.top
    if (!(Test-StockCloseGlyph (Join-Path $evidence $capture) $imageX $imageY)) {
      $record.promoGlyphChecked = $false
      return $false
    }
    $record.promoGlyphChecked = $true
    $record.promoDismissalGate = 'Owned hit-tested Close verified by native screenshot glyph'
    $record.promoControl = [ordered]@{ name = $properties.Name; pid = $Window.pid; x = $x; y = $y; hitTest = $true }
    $invoke = $null
    if (!$button.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) { return $false }
    $invoke.Invoke()
    return $true
  }
  return $false
}


function Invoke-SecondWorkspace($Before) {
  $record.stage = 'prepare distinct second workspace in the running editor'
  if (!$Before.emptyComposer -or $Before.warmProjectSidebar -or $Before.warmProjectSelector -or
      ($Before.labels -ccontains $warmWorkspaceName)) {
    throw 'The second workspace must be absent from the empty baseline editor.'
  }
  $record.warmBaseline = $Before
  $record.secondWorkspace = $warmWorkspace
  $owner = [IntPtr]$Before.handle
  $primaryPid = $Before.pid
  $warmLink = (& node $generator $warmWorkspace).Trim()
  if ($LASTEXITCODE -ne 0 -or !$warmLink -or $warmLink -ceq $record.url) { throw 'The SDK did not generate a distinct second URI.' }
  $record.secondUrl = $warmLink

  $record.secondCases = @()
  foreach ($choice in @('Cancel','Open folder')) {
    $choiceTag = if ($choice -ceq 'Cancel') { 'cancel' } else { 'approve' }
    $case = [ordered]@{ choice = $choice }
    $record.secondCases += $case
    $record.stage = "stock Shell dispatch of the exact second link for $choice"
    $relay = [ZCodeShellQA]::Open($warmLink)
    $case.stockShell = $true
    try {
      if ($relay -ne [IntPtr]::Zero) {
        $case.relayPid = [ZCodeShellQA]::GetProcessId($relay)
        $case.relayExecutable = [ZCodeShellQA]::ReadImageName($relay)
        if ($case.relayExecutable -and $case.relayExecutable -ine $binary.FullName) {
          throw 'The second Shell relay was not the installed signed app.'
        }
      }
      $waiting = [Diagnostics.Stopwatch]::StartNew()
      $review = $null
      do {
        if ($case.relayPid -and !$case.exactRelayArgv) {
          $relayProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($case.relayPid)" -ErrorAction SilentlyContinue
          if ($relayProcess.CommandLine) { $case.exactRelayArgv = $relayProcess.CommandLine.Contains($warmLink) }
        }
        $review = Get-NativeWindows | Where-Object {
          $_.pid -eq $primaryPid -and
          ($_.labels -join ' ') -match '(?i)Open (external ZCode link|this folder in ZCode)' -and
          ($_.labels -join ' ').Contains($warmWorkspace) -and $_.labels -contains 'Open folder' -and $_.labels -contains 'Cancel'
        } | Select-Object -First 1
        if (!$review) { Start-Sleep -Seconds 1 }
      } while (!$review -and $waiting.Elapsed.TotalSeconds -lt 35)
      if (!$review) { throw 'The existing signed process did not expose the exact second workspace review.' }
      $case.review = $review
      $modal = [ZCodeQAWnd]::FindReview($owner, $primaryPid)
      if ($modal -eq [IntPtr]::Zero) { $modal = [IntPtr]$review.handle }
      if (!(Save-CompositedWindow $modal $owner $primaryPid ("second-workspace-" + $choiceTag + "-review.png") -ClipToScreen)) {
        throw "The exact second review could not be captured before $choice."
      }
      $record.stage = "invoke $choice on the exact second scratch folder"
      if (!(Invoke-OwnedLabel $modal $owner $primaryPid $choice)) {
        throw "The exact second $choice control did not expose an owned InvokePattern."
      }
      $case.invoked = $true
      Save-Checkpoint "invoked $choice for exact second scratch workspace in existing signed app" $review
    } finally {
      if ($relay -ne [IntPtr]::Zero) { [void][ZCodeShellQA]::CloseHandle($relay) }
    }

    if ($choice -ceq 'Cancel') {
      $waiting = [Diagnostics.Stopwatch]::StartNew()
      $cancelled = $null
      do {
        $cancelled = Get-NativeWindows | Where-Object {
          $_.pid -eq $primaryPid -and $_.handle -eq $Before.handle -and
          $_.projectSidebar -and !$_.warmProjectSidebar -and $_.emptyComposer -and
          $_.labels -notcontains 'Open this folder in ZCode?' -and
          $_.labels -notcontains $warmWorkspaceName
        } | Select-Object -First 1
        if (!$cancelled) { Start-Sleep -Milliseconds 500 }
      } while (!$cancelled -and $waiting.Elapsed.TotalSeconds -lt 20)
      if (!$cancelled) { throw 'Cancel did not return to the empty editor with the second workspace absent.' }
      if (!(Save-CompositedWindow $owner $owner $primaryPid 'second-workspace-cancelled-editor.png' -ClipToScreen)) {
        throw 'The owned editor after cancellation could not be captured.'
      }
      $record.afterCancel = $cancelled
      Save-Checkpoint 'Cancel returned to the empty editor without registering the second folder' $cancelled
    }
  }
  $record.secondFolderApproved = $true

  $record.stage = 'observe second workspace in the signed empty editor'
  $waiting = [Diagnostics.Stopwatch]::StartNew()
  do {
    $after = Get-NativeWindows | Where-Object {
      $_.pid -eq $primaryPid -and $_.handle -eq $Before.handle
    } | Select-Object -First 1
    if ($after) {
      $record.warmAfter = $after
      if (@($after.labels | Where-Object { $_ -cin @('Accept terms','I agree','Agree and continue','Authorize','Grant access','Allow access') }).Count -or
          $after.loginControlHitTest) { throw 'The warm editor reached an account, authorization, terms, or permission screen.' }
      $registeredAndIdle = $after.warmProjectSidebar -and $after.projectSidebar -and $after.emptyComposer -and
        $after.labels -contains 'Projects' -and $after.labels -contains 'No tasks yet' -and
        ($after.labels -match '^No model available')
      if ($registeredAndIdle -and (!$record.warmFirstEditorCapture -or $after.warmProjectSelector)) {
        $editor = [IntPtr]$after.handle
        $record.warmFirstEditorCapture = Save-CompositedWindow $editor $owner $primaryPid 'second-workspace-first-editor.png' -ClipToScreen
      }
      if ($registeredAndIdle -and ($after.warmProjectSelector -or $waiting.Elapsed.TotalSeconds -ge 14)) { break }
    }
    Start-Sleep -Milliseconds 1000
  } while ($waiting.Elapsed.TotalSeconds -lt 35)
  if (!$after -or !$registeredAndIdle) { throw 'The exact second project and idle editor did not both appear.' }
  $record.warmObservationSeconds = [Math]::Round($waiting.Elapsed.TotalSeconds, 1)
  $record.warmEditorCapture = Save-CompositedWindow ([IntPtr]$after.handle) $owner $primaryPid 'second-workspace-editor.png' -ClipToScreen
  if (!$record.warmEditorCapture) { throw 'The signed warm editor could not be captured.' }
  Save-Checkpoint 'captured the same signed editor with both scratch projects and an empty composer' $after
  $record.result = 'The exact second scratch project appeared in the original signed app. The editor capture records its composer workspace state.'
}

try {
  if ($record.hostArchitecture -notmatch 'ARM64') { throw 'The hosted Windows system is not ARM64.' }
  if (Get-ProtocolCommand) { throw 'Fresh runner already has a zcode protocol assignment.' }
  foreach ($root in @($env:APPDATA, $env:LOCALAPPDATA, $env:USERPROFILE)) {
    if (Get-ChildItem -LiteralPath $root -Directory -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^.?zcode' }) {
      throw 'Fresh runner already has ZCode state.'
    }
  }
  if (@(Get-ChildItem -LiteralPath $workspace, $warmWorkspace -Force).Count -gt 0) { throw 'Requested fixtures are not empty.' }

  $record.stage = 'official installer'
  $base = 'https://cdn-zcode.z.ai/zcode/electron/releases/4.1.2/windows-arm64'
  $sha512 = 'kaAVbQNn/Q4tDCaqog5ks1LSadrLlCyEcL+UfQRbH4owqlyebvRp23X7snAt8y7WvQGvAx1AJGFkOedJ9DEh3Q=='
  $record.stableManifestUrl = 'https://zcode.z.ai/api/v1/releases/electron/manifest?platform=windows-aarch64&channel=1'
  $record.manifestUrl = "$base/latest.yml"
  $record.downloadUrl = "$base/ZCode-4.1.2-win-arm64.exe"
  $descriptor = Join-Path $scratch 'latest.yml'
  & node .github/qa/zcode-windows-download.mjs $scratch
  if ($LASTEXITCODE -ne 0) { throw 'The pinned vendor files could not be downloaded over verified HTTPS.' }
  $metadata = Get-Content -LiteralPath $descriptor -Raw
  $manifestInstaller = '(?m)^\s*-\s*url:\s*' + [regex]::Escape([IO.Path]::GetFileName($installer)) + '\s*$'
  if ($metadata -notmatch '(?m)^version:\s*4\.1\.2\s*$' -or
      $metadata -notmatch $manifestInstaller -or
      !$metadata.Contains($sha512)) { throw 'Vendor updater does not pin the documented 4.1.2 installer.' }
  $record.installerBytes = (Get-Item -LiteralPath $installer).Length
  $inputStream = [IO.File]::OpenRead($installer)
  $hash = [Security.Cryptography.SHA512]::Create()
  try { $record.installerSha512 = [Convert]::ToBase64String($hash.ComputeHash($inputStream)) }
  finally { $hash.Dispose(); $inputStream.Dispose() }
  if ($record.installerBytes -ne 229040920 -or $record.installerSha512 -cne $sha512) { throw 'Installer bytes did not match vendor metadata.' }
  $signature = Get-AuthenticodeSignature -LiteralPath $installer
  $record.authenticode = $signature.Status.ToString()
  $record.signer = $signature.SignerCertificate.Subject
  if ($signature.Status -ne 'Valid' -or $record.signer -notmatch '91110108MA01KP2T5U') { throw 'Installer is not authentically Zhipu-signed.' }
  $record.installerPeMachine = Read-PeMachine $installer
  Write-Host 'Verified exact official ZCode 4.1.2 ARM64 distribution installer and Zhipu Authenticode.'

  $record.stage = 'stock install'
  $setup = Start-Process -FilePath $installer -ArgumentList @('/S', "/D=$install") -PassThru
  if (!$setup.WaitForExit(110000) -or $setup.ExitCode -ne 0) { throw 'Stock installer did not finish successfully.' }
  $candidates = @($install, (Join-Path $env:LOCALAPPDATA 'Programs\ZCode'), (Join-Path $env:ProgramFiles 'ZCode'))
  $binary = $candidates | ForEach-Object {
    Get-ChildItem -LiteralPath $_ -Filter 'ZCode.exe' -File -ErrorAction SilentlyContinue
  } | Where-Object { $_.VersionInfo.ProductVersion -match '^4\.1\.2(\D|$)' } | Select-Object -First 1
  if (!$binary) { throw 'Installed ZCode 4.1.2 executable not found.' }
  $record.executable = $binary.FullName
  $record.appVersion = $binary.VersionInfo.ProductVersion
  $record.executablePeMachine = Read-PeMachine $binary.FullName
  if ($record.executablePeMachine -cne '0xAA64') { throw 'The installed ZCode process executable is not native ARM64.' }
  $signedExecutable = Get-AuthenticodeSignature -LiteralPath $binary.FullName
  $record.executableAuthenticode = $signedExecutable.Status.ToString()
  $record.executableSigner = $signedExecutable.SignerCertificate.Subject
  if ($signedExecutable.Status -ne 'Valid' -or $record.executableSigner -notmatch '91110108MA01KP2T5U') {
    throw 'The installed ZCode 4.1.2 executable is not authentically Zhipu-signed.'
  }
  foreach ($key in 'ZAI_API_KEY','ZHIPUAI_API_KEY','ANTHROPIC_API_KEY','OPENAI_API_KEY','GLM_API_KEY','AZURE_OPENAI_API_KEY') {
    Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue
  }

  $record.stage = 'ordinary startup'
  $env:ELECTRON_ENABLE_LOGGING = '1'
  $env:ELECTRON_LOG_FILE = Join-Path $scratch 'electron.log'
  $ordinary = @(Get-OwnedProcesses) | Select-Object -First 1
  $record.launchSource = 'stock installed executable, no arguments'
  if (!$ordinary) {
    $launch = @{
      FilePath = $binary.FullName
      WorkingDirectory = $binary.DirectoryName
      PassThru = $true
      RedirectStandardOutput = Join-Path $scratch 'ordinary-stdout.txt'
      RedirectStandardError = Join-Path $scratch 'ordinary-stderr.txt'
    }
    $ordinary = Start-Process @launch
  } else {
    $record.launchSource = 'stock installer started its ordinary executable'
  }
  $record.ordinaryPid = $ordinary.Id
  $clock = [Diagnostics.Stopwatch]::StartNew()
  $signin = $null
  $record.promoDismissed = $false
  $record.promoVisible = $false
  $windows = @()
  do {
    $windows = @(Get-NativeWindows)
    $signin = $windows | Where-Object { $_.loginControlHitTest } | Select-Object -First 1
    if ($signin) { break }
    $promo = $windows | Where-Object { $_.labels -contains 'Introducing' -and $_.labels -contains 'Get started' } | Select-Object -First 1
    if ($promo) {
      $record.promoVisible = $true
      if (!$record.promoDismissed) { $record.promoDismissed = Dismiss-StockPromo $promo }
    }
    $ordinary.Refresh()
    if ($ordinary.HasExited -and @(Get-OwnedProcesses).Count -eq 0) {
      $record.ordinaryExitCode = $ordinary.ExitCode
      $record.ordinaryExitHex = ('0x{0:X8}' -f $ordinary.ExitCode)
      break
    }
    Start-Sleep -Seconds 2
  } while ($clock.Elapsed.TotalSeconds -lt 70)
  $record.ordinaryWaitSeconds = [Math]::Round($clock.Elapsed.TotalSeconds, 1)
  $record.baselineWindows = $windows
  $record.registrationAfterFirstLaunch = Get-ProtocolCommand
  if (!$signin) {
    $record.result = 'The ordinary signed app never exposed a hit-tested sign-in window. The warm URI was not sent.'
    $lastWindow = $windows | Select-Object -First 1
    if ($lastWindow) { [void](Save-CompositedWindow ([IntPtr]$lastWindow.handle) ([IntPtr]$lastWindow.handle) $lastWindow.pid 'ordinary-startup-gate.png') }
    throw $record.result
  }
  $record.baselineScreenCapture = Save-CompositedWindow ([IntPtr]$signin.handle) ([IntPtr]$signin.handle) $signin.pid 'before-warm-screen.png'
  if (!$record.registrationAfterFirstLaunch -or !$record.registrationAfterFirstLaunch.Contains('%1') -or
      $record.registrationAfterFirstLaunch.IndexOf($binary.FullName, [StringComparison]::OrdinalIgnoreCase) -lt 0) {
    throw 'The first ordinary launch did not register the stock zcode protocol for this exact app.'
  }
  Write-Host 'Observed the hit-tested signed-out ZCode app before dispatch.'

  $record.stage = 'warm Shell handoff'
  $code = 'import {getAgentLink} from "agent-deeplinks"; const directory = process.argv[2]; const link = getAgentLink("zcode","desktop",{directory}); if (link !== "zcode://workspace/open?path=" + encodeURIComponent(directory) || new URL(link).searchParams.get("path") !== directory) process.exit(1); console.log(link);'
  $generator = Join-Path $scratch 'workspace-link.mjs'
  $code | Set-Content -LiteralPath $generator -Encoding UTF8
  $link = (& node $generator $workspace).Trim()
  if ($LASTEXITCODE -ne 0 -or !$link) { throw 'The library did not generate the exact requested workspace URI.' }
  $record.workspace = $workspace
  $record.url = $link
  $record.warmPrimaryPid = $signin.pid
  $handle = [ZCodeShellQA]::Open($link)
  $record.stockWarmDispatch = $true
  try {
    $relayPid = $null
    if ($handle -ne [IntPtr]::Zero) {
      $relayPid = [ZCodeShellQA]::GetProcessId($handle)
      $record.relayPid = $relayPid
      $record.relayExecutable = [ZCodeShellQA]::ReadImageName($handle)
      if ($record.relayExecutable -and $record.relayExecutable -ine $binary.FullName) {
        throw 'The Shell process was not the installed stock ZCode.'
      }
    }
    $clock.Restart()
    $reviewWindow = $null
    $windowsAfter = @()
    do {
      if ($relayPid -and !$record.exactRelayArgv) {
        $row = Get-CimInstance Win32_Process -Filter "ProcessId = $relayPid" -ErrorAction SilentlyContinue
        if ($row.CommandLine) { $record.exactRelayArgv = $row.CommandLine.Contains($link) }
      }
      $windowsAfter = @(Get-NativeWindows)
      $reviewWindow = $windowsAfter | Where-Object {
        ($_.labels -join ' ') -match '(?i)Open (external ZCode link|this folder in ZCode)' -and
        ($_.labels -join ' ').Contains($workspace) -and $_.labels -contains 'Open folder' -and $_.labels -contains 'Cancel'
      } | Select-Object -First 1
      if ($reviewWindow) {
        $record.reviewAccessibility = $true
        $owner = [IntPtr]$signin.handle
        $popup = [ZCodeQAWnd]::FindReview($owner, $signin.pid)
        if ($popup -ne [IntPtr]::Zero) {
          $record.nativeDialogHandle = $popup.ToInt64()
          $record.nativeDialogCaption = [ZCodeQAWnd]::Caption($popup)
          $record.nativeDialogClass = [ZCodeQAWnd]::WindowClass($popup)
          $record.reviewCapture = Save-CompositedWindow $popup $owner $signin.pid 'workspace-native-dialog.png'
          if ($record.reviewCapture) { $record.reviewCaptureKind = 'Exact owned Win32 dialog screen rectangle'; break }
        }
        $record.reviewCapture = Save-CompositedWindow $owner $owner $signin.pid 'workspace-composited-screen.png'
        if ($record.reviewCapture) { $record.reviewCaptureKind = 'Foreground-owned composited screen region'; break }
      }
      Start-Sleep -Seconds 2
    } while ($clock.Elapsed.TotalSeconds -lt 40)
    if ($handle -ne [IntPtr]::Zero) {
      [uint32]$exitCode = 0
      if ([ZCodeShellQA]::GetExitCodeProcess($handle, [ref]$exitCode)) { $record.relayExitCode = $exitCode }
    }
    $record.warmWaitSeconds = [Math]::Round($clock.Elapsed.TotalSeconds, 1)
    $record.windowsAfter = $windowsAfter
    if (!$reviewWindow) {
      $record.result = 'Warm Shell dispatch returned. Exact workspace confirmation was not observed.'
      $lastWindow = $windowsAfter | Select-Object -First 1
      if ($lastWindow) { [void](Save-CompositedWindow ([IntPtr]$lastWindow.handle) ([IntPtr]$signin.handle) $signin.pid 'after-warm-gate.png') }
      throw $record.result
    }
    Save-Checkpoint 'exact scratch folder review' $reviewWindow
    if (!$record.reviewCapture) { throw 'The native folder review was not captured before approval.' }
    $owner = [IntPtr]$signin.handle
    $reviewHandle = if ($record.nativeDialogHandle) { [IntPtr]$record.nativeDialogHandle } else { [IntPtr]$reviewWindow.handle }
    $record.stage = 'approve the witnessed scratch folder in the stock review'
    if (!(Invoke-OwnedLabel $reviewHandle $owner $signin.pid 'Open folder')) {
      throw 'The exact Open folder control did not expose an owned InvokePattern.'
    }
    $record.confirmedFolderOpen = $true
    Save-Checkpoint 'approved only the empty scratch folder' $reviewWindow

    $record.stage = 'observe optional signed-out setup and selected editor'
    $clock.Restart()
    $lastEditor = $null
    $seenSignIn = $false
    while ($clock.Elapsed.TotalSeconds -lt 115) {
      $appWindow = Get-NativeWindows | Where-Object {
        $_.pid -eq $signin.pid -and $_.handle -eq $signin.handle
      } | Select-Object -First 1
      if (!$appWindow) {
        Start-Sleep -Milliseconds 900
        continue
      }
      $lastEditor = $appWindow
      $record.lastVisibleLabels = @($appWindow.labels | Select-Object -First 35)
      $labels = $appWindow.labels
      if (@($labels | Where-Object { $_ -cin @('Accept terms','I agree','Agree and continue','Authorize','Grant access','Allow access') }).Count) {
        throw 'The signed-out app reached an authorization, terms, or permission control.'
      }
      $appHandle = [IntPtr]$appWindow.handle
      if ($appWindow.emptyComposer -and $labels -ccontains $workspaceName -and $labels -contains 'Projects' -and $labels -contains 'No tasks yet' -and
          ($labels -match '^No model available') -and !$appWindow.loginControlHitTest -and !$record.projectEditorCapture) {
        $record.projectEditorWindow = $appWindow
        $record.projectEditorCapture = Save-CompositedWindow $appHandle $appHandle $appWindow.pid 'project-editor.png' -ClipToScreen
        $record.workspaceFilesAfter = @(Get-ChildItem -LiteralPath $workspace -Force).Count
        if ($record.projectEditorCapture -and $appWindow.emptyComposer) {
          $record.editorSelected = $appWindow.projectSelector
          Save-Checkpoint 'captured the owned empty editor after optional setup' $appWindow
          break
        }
      }
      $isSignIn = $labels -contains 'Use API key' -and
        ($labels -contains 'Login with Browser' -or $labels -contains 'Welcome to ZCode')
      if ($isSignIn -and !$seenSignIn) {
        $seenSignIn = $true
        [void](Save-CompositedWindow $appHandle $appHandle $appWindow.pid 'signed-out-after-approval.png')
        Save-Checkpoint 'folder approved and signed-out ZCode visible' $appWindow
      }
      if ($isSignIn -and $record.optionalSteps -notcontains 'open-optional-api-key-panel' -and
          (Invoke-OwnedLabel $appHandle $appHandle $appWindow.pid 'Use API key')) {
        $record.optionalSteps += 'open-optional-api-key-panel'
        Save-Checkpoint 'opened local access panel without filling any field' $appWindow
      } elseif ($labels -contains 'Skip for now' -and $labels -contains 'Continue' -and $labels -contains 'Cancel' -and
        $record.optionalSteps -contains 'open-optional-api-key-panel' -and $record.optionalSteps -notcontains 'skip-provider-setup') {
        [void](Save-CompositedWindow $appHandle $appHandle $appWindow.pid 'optional-provider-panel.png')
        if (Invoke-OwnedLabel $appHandle $appHandle $appWindow.pid 'Skip for now') {
          $record.optionalSteps += 'skip-provider-setup'
          Save-Checkpoint 'selected optional Skip for now without entering credentials' $appWindow
        }
      } elseif ($labels -contains 'What do you do?' -and
          $labels -contains 'Choose the closest match to your everyday work.' -and
          $record.optionalSteps -contains 'skip-provider-setup' -and $record.optionalSteps -notcontains 'dismiss-occupation') {
        [void](Save-CompositedWindow $appHandle $appHandle $appWindow.pid 'occupation-before-exit.png')
        if (Invoke-OwnedLabel $appHandle $appHandle $appWindow.pid 'Exit onboarding') {
          $record.optionalSteps += 'dismiss-occupation'
          Save-Checkpoint 'dismissed optional occupation using Exit onboarding' $appWindow
        }
      }
      Start-Sleep -Milliseconds 1100
    }
    if (!$record.projectEditorCapture -or !$record.projectEditorWindow.emptyComposer) {
      if ($lastEditor) {
        $finalHandle = [IntPtr]$lastEditor.handle
        [void](Save-CompositedWindow $finalHandle $finalHandle $lastEditor.pid 'terminal-app-window.png' -ClipToScreen)
        Save-Checkpoint 'selected editor assertion unresolved' $lastEditor
      }
      throw 'The signed editor did not expose the initial project, empty composer, and model-free state.'
    }
  } finally {
    if ($handle -ne [IntPtr]::Zero) { [void][ZCodeShellQA]::CloseHandle($handle) }
  }
  Invoke-SecondWorkspace $record.projectEditorWindow
  $record.workspaceFilesAfter = @(Get-ChildItem -LiteralPath $workspace, $warmWorkspace -Force).Count
  if ($record.workspaceFilesAfter -ne 0) { throw 'The empty fixtures were unexpectedly changed.' }
  $record.stage = 'complete'
  Write-Host $record.result
} catch {
  $record.error = $_.Exception.Message
  Save-Checkpoint $record.stage $null
  throw
} finally {
  $record.workspaceFilesAfter = @(Get-ChildItem -LiteralPath $workspace, $warmWorkspace -Force).Count
  $record | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $evidence 'proof.json') -Encoding UTF8
  try { Get-OwnedProcesses | Stop-Process -Force -ErrorAction SilentlyContinue } catch {}
}
