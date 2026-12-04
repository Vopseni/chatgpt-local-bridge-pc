[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-p]{32}$')]
    [string]$ExtensionId,

    [ValidatePattern('^[A-Za-z0-9._-]{1,64}$')]
    [string]$WslDistribution = 'Ubuntu-22.04'
)

$ErrorActionPreference = 'Stop'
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

Write-Host 'CLB PC Native Messaging Host installer'
Write-Host "WSL distribution: $WslDistribution"

# Resolve the Linux home directory instead of assuming a Linux username.
$WslHome = Invoke-WslText -Arguments @('--exec', '/usr/bin/printenv', 'HOME')
if (-not $WslHome.StartsWith('/') -or $WslHome -match '[\r\n]') {
    throw "Unexpected WSL HOME value: $WslHome"
}

$WslProjectDir = "$($WslHome.TrimEnd('/'))/chatgpt-local-bridge-pc"
$WslPython = "$WslProjectDir/.venv/bin/python"
$WslConfig = "$WslProjectDir/config/bridge.yaml"
$WslHostScript = "$WslProjectDir/native_host/host.py"

$null = Invoke-WslText -Arguments @('--exec', '/usr/bin/test', '-x', $WslPython)
$null = Invoke-WslText -Arguments @('--exec', '/usr/bin/test', '-f', $WslConfig)
$null = Invoke-WslText -Arguments @('--exec', '/usr/bin/test', '-f', $WslHostScript)

# Resolve the actual Windows CPython executable; do not use the Store alias.
$PythonExe = (& py -3 -c 'import sys; print(sys.executable)' | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or -not $PythonExe -or -not (Test-Path -LiteralPath $PythonExe -PathType Leaf)) {
    throw 'Could not resolve Windows Python with: py -3 -c "import sys; print(sys.executable)"'
}

$WslHomeWindows = $WslHome.TrimEnd('/').Replace('/', '\')
$WslHostSource = "\\wsl.localhost\$WslDistribution$WslHomeWindows\chatgpt-local-bridge-pc\native_host\host.py"
if (-not (Test-Path -LiteralPath $WslHostSource -PathType Leaf)) {
    throw "Cannot access host.py through the WSL network share: $WslHostSource"
}

New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
$HostScript = Join-Path $InstallDir 'host.py'
$HostConfigPath = Join-Path $InstallDir 'host-config.json'
$ManifestPath = Join-Path $InstallDir "$HostName.json"

Copy-Item -LiteralPath $WslHostSource -Destination $HostScript -Force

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

$manifest = [ordered]@{
    name = $HostName
    description = 'ChatGPT Local Bridge PC: forwards protocol requests to the local WSL CLI'
    path = $PythonExe
    type = 'stdio'
    args = @($HostScript, '--config', $HostConfigPath)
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
Write-Host "Registered extension: chrome-extension://$ExtensionId/"
Write-Host "Windows Python: $PythonExe"
Write-Host "WSL project: $WslProjectDir"
Write-Host ''
Write-Host 'Restart Chrome completely, then open the extension popup and click Send PING.'
