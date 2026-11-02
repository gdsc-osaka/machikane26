import Foundation
import RealityKit
import Metal
import UIKit

/// The actual adopted 3,352-triangle surface. It is never replaced with a sphere on failure.
enum AdoptedSurface {
    private struct MeshData: Decodable { let positions: [Float]; let normals: [Float]; let uvs: [Float]? }
    private static var meshCache: MeshResource?
    private static var materialCache: CustomMaterial?
    private static var cavityCache: MeshResource?
    private static var cavityMaterial: CustomMaterial?
    private static var shaderLibraryCache: MTLLibrary?

    /// iPad Swift Playgrounds cannot build .metal source files. Load the bundled iOS library.
    private static func shaderLibrary() throws -> MTLLibrary {
        if let library = shaderLibraryCache { return library }
        guard let device = MTLCreateSystemDefaultDevice() else { throw NSError(domain: "AdoptedSurface", code: 3) }
        guard let url = Bundle.main.url(forResource: "adopted-surface", withExtension: "metallib", subdirectory: "MetalLibrary") else {
            throw NSError(domain: "AdoptedSurface", code: 4,
                userInfo: [NSLocalizedDescriptionKey: "Metalライブラリがありません。GitHub配布のSwiftPM専用ZIPを展開し直してください。"])
        }
        let library = try device.makeLibrary(URL: url)
        shaderLibraryCache = library
        return library
    }

    static func resource(_ name: String, _ ext: String) throws -> URL {
        if let url = Bundle.main.url(forResource: name, withExtension: ext) { return url }
        if let url = Bundle.main.url(forResource: name, withExtension: ext, subdirectory: "Resources") { return url }
        throw NSError(domain: "AdoptedSurface", code: 1, userInfo: [NSLocalizedDescriptionKey: "採用素材が見つかりません: \(name).\(ext)"])
    }
    private static func mesh(name: String, edgeMetadata: Bool) throws -> MeshResource {
        let data = try JSONDecoder().decode(MeshData.self, from: Data(contentsOf: resource(name, "json")))
        guard data.positions.count % 9 == 0, data.normals.count == data.positions.count else {
            throw NSError(domain: "AdoptedSurface", code: 2)
        }
        var positions: [SIMD3<Float>] = [], normals: [SIMD3<Float>] = [], uv: [SIMD2<Float>] = []
        for i in stride(from: 0, to: data.positions.count, by: 3) {
            positions.append(SIMD3(data.positions[i], data.positions[i + 2], -data.positions[i + 1]))
            normals.append(SIMD3(data.normals[i], data.normals[i + 2], -data.normals[i + 1]))
            let vertex = i / 3, triangle = vertex / 3, corner = vertex % 3
            if edgeMetadata { uv.append(SIMD2(Float(triangle) + (corner == 0 ? 0.25 : 0), corner == 1 ? 1 : 0)) }
            else if let coords = data.uvs { uv.append(SIMD2(coords[vertex * 2], coords[vertex * 2 + 1])) }
        }
        var descriptor = MeshDescriptor(name: name)
        descriptor.positions = MeshBuffers.Positions(positions)
        descriptor.normals = MeshBuffers.Normals(normals)
        if !uv.isEmpty { descriptor.textureCoordinates = MeshBuffers.TextureCoordinates(uv) }
        descriptor.primitives = .triangles((0..<positions.count).map(UInt32.init))
        return try MeshResource.generate(from: [descriptor])
    }
    static func makeEntity() throws -> Entity {
        if meshCache == nil { meshCache = try mesh(name: "adopted-mineral-mesh", edgeMetadata: true) }
        if materialCache == nil {
            let library = try shaderLibrary()
            let shader = CustomMaterial.SurfaceShader(named: "adopted_surface", in: library)
            var material = try CustomMaterial(surfaceShader: shader, lightingModel: .unlit)
            let texture = try TextureResource.load(contentsOf: resource("adopted-edge-data", "png"), options: .init(semantic: .raw))
            material.custom.texture = .init(texture)
            material.custom.value = SIMD4<Float>(1.1, 0, 0, 0.65)
            material.faceCulling = .none
            material.blending = .transparent(opacity: .init(floatLiteral: 1))
            materialCache = material
        }
        let root = Entity(); root.name = "UNKNOWN_SUBSTANCE_ROOT"
        let model = ModelEntity(mesh: meshCache!, materials: [materialCache!]); model.name = "ADOPTED_MINERAL"
        root.addChild(model)
        return root
    }
    static func makeCavity() throws -> Entity {
        if cavityCache == nil { cavityCache = try mesh(name: "adopted-cavity-mesh", edgeMetadata: false) }
        if cavityMaterial == nil {
            let library = try shaderLibrary()
            var material = try CustomMaterial(surfaceShader: .init(named: "adopted_cavity", in: library), lightingModel: .unlit)
            material.custom.texture = .init(try TextureResource.load(contentsOf: resource("adopted-cavity-color", "png"), options: .init(semantic: .color)))
            material.custom.value = SIMD4(6.5,0,0,0)
            material.faceCulling = .none
            material.blending = .transparent(opacity: .init(floatLiteral: 1))
            cavityMaterial = material
        }
        let entity = ModelEntity(mesh: cavityCache!, materials: [cavityMaterial!]); entity.name = "ADOPTED_CAVITY"
        return entity
    }
    @discardableResult
    static func update(root: Entity, filter: MarkerFilter, step: Int, distance: Float,
                       peelingStep: Int?, peel: Float, openingTime: Float = 6.5,
                       filterPass: OpticalFilterPass? = nil, observedAt: Date = Date(), offlineVisual: OfflineVisualSample = .init(), offlinePeelColor: Int = 0, offlineSmallGlow: Float = 0) -> Bool {
        guard let entity = root.findEntity(named: "ADOPTED_MINERAL") as? ModelEntity,
              var model = entity.model, var material = model.materials.first as? CustomMaterial else { return false }
        func index(_ filter: MarkerFilter) -> Float {
            switch filter { case .none: return 0; case .blue: return 1; case .red: return 2; case .green: return 3; case .yellow: return 4; case .purple: return 5 }
        }
        let extent = filterPass?.halfExtent(at: observedAt)
        var packed = index(filter) + (extent == nil ? 0 : 64 + 8 * index(filterPass!.target))
        // RealityKit's model sort group performs a depth pass before the wire
        // color pass. Keep the existing appearance on iOS 16/17, where this
        // API is unavailable. The shader flag suppresses only the transparent
        // wire-interior discard while this depth prepass is active.
        if #available(iOS 18.0, *) {
            if openingTime < 6.5 {
                if entity.components[ModelSortGroupComponent.self] == nil {
                    let group = ModelSortGroup(depthPass: .prePass)
                    entity.components.set(ModelSortGroupComponent(group: group, order: 0))
                }
                material.writesDepth = true
                material.readsDepth = true
                packed += 256
            } else {
                entity.components.remove(ModelSortGroupComponent.self)
            }
        }
        let a: Float = step >= 1 ? 1 : peelingStep == 1 ? peel : 0
        let b: Float = step >= 2 ? 1 : peelingStep == 2 ? peel : 0
        let d = distance.isFinite && distance > 0 ? max(0.5, min(2.5, distance)) : 1.1
        // Uniforms change projection distance only; projector yaw/elevation remain fixed.
        material.custom.value = SIMD4(d, step >= 3 ? 2 : a, b, packed + max(0, min(6.5, openingTime)) / 10)
        // Unlit shader uses roughness as a linear scalar, without UIColor/sRGB conversion.
        material.roughness = .init(floatLiteral: Float(extent ?? 0))
        material.metallic = .init(floatLiteral: Float(filterPass?.formedFraction ?? 0))
        material.custom.value.y = OfflineGlowPreview.packedY(original: material.custom.value.y, step: step, peeling: peelingStep != nil, glow: offlineSmallGlow)
        if extent == nil {
            let scanningStars = offlineVisual.mode != 5 && peelingStep == 3 && offlineVisual.finalScanProgress >= 0
            // Mode 5 is the brief HUD handover; mode 7 skips the identifying
            // patterns entirely once the chart has faded out.
            let materialMode = scanningStars ? 6 : (offlineVisual.mode == 5 && OfflineVisualTimeline.identificationOpacity(mode: 5, elapsed: offlineVisual.elapsed) <= 0 ? 7 : offlineVisual.mode)
            let materialTime = scanningStars ? offlineVisual.finalScanProgress : offlineVisual.elapsed
            material.roughness = .init(floatLiteral: Float(min(16,materialTime)/16))
            material.metallic = .init(floatLiteral: Float(materialMode+8*offlinePeelColor)/32)
        }
        model.materials = [material]; entity.model = model
        if let cavity = root.findEntity(named: "ADOPTED_CAVITY") as? ModelEntity,
           var component = cavity.model, var mat = component.materials.first as? CustomMaterial {
            mat.custom.value = SIMD4(openingTime,Float(offlineVisual.mode),Float(min(16,offlineVisual.elapsed)),0); component.materials = [mat]; cavity.model = component
        }
        return true
    }
}
