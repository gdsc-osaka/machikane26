#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .build/ar-lifecycle-diag
swiftc -swift-version 5 MachikaneAR.swiftpm/Sources/Game/ARLifecycleTrace.swift \
  tests/ARLifecycleTrace/main.swift -o .build/ar-lifecycle-diag/test
.build/ar-lifecycle-diag/test
