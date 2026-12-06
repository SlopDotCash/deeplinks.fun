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
if ($Action -in @('native','onboarding','screenshot')) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QaForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@
  $foregroundHandle = [QaForeground]::GetForegroundWindow()
}
if ($Action -in @('native','onboarding')) {
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
  $windows = @($apps | Where-Object { $_.CommandLine -notmatch '--type=' } |
    ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
  $allow = @('New chat','New thread','Ask anything','Do anything','Projects','Recents','Plugins','Skills','Create skill','Installed skills',
    'Codex','ChatGPT Work','Switch mode, current mode: Codex','Switch mode, current mode: ChatGPT Work',
    'What should we build?','Finishing Windows setup','What type of work do you do?',
    'Customize ChatGPT to fit the way you work','Which best describes your work?','Engineering',
    'Suggest personalized tasks','Continue','Skip','Skip setup?','Keep setting up','Go to ChatGPT',
    'Start with a simple task to see how it works:','Sign in','Log in','Continue with Google','Continue with Apple',
    'Create an account','Enter your email','Enter your API key','Accept terms','I agree')
  $gates = @('Sign in','Log in','Continue with Google','Continue with Apple','Create an account',
    'Enter your email','Enter your API key','Accept terms','I agree')
  $results = foreach ($window in $windows) {
    if ($Action -eq 'onboarding' -and $window.MainWindowHandle -ne $foregroundHandle) { continue }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($window.MainWindowHandle)
    $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    $labels = @()
    $tabs = @()
    $controls = @()
    foreach ($node in $nodes | Select-Object -First 750) {
      try {
        $current = $node.Current
        if ($current.IsOffscreen -or $current.Name -cnotin $allow) { continue }
        $name = $current.Name
        $labels += $name
        if ($name -cin @('Skills','Plugins') -and $current.ControlType -eq [System.Windows.Automation.ControlType]::TabItem) {
          $selection = $null
          $selected = $null
          if ($node.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selection)) {
            $selected = $selection.Current.IsSelected
          }
          $tabs += @{ name = $name; selected = $selected }
        }
        if ($current.IsEnabled -and $name -cin @('Engineering','Suggest personalized tasks','Continue','Skip','Go to ChatGPT')) {
          $invoke = $null
          $selection = $null
          $toggle = $null
          $checked = $null
          [void]$node.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)
          if ($node.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selection)) {
            $checked = $selection.Current.IsSelected
          }
          if ($node.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$toggle)) {
            $checked = $toggle.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::On
          }
          if ($invoke -or $selection -or $toggle) {
            $controls += @{ name = $name; invoke = $invoke; selection = $selection; toggle = $toggle; checked = $checked }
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
    if ($Action -eq 'onboarding') {
      if (!$target -or $Value -cne $safeAction -or [QaForeground]::GetForegroundWindow() -ne $foregroundHandle) {
        throw 'The requested optional setup control was not uniquely witnessed in the signed foreground window'
      }
      if ($safeAction -eq 'disable-suggestions') { $target.toggle.Toggle() }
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
      labels = @($labels | Select-Object -Unique)
      tabs = @($tabs)
      safeAction = $safeAction
    }
  }
  if ($Action -eq 'onboarding') { throw 'The signed app did not own any foreground setup window' }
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
