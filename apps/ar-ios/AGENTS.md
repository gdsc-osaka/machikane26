# AR client instructions

Read [AR班_TODO.md](AR班_TODO.md) in full before working here. Preserve existing assets and uncommitted work. Do not mark a TODO complete without verifying its completion conditions. The shared [protocol](../../packages/protocol/docs/message-catalog.md) is the wire contract; Mock behavior is not server integration evidence.

## iPad delivery

The user requires a downloadable ZIP containing only the `MachikaneAR.swiftpm/` folder when sharing updates through GitHub. Use `node tools/playgrounds/package-ipad.mjs --out <directory>` after committing the app; it exports exact Git bytes and checks the bundled Metal library. Attach the verified ZIP to a release in the personal repository and provide the download link. Keep the team repository at PR scope and do not add or change its CI workflows/scripts.

Do not place raw `.metal` files in the iPad app. Keep editable shader text in `Sources/Resources/adopted-surface.metal.txt`; compile it on macOS with `bash tools/playgrounds/compile-metal-library.sh`, then commit the matching `Sources/MetalLibrary/` binary and metadata. Xcode build success is not evidence of Swift Playgrounds import or device runtime success.
