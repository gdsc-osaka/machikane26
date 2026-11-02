import RealityKit
import UIKit
import simd

/// Floor observation X-Ray portal geometry and unknown substance model hierarchy.
///
/// Updated Dimensions (per Draft04 X-Ray specifications):
/// - Opening scan radius: 0.40m (diameter 80cm)
/// - Substance center depth: 0.25m (25cm below floor level)
/// - Substance radius: 0.24m (diameter 48cm)
/// - Scan boundary: Flat, thin scanning border flush with floor level (no physical rubble or raised rim).
public enum PortalGeometry {
    public static let openingRadius: Float = 0.40
    public static let outerOccluderRadius: Float = 4.0
    public static let bottomDepth: Float = 0.60
    public static let substanceRadius: Float = 0.24
    public static let substanceCenterDepth: Float = 0.25
    public static let scanBoundaryWidth: Float = 0.015
    private static let segments = 96

    // Material caching to avoid per-frame recreation
    private static var cachedFilterColor: UIColor?
    private static var cachedUnlitMaterial: UnlitMaterial?

    public static func makeRoot(
        occlusion: Bool = true,
        revealMask: Bool = false
    ) throws -> Entity {
        let root = Entity()
        root.name = "FLOOR_PORTAL_ROOT"

        // Invisible Floor Occlusion Mask with aperture
        if occlusion || revealMask {
            let maskMesh = try annulus(inner: openingRadius, outer: outerOccluderRadius, y: 0.001)
            let mask: ModelEntity
            if revealMask {
                mask = ModelEntity(mesh: maskMesh, materials: [UnlitMaterial(color: UIColor.magenta.withAlphaComponent(0.55))])
            } else {
                mask = ModelEntity(mesh: maskMesh, materials: [OcclusionMaterial()])
            }
            mask.name = "INVISIBLE_FLOOR_MASK_WITH_REAL_APERTURE"
            root.addChild(mask)
        }

        // Thin, flush scanning boundary indicator (flat at floor level, no raised physical rim)
        let scanBorder = ModelEntity(
            mesh: try annulus(inner: openingRadius, outer: openingRadius + scanBoundaryWidth, y: 0.002),
            materials: [UnlitMaterial(color: UIColor.cyan.withAlphaComponent(0.4))]
        )
        scanBorder.name = "SCAN_APERTURE_BORDER"
        root.addChild(scanBorder)
        root.addChild(OfflineCompass.makeInterruptedRing())
        root.addChild(OfflineCompass.makeEntity())

        // 3-layer Unknown Substance Hierarchy
        root.addChild(try AdoptedSurface.makeEntity())
        root.addChild(try AdoptedSurface.makeCavity())
        root.addChild(try AdoptedPeelParticles.makeEntity())

        // Calibration geometry belongs only to explicit mask-debug rendering.
        if revealMask { root.addChild(makeGroundReferenceMarker()) }

        return root
    }

    /// Unknown substance model hierarchy with constant dark base and peelable pattern overlays.
    public static func makeUnknownSubstanceHierarchy() throws -> Entity {
        let root = Entity()
        root.name = "UNKNOWN_SUBSTANCE_ROOT"
        root.position = SIMD3<Float>(0, -substanceCenterDepth, 0)

        // 1. Base Core Crystal (Constant deep bismuth/mineral dark base; never overridden by filter color)
        let coreMesh = MeshResource.generateSphere(radius: substanceRadius)
        let coreMat = SimpleMaterial(
            color: UIColor(red: 0.12, green: 0.12, blue: 0.16, alpha: 1.0),
            roughness: 0.4,
            isMetallic: true
        )
        let core = ModelEntity(mesh: coreMesh, materials: [coreMat])
        core.name = "SUBSTANCE_CORE"
        root.addChild(core)

        // 2. Pattern Root (Completely disabled when Filter == .none)
        let patternRoot = Entity()
        patternRoot.name = "PATTERN_ROOT"
        patternRoot.isEnabled = false // Hidden initially without filter
        root.addChild(patternRoot)

        // Placeholder star nodes (Generic placeholder geometry; not claiming adopted astronomical Centaurus connectivity)
        let starsRoot = Entity()
        starsRoot.name = "PLACEHOLDER_STARS_ROOT"
        let starMesh = MeshResource.generateSphere(radius: 0.005)
        let initialMat = UnlitMaterial(color: .cyan)

        for i in 0..<16 {
            let phi = Float(i) * 2.39996
            let y = 1.0 - (Float(i) / 15.0) * 2.0
            let rad = sqrt(max(0, 1.0 - y * y))
            let x = cos(phi) * rad
            let z = sin(phi) * rad
            let starPos = SIMD3<Float>(x, y, z) * (substanceRadius + 0.004)

            let starEntity = ModelEntity(mesh: starMesh, materials: [initialMat])
            starEntity.name = "STAR_\(i)"
            starEntity.position = starPos
            starsRoot.addChild(starEntity)
        }
        patternRoot.addChild(starsRoot)

        // Geometric outer surface band dimensions (visible outside opaque sphere, no interior penetration)
        let h: Float = 0.08
        let rBase = substanceRadius + 0.004
        let rAtH = sqrt(max(0, rBase * rBase - h * h))
        let bandThickness: Float = 0.008

        // 3. Pattern Overlay Layer A (Outer visible surface geometric bands at h = ±0.08; peeled off at Step 1)
        let overlayARoot = Entity()
        overlayARoot.name = "PATTERN_OVERLAY_A"
        let ringAMeshUpper = try annulus(inner: rAtH, outer: rAtH + bandThickness, y: h)
        let ringAMeshLower = try annulus(inner: rAtH, outer: rAtH + bandThickness, y: -h)
        let ringA1 = ModelEntity(mesh: ringAMeshUpper, materials: [initialMat])
        let ringA2 = ModelEntity(mesh: ringAMeshLower, materials: [initialMat])
        overlayARoot.addChild(ringA1)
        overlayARoot.addChild(ringA2)
        patternRoot.addChild(overlayARoot)

        // 4. Pattern Overlay Layer B (Outer visible surface geometric bands, rotated 90deg; peeled off at Step 2)
        let overlayBRoot = Entity()
        overlayBRoot.name = "PATTERN_OVERLAY_B"
        overlayBRoot.orientation = simd_quatf(angle: .pi / 2, axis: SIMD3<Float>(1, 0, 0))
        let ringBMeshUpper = try annulus(inner: rAtH, outer: rAtH + bandThickness, y: h)
        let ringBMeshLower = try annulus(inner: rAtH, outer: rAtH + bandThickness, y: -h)
        let ringB1 = ModelEntity(mesh: ringBMeshUpper, materials: [initialMat])
        let ringB2 = ModelEntity(mesh: ringBMeshLower, materials: [initialMat])
        overlayBRoot.addChild(ringB1)
        overlayBRoot.addChild(ringB2)
        patternRoot.addChild(overlayBRoot)

        return root
    }

    /// Dynamically updates substance layers and colors based on filter and puzzle step.
    /// Uses material caching to avoid allocations unless state has actually changed.
    public static func updateSubstanceVisuals(
        portalRoot: Entity,
        filter: MarkerFilter,
        step: Int,
        distance: Float = 1.1,
        peelingStep: Int? = nil,
        peel: Float = 0,
        openingTime: Float = 6.5,
        filterPass: OpticalFilterPass? = nil,
        observedAt: Date = Date(), offlineVisual: OfflineVisualSample = .init(), offlinePeelColor: Int = 0, offlineSmallGlow: Float = 0
    ) {
        AdoptedPeelParticles.update(root: portalRoot, step: peelingStep, fraction: peel, distance: distance)
        if AdoptedSurface.update(root: portalRoot, filter: filter, step: step, distance: distance, peelingStep: peelingStep, peel: peel, openingTime: openingTime, filterPass: filterPass, observedAt: observedAt, offlineVisual: offlineVisual, offlinePeelColor: offlinePeelColor, offlineSmallGlow: offlineSmallGlow) { return }
        // NOTE: Global filter/step early return removed so freshly recreated portal entities
        // receive initial visual setup correctly. ARSessionCoordinator caches per coordinator instance.

        guard let substance = portalRoot.findEntity(named: "UNKNOWN_SUBSTANCE_ROOT"),
              let patternRoot = substance.findEntity(named: "PATTERN_ROOT") else {
            return
        }

        // 1. Pattern Visibility Rule: Filter == .none hides all pattern layers
        if filter == .none {
            patternRoot.isEnabled = false
            return
        }

        // Filter is active: show pattern
        patternRoot.isEnabled = true

        // 2. Layer peeling based on step
        if let layerA = patternRoot.findEntity(named: "PATTERN_OVERLAY_A") {
            layerA.isEnabled = (step < 1)
        }
        if let layerB = patternRoot.findEntity(named: "PATTERN_OVERLAY_B") {
            layerB.isEnabled = (step < 2)
        }

        // 3. Step 3 placeholder star scale boost (visible intensity boost placeholder; actual Bloom pending)
        let isBoosted = (step >= 3 || filter == .purple)
        if let starsRoot = patternRoot.findEntity(named: "PLACEHOLDER_STARS_ROOT") {
            let starScale: Float = isBoosted ? 2.5 : 1.0
            for child in starsRoot.children {
                child.scale = SIMD3<Float>(repeating: starScale)
            }
        }

        // 4. Filter color calculation
        let tintColor: UIColor
        switch filter {
        case .none:
            tintColor = .clear
        case .blue:
            tintColor = UIColor(red: 0.15, green: 0.55, blue: 1.0, alpha: 0.9)
        case .red:
            tintColor = UIColor(red: 1.0, green: 0.25, blue: 0.25, alpha: 0.9)
        case .green:
            tintColor = UIColor(red: 0.2, green: 0.85, blue: 0.35, alpha: 0.9)
        case .yellow:
            tintColor = UIColor(red: 1.0, green: 0.85, blue: 0.2, alpha: 0.9)
        case .purple:
            // Step 3 Purple tint
            tintColor = UIColor(red: 0.90, green: 0.25, blue: 1.0, alpha: 1.0)
        }

        // Cache UnlitMaterial
        let material: UnlitMaterial
        if let cached = cachedUnlitMaterial, cachedFilterColor == tintColor {
            material = cached
        } else {
            material = UnlitMaterial(color: tintColor)
            cachedUnlitMaterial = material
            cachedFilterColor = tintColor
        }

        // Apply single filter tint to ALL active pattern components (stars, overlay A, overlay B)
        applyMaterialRecursively(entity: patternRoot, material: material)
    }

    private static func applyMaterialRecursively(entity: Entity, material: Material) {
        if let model = entity as? ModelEntity {
            model.model?.materials = [material]
        }
        for child in entity.children {
            applyMaterialRecursively(entity: child, material: material)
        }
    }

    public static func makeGroundReferenceMarker() -> Entity {
        let markerRoot = Entity()
        markerRoot.name = "GROUND_REFERENCE_MARKER"

        let dotMesh = MeshResource.generateBox(size: SIMD3<Float>(0.015, 0.001, 0.015))
        let dotMaterial = UnlitMaterial(color: UIColor.systemYellow)
        let dot = ModelEntity(mesh: dotMesh, materials: [dotMaterial])
        dot.position = SIMD3<Float>(0, 0.003, 0)
        markerRoot.addChild(dot)

        let armMeshX = MeshResource.generateBox(size: SIMD3<Float>(0.16, 0.001, 0.004))
        let armX = ModelEntity(mesh: armMeshX, materials: [dotMaterial])
        armX.position = SIMD3<Float>(0, 0.003, 0)
        markerRoot.addChild(armX)

        let armMeshZ = MeshResource.generateBox(size: SIMD3<Float>(0.004, 0.001, 0.16))
        let armZ = ModelEntity(mesh: armMeshZ, materials: [dotMaterial])
        armZ.position = SIMD3<Float>(0, 0.003, 0)
        markerRoot.addChild(armZ)

        return markerRoot
    }

    private static func annulus(inner: Float, outer: Float, y: Float) throws -> MeshResource {
        var positions: [SIMD3<Float>] = []
        var normals: [SIMD3<Float>] = []
        var indices: [UInt32] = []
        for i in 0..<segments {
            let a = Float(i) * 2 * Float.pi / Float(segments)
            let b = Float(i + 1) * 2 * Float.pi / Float(segments)
            let start = UInt32(positions.count)
            positions += [point(inner, y, a), point(inner, y, b), point(outer, y, b), point(outer, y, a)]
            normals += Array(repeating: SIMD3<Float>(0, 1, 0), count: 4)
            indices += [start, start + 1, start + 2, start, start + 2, start + 3]
        }
        return try mesh(positions, normals, indices)
    }

    private static func innerWall(radius: Float, top: Float, bottom: Float) throws -> MeshResource {
        var positions: [SIMD3<Float>] = []
        var normals: [SIMD3<Float>] = []
        var indices: [UInt32] = []
        for i in 0..<segments {
            let a = Float(i) * 2 * Float.pi / Float(segments)
            let b = Float(i + 1) * 2 * Float.pi / Float(segments)
            let middle = (a + b) / 2
            let start = UInt32(positions.count)
            positions += [point(radius, top, a), point(radius, bottom, a), point(radius, bottom, b), point(radius, top, b)]
            normals += Array(repeating: SIMD3<Float>(-cos(middle), 0, -sin(middle)), count: 4)
            indices += [start, start + 1, start + 2, start, start + 2, start + 3]
        }
        return try mesh(positions, normals, indices)
    }

    private static func disk(radius: Float, y: Float) throws -> MeshResource {
        var positions = [SIMD3<Float>(0, y, 0)]
        var normals = [SIMD3<Float>(0, 1, 0)]
        var indices: [UInt32] = []
        for i in 0...segments {
            let a = Float(i) * 2 * Float.pi / Float(segments)
            positions.append(point(radius, y, a))
            normals.append(SIMD3<Float>(0, 1, 0))
        }
        for i in 0..<segments {
            indices += [0, UInt32(i + 2), UInt32(i + 1)]
        }
        return try mesh(positions, normals, indices)
    }

    private static func point(_ r: Float, _ y: Float, _ a: Float) -> SIMD3<Float> {
        SIMD3<Float>(r * cos(a), y, r * sin(a))
    }

    private static func mesh(_ positions: [SIMD3<Float>], _ normals: [SIMD3<Float>], _ indices: [UInt32]) throws -> MeshResource {
        var descriptor = MeshDescriptor()
        descriptor.positions = MeshBuffers.Positions(positions)
        descriptor.normals = MeshBuffers.Normals(normals)
        descriptor.primitives = .triangles(indices)
        return try MeshResource.generate(from: [descriptor])
    }
}
