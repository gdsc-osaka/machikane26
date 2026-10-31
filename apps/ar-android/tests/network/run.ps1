param([string]$Compiler, [string]$Newtonsoft)
$ErrorActionPreference = 'Stop'
if (-not $Compiler) {
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
    $installation = & $vswhere -latest -products '*' -property installationPath
    $Compiler = Join-Path $installation 'MSBuild/Current/Bin/Roslyn/csc.exe'
}
if (-not $Newtonsoft) { $Newtonsoft = Join-Path (Split-Path (Split-Path $Compiler)) 'Newtonsoft.Json.dll' }
$androidRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$testOutput = Join-Path ([IO.Path]::GetTempPath()) ('machikane-network-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testOutput | Out-Null
$sources = @('Network/GameServerClient.cs','Network/GameServerProtocol.cs','Network/DeviceControlClient.cs','GamePhaseManager.cs','GameState/ArGameState.cs')
foreach ($file in $sources) { Copy-Item -LiteralPath (Join-Path $androidRoot "Assets/Scripts/$file") -Destination $testOutput }
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Stubs.cs'),(Join-Path $PSScriptRoot 'Runner.cs'),$Newtonsoft -Destination $testOutput
Push-Location $testOutput
try {
    # Compile the shipping paths too: fixture-only members must not mask production errors.
    & $Compiler /nologo /target:library /out:network-production-check.dll /r:Newtonsoft.Json.dll Stubs.cs GameServerClient.cs GameServerProtocol.cs DeviceControlClient.cs GamePhaseManager.cs ArGameState.cs
    if ($LASTEXITCODE -ne 0) { throw 'Production networking compilation failed.' }
    & $Compiler /nologo /define:AR_NETWORK_FIXTURE /out:network-tests.exe /r:Newtonsoft.Json.dll Stubs.cs Runner.cs GameServerClient.cs GameServerProtocol.cs DeviceControlClient.cs GamePhaseManager.cs ArGameState.cs
    if ($LASTEXITCODE -ne 0) { throw 'Network fixture compilation failed.' }
    & ./network-tests.exe
    if ($LASTEXITCODE -ne 0) { throw 'Network regression failed.' }
} finally { Pop-Location }
