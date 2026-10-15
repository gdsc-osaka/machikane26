#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .build/ci/logs
sources=(
  MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift
  MachikaneAR.swiftpm/Sources/Game/Filter.swift
  MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift
  MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift
  tests/ARLogic/main.swift
)
swiftc -swift-version 5 "${sources[@]}" -o .build/ci/ar-logic-tests 2>&1 | tee .build/ci/logs/logic-compile.log
.build/ci/ar-logic-tests 2>&1 | tee .build/ci/logs/logic-tests.log
