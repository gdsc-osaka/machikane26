import ARKit
import CoreGraphics
import Foundation
import ImageIO

enum MarkerLoaderError: LocalizedError {
    case noMarkersFound
    case missingResource(name: String)
    case unreadableResource(name: String)
    case invalidImage(name: String)

    var errorDescription: String? {
        switch self {
        case .noMarkersFound:
            return "利用可能なARマーカー画像が見つかりませんでした。"
        case let .missingResource(name):
            return "リソースが見つかりません: \(name).png"
        case let .unreadableResource(name):
            return "画像を読み込めません: \(name).png"
        case let .invalidImage(name):
            return "画像データが無効です: \(name).png"
        }
    }
}

struct LoadedMarkers {
    let images: Set<ARReferenceImage>
    let definitionsByName: [String: MarkerDefinition]
}

enum MarkerLoader {
    /// Swift Playgrounds App Playground executable targets expose this target's
    /// declared resources through the app's main bundle at runtime.
    private static func resourceURL(for name: String) -> URL? {
        if let url = Bundle.main.url(forResource: name, withExtension: "png") {
            return url
        }
        return Bundle.main.url(forResource: name, withExtension: "png", subdirectory: "Resources")
    }

    /// Loads all available markers declared in `MarkerDefinition.catalog` whose PNG assets are present.
    /// This allows adding new markers simply by adding a catalog entry and a PNG file in Resources.
    static func load(definitions: [MarkerDefinition] = MarkerDefinition.catalog) throws -> LoadedMarkers {
        var images = Set<ARReferenceImage>()
        var definitionsByName: [String: MarkerDefinition] = [:]

        for definition in definitions {
            guard let url = resourceURL(for: definition.resourceName) else {
                // If resource is not present in bundle, skip it (allows defining future catalog items ahead of time)
                continue
            }

            guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
                throw MarkerLoaderError.unreadableResource(name: definition.resourceName)
            }
            guard let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
                throw MarkerLoaderError.invalidImage(name: definition.resourceName)
            }

            let referenceImage = ARReferenceImage(
                cgImage,
                orientation: .up,
                physicalWidth: definition.physicalWidth
            )
            referenceImage.name = definition.id
            images.insert(referenceImage)
            definitionsByName[definition.id] = definition
        }

        guard !images.isEmpty else {
            throw MarkerLoaderError.noMarkersFound
        }

        return LoadedMarkers(images: images, definitionsByName: definitionsByName)
    }
}
