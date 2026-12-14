[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-p]{32}$')]
    [string]$ExtensionId,

    [ValidatePattern('^[A-Za-z0-9._-]{1,64}$')]
    [string]$WslDistribution = 'Ubuntu-22.04'
)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop' -or $PSVersionTable.PSVersion.Major -ne 5) {
    throw 'Run this installer with Windows PowerShell 5.1 (powershell.exe), not PowerShell 7 (pwsh.exe).'
}
$HostName = 'com.clbpc.native_host'
$InstallDir = Join-Path $env:LOCALAPPDATA 'CLBPC'

function Invoke-WslText {
    param([string[]]$Arguments)
    $output = & wsl.exe --distribution $WslDistribution @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "WSL command failed (exit $LASTEXITCODE): $($Arguments -join ' ')"
    }
    return (($output | Out-String).Trim())
}

Write-Host 'Local Bridge PC Native Messaging Host installer'
Write-Host "WSL distribution: $WslDistribution"

# Resolve the Linux home directory instead of assuming a Linux username.
$WslHome = Invoke-WslText -Arguments @('--exec', '/usr/bin/printenv', 'HOME')
if (-not $WslHome.StartsWith('/') -or $WslHome -match '[\r\n]') {
    throw "Unexpected WSL HOME value: $WslHome"
}

$WslProjectDir = "$($WslHome.TrimEnd('/'))/local-bridge-pc"
$LegacyWslProjectDir = "$($WslHome.TrimEnd('/'))/chatgpt-local-bridge-pc"
$null = & wsl.exe --distribution $WslDistribution --exec /usr/bin/test -d $WslProjectDir
if ($LASTEXITCODE -ne 0) {
    $null = & wsl.exe --distribution $WslDistribution --exec /usr/bin/test -d $LegacyWslProjectDir
    if ($LASTEXITCODE -eq 0) {
        # Backward compatibility for an existing checkout that has not been renamed locally.
        $WslProjectDir = $LegacyWslProjectDir
    } else {
        throw "Cannot find the WSL project directory. Expected: $WslProjectDir"
    }
}
$WslPython = "$WslProjectDir/.venv/bin/python"
$WslConfig = "$WslProjectDir/config/bridge.yaml"
$WslHostScript = "$WslProjectDir/native_host/host.py"
$WslLauncherSource = "$WslProjectDir/native_host/windows_launcher.cs"

$null = Invoke-WslText -Arguments @('--exec', '/usr/bin/test', '-x', $WslPython)
$null = Invoke-WslText -Arguments @('--exec', '/usr/bin/test', '-f', $WslConfig)
$null = Invoke-WslText -Arguments @('--exec', '/usr/bin/test', '-f', $WslHostScript)
$null = Invoke-WslText -Arguments @('--exec', '/usr/bin/test', '-f', $WslLauncherSource)

# Resolve the actual Windows CPython executable; do not use the Store alias.
$PythonExe = (& py -3 -c 'import sys; print(sys.executable)' | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or -not $PythonExe -or -not (Test-Path -LiteralPath $PythonExe -PathType Leaf)) {
    throw 'Could not resolve Windows Python with: py -3 -c "import sys; print(sys.executable)"'
}

$WslHomeWindows = $WslHome.TrimEnd('/').Replace('/', '\')
$WslProjectDirWindows = $WslProjectDir.TrimEnd('/').Replace('/', '\')
$WslNativeHostDir = "\\wsl.localhost\$WslDistribution$WslProjectDirWindows\native_host"
$WslHostSource = Join-Path $WslNativeHostDir 'host.py'
$WslLauncherPath = Join-Path $WslNativeHostDir 'windows_launcher.cs'
if (-not (Test-Path -LiteralPath $WslHostSource -PathType Leaf)) {
    throw "Cannot access host.py through the WSL network share: $WslHostSource"
}
if (-not (Test-Path -LiteralPath $WslLauncherPath -PathType Leaf)) {
    throw "Cannot access windows_launcher.cs through the WSL network share: $WslLauncherPath"
}

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
$HostScript = Join-Path $InstallDir 'host.py'
$HostConfigPath = Join-Path $InstallDir 'host-config.json'
$LauncherSourcePath = Join-Path $InstallDir 'windows_launcher.cs'
$LauncherConfigPath = Join-Path $InstallDir 'host-launcher.txt'
$LauncherExe = Join-Path $InstallDir 'clb-native-host.exe'
$ManifestPath = Join-Path $InstallDir "$HostName.json"

Copy-Item -LiteralPath $WslHostSource -Destination $HostScript -Force
Copy-Item -LiteralPath $WslLauncherPath -Destination $LauncherSourcePath -Force

$config = [ordered]@{
    wsl_distribution = $WslDistribution
    wsl_project_dir = $WslProjectDir
    wsl_python = $WslPython
    wsl_config = $WslConfig
    timeout_seconds = 125
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText(
    $HostConfigPath,
    (($config | ConvertTo-Json) + [Environment]::NewLine),
    $utf8NoBom
)

# Chrome launches only the executable in the Native Messaging manifest. It
# supplies the extension origin as argv[0]; it does not support a custom args
# array in that manifest. Compile a tiny executable shim which validates the
# expected origin and starts Python with fixed, locally generated paths.
$launcherSettings = @(
    $PythonExe,
    $HostScript,
    $HostConfigPath,
    $ExtensionId
)
[System.IO.File]::WriteAllLines($LauncherConfigPath, $launcherSettings, $utf8NoBom)

if (Test-Path -LiteralPath $LauncherExe) {
    Remove-Item -LiteralPath $LauncherExe -Force
}
$launcherSourceText = [System.IO.File]::ReadAllText(
    $LauncherSourcePath,
    [System.Text.Encoding]::UTF8
)
$addTypeParameters = @{
    TypeDefinition = $launcherSourceText
    Language = 'CSharp'
    OutputAssembly = $LauncherExe
    OutputType = 'ConsoleApplication'
    ErrorAction = 'Stop'
}
$null = Add-Type @addTypeParameters

if (-not (Test-Path -LiteralPath $LauncherExe -PathType Leaf)) {
    throw 'The Native Messaging launcher executable was not created.'
}

$manifest = [ordered]@{
    name = $HostName
    description = 'Local Bridge PC: forwards protocol requests to the local WSL CLI'
    path = $LauncherExe
    type = 'stdio'
    allowed_origins = @("chrome-extension://$ExtensionId/")
}
[System.IO.File]::WriteAllText(
    $ManifestPath,
    (($manifest | ConvertTo-Json -Depth 5) + [Environment]::NewLine),
    $utf8NoBom
)

$RegistryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
New-Item -Path $RegistryPath -Force | Out-Null
Set-Item -Path $RegistryPath -Value $ManifestPath

Write-Host ''
Write-Host 'Installation completed for the current Windows user.'
Write-Host "Native host manifest: $ManifestPath"
Write-Host "Native host executable: $LauncherExe"
Write-Host "Registered extension: chrome-extension://$ExtensionId/"
Write-Host "Windows Python: $PythonExe"
Write-Host "WSL project: $WslProjectDir"
Write-Host ''
Write-Host 'Restart Chrome completely, then open the extension popup and click Send PING.'
