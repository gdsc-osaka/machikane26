#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p .build/ci/logs
root="$PWD"
cd MachikaneAR.swiftpm
xcodebuild -list -json 2>&1 | tee "$root/.build/ci/logs/playground-list.log"
xcodebuild -scheme MachikaneAR -configuration Debug -sdk iphoneos \
  -destination 'generic/platform=iOS' -derivedDataPath "$root/.build/ci/DerivedData" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY='' \
  build 2>&1 | tee "$root/.build/ci/logs/app-build.log"
cd "$root"
python3 - <<'PY' | tee .build/ci/logs/bundle-check.log
import plistlib
from pathlib import Path
app = Path('.build/ci/DerivedData/Build/Products/Debug-iphoneos/MachikaneAR.app')
info = plistlib.loads((app / 'Info.plist').read_bytes())
assert info.get('NSCameraUsageDescription'), 'Camera usage description missing'
assert info.get('UIDeviceFamily') == [2], 'Expected iPad-only app'
for source in Path('MachikaneAR.swiftpm/Sources/Resources').rglob('*'):
    if source.is_file():
        assert (app / source.name).is_file(), f'Missing bundled resource: {source.name}'
        print(f'Bundled: {source.name}')
print('Full unsigned App Playground build and bundle checks passed.')
PY
