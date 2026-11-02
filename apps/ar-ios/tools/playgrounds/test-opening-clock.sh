#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .build/opening-clock
swiftc -swift-version 5 MachikaneAR.swiftpm/Sources/Game/OpeningProgressClock.swift \
  tests/OpeningProgress/main.swift -o .build/opening-clock/opening-clock-tests
.build/opening-clock/opening-clock-tests
