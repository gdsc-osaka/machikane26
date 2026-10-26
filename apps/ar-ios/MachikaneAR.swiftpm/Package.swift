// swift-tools-version: 5.9

import PackageDescription
import AppleProductTypes

let package = Package(
    name: "MachikaneAR",
    defaultLocalization: "en",
    platforms: [
        .iOS("16.0")
    ],
    products: [
        .iOSApplication(
            name: "MachikaneAR",
            targets: ["MachikaneAR"],
            bundleIdentifier: "com.example.machikane-ar",
            displayVersion: "1.0",
            bundleVersion: "1",
            appIcon: .placeholder(icon: .camera),
            accentColor: .presetColor(.red),
            supportedDeviceFamilies: [.pad],
            supportedInterfaceOrientations: [.portrait, .portraitUpsideDown, .landscapeLeft, .landscapeRight],
            capabilities: [
                .camera(purposeString: "床マーカーを認識してAR表示するためにカメラを使用します。")
            ],
            additionalInfoPlistContentFilePath: "Info.plist"
        )
    ],
    targets: [
        .executableTarget(
            name: "MachikaneAR",
            path: "Sources",
            resources: [
                .process("Resources"),
                .copy("MetalLibrary"),
                .copy("StopWaveHUD"),
                .copy("OfflineOverlay")
            ]
        )
    ]
)
