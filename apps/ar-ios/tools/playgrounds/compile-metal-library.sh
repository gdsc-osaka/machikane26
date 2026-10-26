#!/bin/bash
# Run on macOS with Xcode. Never put raw .metal files back into the iPad app package.
set -euo pipefail
cd "$(dirname "$0")/../.."
source_file=MachikaneAR.swiftpm/Sources/Resources/adopted-surface.metal.txt
library_dir=MachikaneAR.swiftpm/Sources/MetalLibrary
mkdir -p "$library_dir" .build/metal-library
sdk=$(xcrun --sdk iphoneos --show-sdk-path)
xcrun --sdk iphoneos metal -c -target air64-apple-ios16.0 -isysroot "$sdk" \
  -x metal "$source_file" -o .build/metal-library/adopted-surface.air
xcrun --sdk iphoneos metallib .build/metal-library/adopted-surface.air \
  -o "$library_dir/adopted-surface.metallib"
python3 - <<'PY'
import hashlib,json,subprocess
from pathlib import Path
source=Path('MachikaneAR.swiftpm/Sources/Resources/adopted-surface.metal.txt')
folder=Path('MachikaneAR.swiftpm/Sources/MetalLibrary')
lib=folder/'adopted-surface.metallib'
assert lib.read_bytes()[:4]==b'MTLB'
for name in [b'adopted_surface',b'adopted_cavity']:
    assert name in lib.read_bytes(),f'Missing shader symbol: {name!r}'
manifest=dict(formatVersion=1,platform='iphoneos',minimumIOS='16.0',
    source='Sources/Resources/adopted-surface.metal.txt',sourceSHA256=hashlib.sha256(source.read_bytes()).hexdigest(),
    librarySHA256=hashlib.sha256(lib.read_bytes()).hexdigest(),
    functions=['adopted_surface','adopted_cavity'],
    xcode=subprocess.check_output(['xcodebuild','-version'],text=True).strip(),
    target='air64-apple-ios16.0')
(folder/'adopted-surface-library.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(json.dumps(manifest,indent=2))
PY
