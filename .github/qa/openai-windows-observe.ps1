param([Parameter(Mandatory)][string] $Action, [string] $Value)
$ErrorActionPreference = 'Stop'
if ($Action -eq 'dispatch') {
  if ($Value -cnotin @('codex://threads/new', 'codex://skills')) { throw 'Unexpected fixture protocol URI' }
  $shell = Start-Process -FilePath $Value -PassThru
  $target = if ($shell) { Get-CimInstance Win32_Process -Filter "ProcessId = $($shell.Id)" -ErrorAction SilentlyContinue }
  @{ shellAccepted = $true; shellProcessId = $shell.Id; image = $target.ExecutablePath; commandLine = $target.CommandLine } | ConvertTo-Json -Compress
  exit
}
if ($Action -eq 'readiness') {
  $appx = Get-AppxPackage -Name 'OpenAI.Codex' | Where-Object PackageFullName -eq $env:OPENAI_QA_PACKAGE | Select-Object -First 1
  $manifest = if ($appx) { Get-AppxPackageManifest -Package $appx.PackageFullName }
  $declaration = if ($manifest) { $manifest.SelectSingleNode("//*[local-name()='Service' and @Name='CodexSandboxService.OpenAI.Codex']") }
  $service = Get-CimInstance Win32_Service -Filter "Name = 'CodexSandboxService.OpenAI.Codex'" -ErrorAction SilentlyContinue
  $declaredService = $null
  if ($declaration) {
    $declaredService = @{
      name = $declaration.GetAttribute('Name')
      path = $declaration.ParentNode.GetAttribute('Executable')
      account = $declaration.GetAttribute('StartAccount')
      startup = $declaration.GetAttribute('StartupType')
    }
  }
  $installedService = $null
  if ($service) {
    $installedService = @{
      name = $service.Name
      path = $service.PathName
      state = $service.State
      account = $service.StartName
      queuedExit = $service.ExitCode
      processId = $service.ProcessId
    }
  }
  $packageStatus = @{
    fullName = $appx.PackageFullName
    status = "$($appx.Status)"
    publisher = $appx.Publisher
    expectedPublisher = ($appx.Publisher -eq 'CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B')
  }
  $result = @{ package = $packageStatus; declaredService = $declaredService; installedService = $installedService }
  ConvertTo-Json -InputObject $result -Depth 6 -Compress
  exit
}
$apps = @(Get-CimInstance Win32_Process -Filter "Name = 'ChatGPT.exe'" |
  Where-Object { $_.ExecutablePath -ieq $env:OPENAI_QA_EXE })
if ($Action -eq 'owned') {
  ConvertTo-Json -InputObject @($apps | ForEach-Object ProcessId) -Compress
  exit
}
if ($Action -in @('native','ui-action','select-ocr-codex','screenshot')) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QaForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@
  $foregroundHandle = [QaForeground]::GetForegroundWindow()
}
if ($Action -eq 'select-ocr-codex') {
  $app = $apps | Where-Object { $_.CommandLine -notmatch '--type=' } |
    ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowHandle -eq $foregroundHandle } |
    Select-Object -First 1
  if (!$app) { throw 'No signed foreground app owned the witnessed mode menu' }
  $reference = Join-Path $PSScriptRoot 'codex-mode-menu.png'
  if ((Get-FileHash -Algorithm SHA256 -LiteralPath $reference).Hash.ToLowerInvariant() -cne
    '2ccae80a460d4145910528f697191b91eced34d522e25160f20d240c459ef48d') {
    throw 'The OCR-anchored stock mode menu reference was modified'
  }
  Add-Type -AssemblyName System.Drawing
  Add-Type -ReferencedAssemblies ([Drawing.Bitmap].Assembly.Location) -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;

public static class QaCodexMode {
  [StructLayout(LayoutKind.Sequential)]
  struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  struct Point { public int X, Y; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out Rect bounds);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint process);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);

  static int Light(Color color) { return (color.R + color.G + color.B) / 3; }

  // Source anchors were OCR-read in the exact signed mode-menu screenshot from run 47630936188.
  static bool Match(Bitmap frame, Bitmap reference, Rectangle anchor) {
    int dark = 0, darkMatch = 0, light = 0, lightMatch = 0;
    for (int y = anchor.Top; y < anchor.Bottom; y++) {
      for (int x = anchor.Left; x < anchor.Right; x++) {
        int expected = Light(reference.GetPixel(x - 15, y - 91));
        int visible = Light(frame.GetPixel(x, y));
        if (expected < 155) {
          dark++;
          if (visible < 180) darkMatch++;
        } else if (expected > 246) {
          light++;
          if (visible > 231) lightMatch++;
        }
      }
    }
    return dark >= 55 && light >= 100 && 100 * darkMatch >= 96 * dark && 100 * lightMatch >= 96 * light;
  }

  public static bool Choose(IntPtr hwnd, uint signedProcess, string referencePath, string evidencePath) {
    Rect bound;
    if (GetForegroundWindow() != hwnd || !GetWindowRect(hwnd, out bound) ||
      bound.Right - bound.Left != 870 || bound.Bottom - bound.Top != 600) return false;
    using (var frame = new Bitmap(870, 600))
    using (var reference = new Bitmap(referencePath))
    using (var graphics = Graphics.FromImage(frame)) {
      graphics.CopyFromScreen(bound.Left, bound.Top, 0, 0, frame.Size);
      if (!Match(frame, reference, new Rectangle(18, 94, 105, 19)) ||
          !Match(frame, reference, new Rectangle(20, 147, 50, 20)) ||
          !Match(frame, reference, new Rectangle(20, 166, 130, 18))) return false;
      var point = new Point { X = bound.Left + 100, Y = bound.Top + 159 };
      uint receiver;
      if (GetForegroundWindow() != hwnd ||
          GetWindowThreadProcessId(WindowFromPoint(point), out receiver) == 0 || receiver != signedProcess ||
          !SetCursorPos(point.X, point.Y) || GetForegroundWindow() != hwnd) return false;
      frame.Save(evidencePath, System.Drawing.Imaging.ImageFormat.Png);
      mouse_event(0x0002, 0, 0, 0, UIntPtr.Zero);
      mouse_event(0x0004, 0, 0, 0, UIntPtr.Zero);
      return true;
    }
  }
}
'@
  $beforeClick = Join-Path $PSScriptRoot 'evidence\mode-menu-at-click.png'
  if (![QaCodexMode]::Choose($foregroundHandle, [uint32]$app.Id, $reference, $beforeClick)) {
    throw 'The exact OCR-anchored Codex menu was not confirmed in the signed foreground window'
  }
  @{ performed = $true; click = 'Codex'; subtitle = 'Build, debug, and ship'; pid = $app.Id;
     windowHandle = $foregroundHandle.ToInt64().ToString(); screenshot = 'mode-menu-at-click.png' } | ConvertTo-Json -Compress
  exit
}
if ($Action -in @('native','ui-action')) {
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
  $windows = @($apps | Where-Object { $_.CommandLine -notmatch '--type=' } |
    ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
  $allow = @('New chat','New thread','Ask anything','Do anything','Work with Codex','Work with ChatGPT','Projects','Recents','Plugins','Skills','Create skill','Installed skills',
    'Codex','ChatGPT Work','Switch to Codex','Switch mode, current mode: Codex','Switch mode, current mode: ChatGPT Work',
    'What should we build?','Finishing Windows setup','What type of work do you do?',
    'Customize ChatGPT to fit the way you work','Which best describes your work?','Engineering',
    'Suggest personalized tasks','Continue','Skip','Skip setup?','Keep setting up','Go to ChatGPT',
    'Start with a simple task to see how it works:','Sign in','Log in','Continue with Google','Continue with Apple',
    'Create an account','Enter your email','Enter your API key','Accept terms','I agree')
  $gates = @('Sign in','Log in','Continue with Google','Continue with Apple','Create an account',
    'Enter your email','Enter your API key','Accept terms','I agree')
  $results = foreach ($window in $windows) {
    if ($Action -eq 'ui-action' -and $window.MainWindowHandle -ne $foregroundHandle) { continue }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($window.MainWindowHandle)
    $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    $labels = @()
    $emptyEditor = $false
    $tabs = @()
    $controls = @()
    foreach ($node in $nodes | Select-Object -First 750) {
      try {
        $current = $node.Current
        if ($current.IsOffscreen) { continue }
        if (!$emptyEditor -and $current.ControlType -eq [System.Windows.Automation.ControlType]::Edit -and
          $current.BoundingRectangle.Left - $root.Current.BoundingRectangle.Left -gt 315 -and
          $current.BoundingRectangle.Top - $root.Current.BoundingRectangle.Top -gt 130 -and
          $current.BoundingRectangle.Width -gt 230) {
          $value = $null
          if ($node.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value) -and
            !$value.Current.IsReadOnly -and [string]::IsNullOrEmpty($value.Current.Value)) {
            $emptyEditor = $true
          }
        }
        if ($current.Name -cnotin $allow) { continue }
        $name = $current.Name
        $labels += $name
        if ($name -cin @('Skills','Plugins') -and $current.ControlType -cin @(
          [System.Windows.Automation.ControlType]::TabItem,[System.Windows.Automation.ControlType]::RadioButton,[System.Windows.Automation.ControlType]::Button)) {
          $selection = $null
          $toggle = $null
          $selected = $null
          if ($node.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selection)) {
            $selected = $selection.Current.IsSelected
          }
          if ($node.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle)) {
            $selected = $toggle.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::On
          }
          $tabs += @{ name = $name; selected = $selected; role = $current.ControlType.ProgrammaticName }
        }
        if ($current.IsEnabled -and $name -cin @('Engineering','Suggest personalized tasks','Continue','Skip','Go to ChatGPT',
          'Codex','Switch to Codex','Switch mode, current mode: ChatGPT Work')) {
          $invoke = $null
          $selection = $null
          $toggle = $null
          $expand = $null
          $checked = $null
          [void]$node.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)
          [void]$node.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$expand)
          if ($node.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selection)) {
            $checked = $selection.Current.IsSelected
          }
          if ($node.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle)) {
            $checked = $toggle.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::On
          }
          if ($invoke -or $selection -or $toggle -or $expand) {
            $controls += @{ name = $name; role = $current.ControlType.ProgrammaticName; invoke = $invoke;
              selection = $selection; toggle = $toggle; expand = $expand; checked = $checked }
          }
        }
      } catch { continue }
    }
    $safeAction = $null
    $target = $null
    if (!@($labels | Where-Object { $_ -cin $gates }).Count) {
      $skip = @($controls | Where-Object { $_.name -ceq 'Skip' -and $_.invoke })
      $confirm = @($controls | Where-Object { $_.name -ceq 'Go to ChatGPT' -and $_.invoke })
      if ($labels -ccontains 'Skip setup?' -and $labels -ccontains 'Keep setting up' -and $confirm.Count -eq 1) {
        $safeAction = 'confirm-optional-skip'
        $target = $confirm[0]
      } elseif ($skip.Count -eq 1 -and (($labels -ccontains 'What type of work do you do?' -and
        $labels -ccontains 'Customize ChatGPT to fit the way you work' -and $labels -ccontains 'Suggest personalized tasks') -or
        $labels -ccontains 'Start with a simple task to see how it works:')) {
        $safeAction = 'skip-optional-setup'
        $target = $skip[0]
      } elseif ($labels -ccontains 'Which best describes your work?' -and $labels -ccontains 'Suggest personalized tasks') {
        $engineering = @($controls | Where-Object { $_.name -ceq 'Engineering' -and $null -ne $_.checked })
        $suggestions = @($controls | Where-Object { $_.name -ceq 'Suggest personalized tasks' -and $_.toggle })
        $continue = @($controls | Where-Object { $_.name -ceq 'Continue' -and $_.invoke })
        if ($suggestions.Count -eq 1 -and $suggestions[0].checked -eq $true) {
          $safeAction = 'disable-suggestions'
          $target = $suggestions[0]
        } elseif ($suggestions.Count -eq 1 -and $suggestions[0].checked -eq $false -and $engineering.Count -eq 1) {
          if ($engineering[0].checked -eq $false) {
            $safeAction = 'choose-synthetic-engineering'
            $target = $engineering[0]
          } elseif ($engineering[0].checked -eq $true -and $continue.Count -eq 1) {
            $safeAction = 'continue-optional-preferences'
            $target = $continue[0]
          }
        }
      }
    }
    $modeAction = $null
    $modeTarget = $null
    if ($labels -ccontains 'Switch mode, current mode: ChatGPT Work' -and $labels -cnotcontains 'Finishing Windows setup' -and
        !@($labels | Where-Object { $_ -cin $gates }).Count) {
      $switcher = @($controls | Where-Object { $_.name -ceq 'Switch mode, current mode: ChatGPT Work' -and ($_.invoke -or $_.expand) })
      $codexChoice = @($controls | Where-Object {
        ($_.name -ceq 'Switch to Codex' -or ($_.name -ceq 'Codex' -and $_.role -cin @(
          'ControlType.MenuItem','ControlType.ListItem','ControlType.RadioButton','ControlType.Button'))) -and
          ($_.invoke -or $_.selection)
      })
      if ($codexChoice.Count -eq 1) {
        $modeAction = 'choose-codex-mode'
        $modeTarget = $codexChoice[0]
      } elseif ($switcher.Count -eq 1) {
        $modeAction = 'open-mode-switcher'
        $modeTarget = $switcher[0]
      }
    }
    if ($Action -eq 'ui-action') {
      if ($Value -cin @('open-mode-switcher','choose-codex-mode')) {
        $safeAction = $modeAction
        $target = $modeTarget
      }
      if (!$target -or $Value -cne $safeAction -or [QaForeground]::GetForegroundWindow() -ne $foregroundHandle) {
        throw 'The requested local control was not uniquely witnessed in the signed foreground window'
      }
      if ($safeAction -eq 'disable-suggestions') { $target.toggle.Toggle() }
      elseif ($safeAction -eq 'open-mode-switcher' -and $target.expand) {
        if ($target.expand.Current.ExpandCollapseState -ne [System.Windows.Automation.ExpandCollapseState]::Collapsed) {
          throw 'The local switcher was already expanded'
        }
        $target.expand.Expand()
      }
      elseif ($target.invoke) { $target.invoke.Invoke() }
      elseif ($target.selection) { $target.selection.Select() }
      elseif ($target.toggle) { $target.toggle.Toggle() }
      @{ performed = $true; step = $safeAction; pid = $window.Id } | ConvertTo-Json -Compress
      exit
    }
    @{
      pid = $window.Id
      windowHandle = $window.MainWindowHandle.ToInt64().ToString()
      foreground = ($window.MainWindowHandle -eq $foregroundHandle)
      elementCount = $nodes.Count
      hasWorkspace = (($labels -ccontains 'New chat' -or $labels -ccontains 'New thread') -and (($labels -ccontains 'Recents') -or ($labels -ccontains 'Projects')))
      emptyComposer = ($emptyEditor -or $labels -ccontains 'Work with Codex' -or $labels -ccontains 'Do anything')
      labels = @($labels | Select-Object -Unique)
      tabs = @($tabs)
      safeAction = $safeAction
      modeAction = $modeAction
    }
  }
  if ($Action -eq 'ui-action') { throw 'The signed app did not own a foreground window' }
  ConvertTo-Json -InputObject @($results) -Depth 5 -Compress
  exit
}
if ($Action -eq 'close') {
  $apps | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
  exit
}
if ($Action -eq 'screenshot') {
  $app = $apps | Where-Object { $_.CommandLine -notmatch '--type=' } |
    ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero -and $_.MainWindowHandle -eq $foregroundHandle } | Select-Object -First 1
  if (!$app) { @{ saved = $false; reason = 'No signed-app owned top-level window' } | ConvertTo-Json -Compress; exit }
  Add-Type -AssemblyName System.Drawing
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QaBounds {
  [StructLayout(LayoutKind.Sequential)]
  public struct Rect { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@
  $bounds = [QaBounds+Rect]::new()
  if (![QaBounds]::GetWindowRect($app.MainWindowHandle, [ref]$bounds) -or $app.MainWindowHandle -ne [QaBounds]::GetForegroundWindow()) {
    @{ saved = $false; reason = 'Signed app window was not foreground'; title = $app.MainWindowTitle } | ConvertTo-Json -Compress
    exit
  }
  $width = $bounds.Right - $bounds.Left
  $height = $bounds.Bottom - $bounds.Top
  if ($width -lt 400 -or $height -lt 250 -or $width -gt 5000 -or $height -gt 5000) { throw 'Invalid native window capture bounds' }
  $bitmap = [System.Drawing.Bitmap]::new($width, $height)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, [System.Drawing.Size]::new($width, $height))
    $bitmap.Save($Value, [System.Drawing.Imaging.ImageFormat]::Png)
    @{ saved = $true; title = $app.MainWindowTitle; pid = $app.Id } | ConvertTo-Json -Compress
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
  exit
}
throw 'Unknown observation action'
