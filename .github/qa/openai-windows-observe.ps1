param([Parameter(Mandatory)][string] $Action, [string] $Value)
$ErrorActionPreference = 'Stop'
if ($Action -eq 'warm') {
  $port = [int]$Value
  if ($port -ne 14637) { throw 'Unexpected observer port' }
  $arguments = "--remote-debugging-address=127.0.0.1 --remote-debugging-port=$port"
  if (Test-Path -LiteralPath $env:OPENAI_QA_ALIAS) {
    $owner = Start-Process -FilePath $env:OPENAI_QA_ALIAS -ArgumentList $arguments -PassThru
    @{ pid = $owner.Id; stockAlias = $env:OPENAI_QA_ALIAS } | ConvertTo-Json -Compress
  } else {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface QaApplicationActivationManager {
  [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string id,
    [MarshalAs(UnmanagedType.LPWStr)] string arguments, uint options, out uint process);
}
public static class QaPackageLaunch {
  [DllImport("ole32.dll")] static extern int CoCreateInstance(ref Guid clsid, IntPtr outer,
    uint context, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out QaApplicationActivationManager manager);
  public static uint Activate(string id, string arguments) {
    var clsid = new Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C");
    var iid = typeof(QaApplicationActivationManager).GUID;
    QaApplicationActivationManager manager;
    Marshal.ThrowExceptionForHR(CoCreateInstance(ref clsid, IntPtr.Zero, 4, ref iid, out manager));
    try {
      uint process;
      Marshal.ThrowExceptionForHR(manager.ActivateApplication(id, arguments, 0, out process));
      return process;
    } finally { Marshal.ReleaseComObject(manager); }
  }
}
'@
    $ownerPid = [QaPackageLaunch]::Activate($env:OPENAI_QA_AUMID, $arguments)
    @{ pid = $ownerPid; registeredAumid = $env:OPENAI_QA_AUMID; api = 'IApplicationActivationManager' } | ConvertTo-Json -Compress
  }
  exit
}
if ($Action -eq 'dispatch') {
  if ($Value -cnotmatch '^codex://(?:threads/new|plugins/windows-qa-(?:note|share)\?marketplacePath=[^\r\n]+)$') { throw 'Unexpected fixture protocol URI' }
  $shell = Start-Process -FilePath $Value -PassThru
  $target = if ($shell) { Get-CimInstance Win32_Process -Filter "ProcessId = $($shell.Id)" -ErrorAction SilentlyContinue }
  @{ shellAccepted = $true; shellProcessId = $shell.Id; image = $target.ExecutablePath; commandLine = $target.CommandLine } | ConvertTo-Json -Compress
  exit
}
if ($Action -eq 'listen') {
  $port = [int]$Value
  $rows = @(Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object {
      $owner = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
      @{ address = $_.LocalAddress; pid = $_.OwningProcess; image = $owner.Path }
    })
  ConvertTo-Json -InputObject $rows -Compress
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
if ($Action -in @('native','screenshot')) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class QaForeground {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
}
'@
  $foregroundHandle = [QaForeground]::GetForegroundWindow()
}
if ($Action -eq 'native') {
  if ([string]::IsNullOrWhiteSpace($Value) -or $Value.Length -gt 160) { throw 'Unexpected inert QA marker' }
  Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
  $windows = @($apps | Where-Object { $_.CommandLine -notmatch '--type=' } |
    ForEach-Object { Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue } |
    Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
  $results = foreach ($window in $windows) {
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($window.MainWindowHandle)
    $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    $left = $root.Current.BoundingRectangle.Left
    $sidebarTitle = $false
    $contentTitle = $false
    $exactEditableDraft = $false
    $labels = @()
    foreach ($node in $nodes | Select-Object -First 600) {
      try {
        $current = $node.Current
        if ($current.IsOffscreen) { continue }
        if ($current.Name -cin @('New chat','Ask anything','Finishing Windows setup','Sign in','Recents','Install plugin','Windows plugin detail fixture','Windows plugin share fixture','A disposable Windows documentation-only plugin.','Share plugin','Publish plugin','Share this plugin')) {
          $labels += $current.Name
        }
        if ($current.Name -ceq $Value) {
          $x = $current.BoundingRectangle.Left - $left
          if ($x -ge 315) { $contentTitle = $true }
          elseif ($x -ge 0) { $sidebarTitle = $true }
        }
        $pattern = $null
        if ($node.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)) {
          if (!$pattern.Current.IsReadOnly -and $pattern.Current.Value -ceq $Value) { $exactEditableDraft = $true }
        }
        if (!$exactEditableDraft -and $current.IsKeyboardFocusable -and $current.ControlType -eq [System.Windows.Automation.ControlType]::Edit) {
          if ($node.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$pattern)) {
            $document = $pattern.DocumentRange
            $readOnly = $document.GetAttributeValue([System.Windows.Automation.TextPattern]::IsReadOnlyAttribute)
            if ($readOnly -is [bool] -and !$readOnly -and $document.GetText(200).TrimEnd("`r", "`n") -ceq $Value) {
              $exactEditableDraft = $true
            }
          }
        }
      } catch { continue }
    }
    @{ pid = $window.Id; windowHandle = $window.MainWindowHandle.ToInt64().ToString(); foreground = ($window.MainWindowHandle -eq $foregroundHandle); elementCount = $nodes.Count; fixtureTitleInSidebar = $sidebarTitle; fixtureTitleInContent = $contentTitle;
       activeThreadTitle = ($sidebarTitle -and $contentTitle); exactEditableDraft = $exactEditableDraft;
       visibleLabels = @($labels | Select-Object -Unique) }
  }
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
