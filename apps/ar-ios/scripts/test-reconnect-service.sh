#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

# The concrete service uses Combine and Apple URLSession APIs. Run on macOS.
command -v swiftc >/dev/null || { echo 'swiftc is required (macOS with Xcode).' >&2; exit 1; }
build_dir="$(mktemp -d "${TMPDIR:-/tmp}/ar-reconnect-tests.XXXXXXXX")"
trap 'rm -rf "$build_dir"' EXIT
transport=MachikaneAR.swiftpm/Sources/Networking/Transport
sources=(
  "$transport/Models.swift" "$transport/ProtocolMessages.swift" "$transport/GameplayProtocol.swift"
  "$transport/GameplayState.swift" "$transport/ConnectionWireValidation.swift"
  "$transport/DeviceControlPolicy.swift" "$transport/ConnectionStateMachine.swift"
  "$transport/ReconnectPolicy.swift" "$transport/SafeLogger.swift" "$transport/URLValidator.swift"
  "$transport/ServerClock.swift" "$transport/ServerConnectionService.swift"
  MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift
  MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift
  MachikaneAR.swiftpm/Sources/AR/FloorTrackingPolicy.swift
  MachikaneAR.swiftpm/Sources/Game/Filter.swift MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift
  MachikaneAR.swiftpm/Sources/Game/OfflineCue.swift MachikaneAR.swiftpm/Sources/Game/OfflineObservationReference.swift
  MachikaneAR.swiftpm/Sources/Game/OfflineVisualTimeline.swift MachikaneAR.swiftpm/Sources/Game/ProductionCoordinateStore.swift
  MachikaneAR.swiftpm/Sources/Game/ProductionInteraction.swift MachikaneAR.swiftpm/Sources/Game/GameState.swift
  MachikaneAR.swiftpm/Sources/Game/ProductionSession.swift MachikaneAR.swiftpm/Sources/Game/PrizmDebugPlayback.swift
  tests/reconnect-service/Runner.swift
)
swiftc -swift-version 5 -parse-as-library -D RECONNECT_FIXTURE "${sources[@]}" -o "$build_dir/reconnect-tests"
"$build_dir/reconnect-tests"
