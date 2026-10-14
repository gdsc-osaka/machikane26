$ErrorActionPreference = 'Stop'
$repoPath = Split-Path -Parent $PSScriptRoot
if (-not (Get-Command swiftc -ErrorAction SilentlyContinue)) {
    Write-Error 'Swift compiler not found. Install the Windows dependencies and Swift Toolchain using https://www.swift.org/install/windows/ then reopen PowerShell.'
    exit 1
}
$outputPath = Join-Path $repoPath '.build/ci'
New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
$sourcePaths = @(
    'MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift',
    'MachikaneAR.swiftpm/Sources/Game/Filter.swift',
    'MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift',
    'MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift',
    'MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift',
    'MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift',
    'tests/ARLogic/main.swift'
) | ForEach-Object { Join-Path $repoPath $_ }
$executablePath = Join-Path $outputPath 'ar-logic-tests.exe'
& swiftc -swift-version 5 @sourcePaths -o $executablePath
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& $executablePath
exit $LASTEXITCODE
