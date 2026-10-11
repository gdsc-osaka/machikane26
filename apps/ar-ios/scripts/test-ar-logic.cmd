@echo off
setlocal
where swiftc >nul 2>nul
if errorlevel 1 (
  echo Swift compiler not found. Install Windows dependencies and Swift Toolchain:
  echo https://www.swift.org/install/windows/
  exit /b 1
)
pushd "%~dp0.." || exit /b 1
if not exist ".build\ci" mkdir ".build\ci"
swiftc -swift-version 5 ^
  "MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift" ^
  "MachikaneAR.swiftpm/Sources/Game/Filter.swift" ^
  "MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift" ^
  "MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift" ^
  "MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift" ^
  "MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift" ^
  "tests/ARLogic/main.swift" -o ".build\ci\ar-logic-tests.exe"
if errorlevel 1 (
  popd
  exit /b 1
)
".build\ci\ar-logic-tests.exe"
set "arTestExit=%errorlevel%"
popd
exit /b %arTestExit%
