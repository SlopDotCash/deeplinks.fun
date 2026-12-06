$ErrorActionPreference = 'Stop'
$scratch = Join-Path $env:RUNNER_TEMP 'chatgpt-windows-msix-qa'
$evidence = Join-Path $scratch 'evidence'
$msix = Join-Path $scratch 'ChatGPT.msix'
$license = Join-Path $scratch 'ChatGPT-License.xml'
New-Item -ItemType Directory -Path $evidence -Force | Out-Null
$os = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
$record = [ordered]@{
  os = $os.ProductName
  installationType = $os.InstallationType
  version = [System.Environment]::OSVersion.VersionString
  elevated = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  signedInStore = $false
  signedInOpenAI = $false
}
$expectedExecutable = $null

try {
  if (!$record.elevated) { throw 'The runner does not have the administrator rights required by the official offline deployment.' }
  if ($record.installationType -eq 'Server Core') { throw 'This Server Core installation does not provide the Desktop Experience required for app packages.' }
  foreach ($cmdlet in @('Add-AppxProvisionedPackage', 'Get-AppxProvisionedPackage', 'Get-AppxPackage', 'Add-AppxPackage')) {
    if (!(Get-Command $cmdlet -ErrorAction SilentlyContinue)) { throw "The supported app deployment cmdlet $cmdlet is absent on this runner." }
  }

  $base = 'https://persistent.oaistatic.com/codex-app-prod'
  $ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/142 Safari/537.36'
  & curl.exe --silent --show-error --fail --location --connect-timeout 20 --max-time 175 --max-filesize 800000000 --user-agent $ua --output $msix "$base/ChatGPT-x64.msix"
  if ($LASTEXITCODE -ne 0) { throw 'The official x64 MSIX download failed.' }
  & curl.exe --silent --show-error --fail --location --connect-timeout 15 --max-time 25 --max-filesize 1048576 --user-agent $ua --output $license "$base/ChatGPT-License.xml"
  if ($LASTEXITCODE -ne 0) { throw 'The official offline license download failed.' }
  $record.msixBytes = (Get-Item -LiteralPath $msix).Length
  $record.computedSha256 = (Get-FileHash -LiteralPath $msix -Algorithm SHA256).Hash.ToLowerInvariant()
  $signature = Get-AuthenticodeSignature -LiteralPath $msix
  $record.authenticodeStatus = $signature.Status.ToString()
  $record.publisher = $signature.SignerCertificate.Subject
  if ($record.msixBytes -ne 727816422 -or $record.computedSha256 -cne 'e0c287fb14ba150802b63814d632e6cd5288b362dddbd5b85c9d4317ebe22bff') { throw 'Vendor package changed since the independently downloaded release' }
  if ($signature.Status -ne 'Valid' -or $record.publisher -ne 'CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B') {
    $kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\bin'
    $signTool = Get-ChildItem -LiteralPath $kits -Directory |
      Sort-Object Name -Descending |
      ForEach-Object { Get-Item -LiteralPath (Join-Path $_.FullName 'x64\signtool.exe') -ErrorAction SilentlyContinue } |
      Select-Object -First 1
    if (!$signTool) { throw "MSIX Authenticode did not validate and the standard SignTool is absent. Status $($record.authenticodeStatus)." }
    $signOutput = & $signTool.FullName verify /pa /v $msix 2>&1
    $signExit = $LASTEXITCODE
    $signOutput | Out-File -LiteralPath (Join-Path $evidence 'signtool.txt') -Encoding utf8
    $record.signToolExitCode = $signExit
    if ($signExit -ne 0) { throw 'Microsoft SignTool did not accept the package signature.' }
  }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $archive = [IO.Compression.ZipFile]::OpenRead($msix)
  try {
    $entry = $archive.GetEntry('AppxManifest.xml')
    if (!$entry -or $entry.Length -gt 1048576) { throw 'Missing or oversized signed AppX manifest' }
    $reader = [IO.StreamReader]::new($entry.Open())
    try { [xml]$downloadedManifest = $reader.ReadToEnd() }
    finally { $reader.Dispose() }
  } finally { $archive.Dispose() }
  $identity = $downloadedManifest.SelectSingleNode("//*[local-name()='Identity']")
  $record.downloadedVersion = $identity.GetAttribute('Version')
  if ($identity.GetAttribute('Name') -cne 'OpenAI.Codex' -or $identity.GetAttribute('Publisher') -cne 'CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B' -or
      [version]$record.downloadedVersion -le [version]'26.1120.6357.0') {
    throw 'The signed current download did not declare the expected OpenAI x64 identity and newer build'
  }
  Write-Host "Official MSIX bytes: $($record.msixBytes), computed SHA-256 $($record.computedSha256); signature accepted."
  Write-Host "::notice title=Current signed Windows package::OpenAI.Codex $($record.downloadedVersion) $($record.computedSha256)"

  $record.previousPackage = @(Get-AppxPackage -Name 'OpenAI.Codex' | ForEach-Object PackageFullName)
  $receipt = Add-AppxProvisionedPackage -Online -PackagePath $msix -LicensePath $license -Regions all -ErrorAction Stop
  $record.provisioned = $receipt | Select-Object Online, RestartNeeded
  $provisioned = Get-AppxProvisionedPackage -Online | Where-Object DisplayName -eq 'OpenAI.Codex' | Select-Object -First 1
  if (!$provisioned) { throw 'Official offline provisioning did not create the OpenAI.Codex package.' }
  $record.provisionedPackage = $provisioned.PackageName
  Write-Host "Offline MSIX provisioning succeeded: $($record.provisionedPackage)."

  $package = Get-AppxPackage -Name 'OpenAI.Codex' | Select-Object -First 1
  if (!$package) {
    $family = ($provisioned.PackageName.Split('_')[0,-1] -join '_')
    Add-AppxPackage -MainPackage $family -RegisterByFamilyName -ErrorAction Stop
    $record.registeredByFamilyName = $family
    $package = Get-AppxPackage -Name 'OpenAI.Codex' | Select-Object -First 1
  }
  if (!$package) { throw 'The official provisioned package could not be verified as registered for the current Windows runner user.' }
  $record.packageVersion = $package.Version.ToString()
  if ($record.packageVersion -cne $record.downloadedVersion -or $record.previousPackage.Count) { throw 'Expected the pinned package on a clean Windows user' }
  $record.packageFullName = $package.PackageFullName
  $record.packageFamilyName = $package.PackageFamilyName
  $record.packageStatus = $package.Status.ToString()
  $manifest = Get-AppxPackageManifest -Package $package.PackageFullName
  $protocol = $manifest.SelectSingleNode("//*[local-name()='Extension' and @Category='windows.protocol']/*[local-name()='Protocol' and @Name='codex']")
  if (!$protocol) { throw 'The installed stock package did not declare a codex protocol extension.' }
  $record.protocol = $protocol.Name
  $record.protocolParameters = $protocol.GetAttribute('Parameters')
  $expectedExecutable = Join-Path $package.InstallLocation 'app\ChatGPT.exe'
  $record.expectedExecutable = $expectedExecutable

  $aliasNode = $manifest.SelectSingleNode("//*[local-name()='ExecutionAlias' and @Alias='chatgpt-desktop.exe']")
  if (!$aliasNode) { throw 'The installed package does not declare its first-party execution alias.' }
  $alias = Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps\chatgpt-desktop.exe'
  $declaredApp = $protocol.SelectSingleNode("ancestor::*[local-name()='Application']")
  $appId = $declaredApp.GetAttribute('Id')
  if ($appId -cnotmatch '^[A-Za-z0-9_.-]+$') { throw 'Missing stock manifest application ID' }
  $env:OPENAI_QA_AUMID = "$($package.PackageFamilyName)!$appId"
  $cli = Join-Path $package.InstallLocation 'app\resources\codex.exe'
  if (!(Test-Path -LiteralPath $cli)) { throw 'The installed signed package does not contain its Codex CLI.' }
  $defaultHome = Join-Path $env:USERPROFILE '.codex'
  if (Test-Path -LiteralPath $defaultHome) { throw 'Expected a new runner user without a Codex profile' }
  New-Item -ItemType Directory -Path $defaultHome | Out-Null
  $env:CODEX_HOME = $defaultHome
  $env:OPENAI_QA_EXE = $expectedExecutable
  $env:OPENAI_QA_ALIAS = $alias
  $env:OPENAI_QA_CLI = $cli
  $env:OPENAI_QA_PACKAGE = $package.PackageFullName
  $env:OPENAI_QA_SHELL = (Get-Process -Id $PID).Path
  foreach ($key in 'OPENAI_API_KEY','CODEX_API_KEY','OPENAI_BASE_URL','AZURE_OPENAI_API_KEY','ANTHROPIC_API_KEY','OPENAI_ACCESS_TOKEN') {
    Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue
  }

  $record.alias = $alias
  $record.aliasAvailable = Test-Path -LiteralPath $alias
  $record.aumid = $env:OPENAI_QA_AUMID
  $record.cli = $cli
  $remote = @('0.0.0.0-126.255.255.255', '128.0.0.0-255.255.255.255', '::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff')
  $rules = @()
  $nativePrograms = @($expectedExecutable, $cli)
  foreach ($companion in @('codex-command-runner.exe', 'codex-windows-sandbox-service.exe')) {
    $path = Join-Path (Split-Path $cli) $companion
    if (Test-Path -LiteralPath $path) { $nativePrograms += $path }
  }
  foreach ($program in $nativePrograms) {
    $label = 'agent-deeplinks-stock-codex-' + (Split-Path -Leaf $program)
    $rules += New-NetFirewallRule -Name $label -DisplayName $label -Direction Outbound -Profile Any -Program $program -Action Block -RemoteAddress $remote
  }
  $record.networkRules = @($rules | ForEach-Object {
    $filter = $_ | Get-NetFirewallAddressFilter
    @{ name = $_.Name; enabled = $_.Enabled.ToString(); action = $_.Action.ToString(); remoteAddress = @($filter.RemoteAddress) }
  })
  if ($record.networkRules.Count -ne $nativePrograms.Count -or @($record.networkRules | Where-Object { $_.enabled -ne 'True' -or $_.action -ne 'Block' }).Count) { throw 'The scratch app egress blocks did not activate' }
  $record | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $evidence 'msix-provisioning.json')
  Copy-Item .github/qa/openai-windows-skills.mjs (Join-Path $scratch 'probe.mjs')
  Copy-Item .github/qa/openai-windows-observe.ps1 (Join-Path $scratch 'observe.ps1')
  Copy-Item .github/qa/windows-codex-mode-menu.png (Join-Path $scratch 'codex-mode-menu.png')
  & node (Join-Path $scratch 'probe.mjs') $scratch
  if ($LASTEXITCODE -ne 0) { throw 'See the native observation proof for the exact blocking stage' }
} catch {
  $record.failure = $_.Exception.Message
  $record.hresult = ('0x{0:X8}' -f $_.Exception.HResult)
  throw
} finally {
  if ($rules) {
    foreach ($rule in $rules) { Remove-NetFirewallRule -Name $rule.Name -ErrorAction SilentlyContinue }
  }
  $record | ConvertTo-Json -Depth 8 | Set-Content -Encoding utf8 (Join-Path $evidence 'msix-provisioning.json')
}
