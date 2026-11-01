#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
command -v swiftc >/dev/null || { echo 'swiftc is required (macOS with Xcode).' >&2; exit 1; }
build_dir="$(mktemp -d "${TMPDIR:-/tmp}/ar-qr-tests.XXXXXXXX")"
trap 'rm -rf "$build_dir"' EXIT
transport=MachikaneAR.swiftpm/Sources/Networking/Transport
sources=(
  "$transport/Models.swift" "$transport/ProtocolMessages.swift" "$transport/GameplayProtocol.swift"
  "$transport/GameplayState.swift" "$transport/ConnectionWireValidation.swift"
  "$transport/DeviceControlPolicy.swift" "$transport/ConnectionStateMachine.swift"
  "$transport/ReconnectPolicy.swift" "$transport/SafeLogger.swift" "$transport/URLValidator.swift"
  "$transport/ServerClock.swift" "$transport/ServerConnectionService.swift"
  "$transport/DeviceControlService.swift" tests/QRVisibility/Runner.swift
)
swiftc -swift-version 5 -parse-as-library -D RECONNECT_FIXTURE -D QR_VISIBILITY_FIXTURE "${sources[@]}" -o "$build_dir/qr-tests"
"$build_dir/qr-tests"
