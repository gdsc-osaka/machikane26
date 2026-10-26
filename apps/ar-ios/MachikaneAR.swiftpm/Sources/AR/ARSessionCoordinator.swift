import ARKit
import AVFoundation
import RealityKit
import UIKit
import simd

final class ARSessionCoordinator: NSObject, ARSessionDelegate {
    private let gameState: GameState
    private weak var arView: ARView?
    private var loadedMarkers: LoadedMarkers?

    // --- Floor Portal World Anchoring & Geometry ---
    private var floorWorldAnchor: ARAnchor?
    private var floorAnchorEntity: AnchorEntity?
    private var portalContentEntity: Entity?
    private var portalOpenedAt: Date?
    private var activeFloorDefinition: MarkerDefinition?

    // --- Tracking & Stability Filtering ---
    private var trackedImageIDs = Set<UUID>()
    private var latestImagePose: simd_float4x4?
    private var candidatePosition: SIMD3<Float>?
    private var candidateStart: Date?
    private var isMarkerTracked: Bool = false

    // --- Motion-Masked Correction State ---
    private var currentOffsetPosition: SIMD3<Float> = .zero
    private var lastCameraPosition: SIMD3<Float>?
    private var lastCameraFrameTime: TimeInterval = 0
    private var smoothedCameraSpeedMps: Float = 0.0

    // --- Visual Cache ---
    private var lastVisualFilter: MarkerFilter?
    private var lastVisualStep: Int?

    // --- Reset Generation Tracking ---
    private var lastObservedResetGeneration: Int = 0

    private var startRetryCount = 0
    private var lifecycleObservers: [NSObjectProtocol] = []

    init(gameState: GameState) {
        self.gameState = gameState
        self.lastObservedResetGeneration = gameState.resetGeneration
        super.init()
    }

    func attach(to arView: ARView) {
        self.arView = arView
        arView.automaticallyConfigureSession = false
        arView.session.delegateQueue = DispatchQueue.main
        arView.session.delegate = self
        installLifecycleObservers()
        requestCameraAndStartIfNeeded()
    }

    func detach() {
        lifecycleObservers.forEach(NotificationCenter.default.removeObserver)
        lifecycleObservers.removeAll()
        clearFloorPortal()
        arView?.session.pause()
        arView?.session.delegate = nil
        arView = nil
    }

    func checkResetGeneration(_ generation: Int) {
        guard generation != lastObservedResetGeneration else { return }
        lastObservedResetGeneration = generation
        handleSessionReset()
    }

    private func handleSessionReset() {
        clearFloorPortal()
        trackedImageIDs.removeAll()
        lastVisualFilter = nil
        lastVisualStep = nil
        updateState { state in
            state.setTrackingNormal(false)
            state.invalidateObservationPose()
        }
        startSession()
    }

    private func installLifecycleObservers() {
        guard lifecycleObservers.isEmpty else { return }
        let center = NotificationCenter.default
        lifecycleObservers.append(center.addObserver(
            forName: UIApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.requestCameraAndStartIfNeeded()
        })
        lifecycleObservers.append(center.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.arView?.session.pause()
            self?.updateState { state in
                state.setDebugStatus("TRACKING PAUSED")
                state.setTrackingNormal(false)
                state.invalidateObservationPose()
            }
        })
    }

    private func requestCameraAndStartIfNeeded() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            startSessionWhenReady()
        case .notDetermined:
            updateState { state in
                state.setDebugStatus("CAMERA PERMISSION REQUIRED")
                state.setTrackingNormal(false)
                state.setError(nil)
            }
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self else { return }
                    granted ? self.startSessionWhenReady() : self.fail("カメラの使用が許可されていません。設定でカメラを許可してください。")
                }
            }
        case .denied, .restricted:
            fail("カメラの使用が許可されていません。設定でカメラを許可してください。")
        @unknown default:
            fail("カメラの権限状態を確認できません。")
        }
    }

    private func startSessionWhenReady() {
        guard let arView else { return }
        guard UIApplication.shared.applicationState == .active, arView.window != nil else {
            guard startRetryCount < 30 else {
                fail("ARビューの起動待機がタイムアウトしました。もう一度実行してください。")
                return
            }
            startRetryCount += 1
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                self?.startSessionWhenReady()
            }
            return
        }
        startRetryCount = 0
        startSession()
    }

    private func startSession() {
        guard let arView else {
            fail("ARビューを初期化できませんでした。")
            return
        }
        guard ARWorldTrackingConfiguration.isSupported else {
            fail("このiPadではARWorldTrackingを利用できません。ARKit対応機種で実行してください。")
            return
        }

        do {
            let definitions = gameState.productionModeEnabled
                ? MarkerDefinition.productionFloor(gameState.productionFloorConfiguration) : MarkerDefinition.catalog
            if gameState.productionModeEnabled && definitions.isEmpty {
                loadedMarkers = nil
                clearFloorPortal()
                let configuration = ARWorldTrackingConfiguration()
                configuration.planeDetection = [.horizontal]
                arView.session.run(configuration, options: [.resetTracking, .removeExistingAnchors])
                updateState { $0.setDebugStatus("床マーカーの印刷実寸と地点を設定してください") }
                return
            }
            let markers = try MarkerLoader.load(definitions: definitions)
            loadedMarkers = markers
            trackedImageIDs.removeAll()
            clearFloorPortal()

            let configuration = ARWorldTrackingConfiguration()
            configuration.detectionImages = markers.images
            configuration.maximumNumberOfTrackedImages = markers.images.count
            configuration.isLightEstimationEnabled = true
            // Enable horizontal plane detection for Raycast surface snapping
            configuration.planeDetection = [.horizontal]

            arView.session.run(configuration, options: [.resetTracking, .removeExistingAnchors])
            updateState { state in
                state.setDebugStatus("TRACKING STARTING")
                state.setTrackingNormal(false)
                state.invalidateObservationPose()
                state.setError(nil)
            }
        } catch {
            fail(error.localizedDescription)
        }
    }

    // MARK: - ARSessionDelegate

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        checkResetGeneration(gameState.resetGeneration)

        let observedAt = Date()
        let isNormal: Bool
        if case .normal = frame.camera.trackingState {
            isNormal = true
        } else {
            isNormal = false
        }
        updateState { $0.setTrackingNormal(isNormal) }

        guard isNormal else {
            updateState { $0.invalidateObservationPose() }
            return
        }

        // Calculate camera speed with EMA filter for motion-masked tracking
        let camPos = SIMD3<Float>(
            frame.camera.transform.columns.3.x,
            frame.camera.transform.columns.3.y,
            frame.camera.transform.columns.3.z
        )
        if lastCameraFrameTime > 0 {
            let dt = Float(max(0.001, frame.timestamp - lastCameraFrameTime))
            if let lastPos = lastCameraPosition {
                let instSpeed = simd_distance(camPos, lastPos) / dt
                smoothedCameraSpeedMps = smoothedCameraSpeedMps * 0.75 + instSpeed * 0.25
            }
        }
        lastCameraPosition = camPos
        lastCameraFrameTime = frame.timestamp

        // Velocity-gated correction update (applied prior to relative angle calculation)
        updateSmoothCorrection()

        // Feed real-time relative observation pose to GameState
        // Marker-local yaw computation: transform world camera into anchor-local space,
        // and substance local center = currentOffsetPosition + [0, -depth, 0]
        if let worldAnchor = floorWorldAnchor {
            let invAnchor = simd_inverse(worldAnchor.transform)
            let camWorld4 = SIMD4<Float>(camPos.x, camPos.y, camPos.z, 1.0)
            let camLocal4 = simd_mul(invAnchor, camWorld4)
            let camLocalPos = SIMD3<Float>(camLocal4.x, camLocal4.y, camLocal4.z)

            let localSubstanceCenter = currentOffsetPosition + SIMD3<Float>(0, -PortalGeometry.substanceCenterDepth, 0)
            if gameState.productionModeEnabled, let view = arView, view.bounds.width > 0, view.bounds.height > 0 {
                let world = simd_mul(worldAnchor.transform, SIMD4<Float>(localSubstanceCenter,1))
                let point = view.project(SIMD3<Float>(world.x,world.y,world.z))
                updateState { state in
                    state.setProductionScreenCentre(point.map { SIMD2(Float($0.x/view.bounds.width),Float($0.y/view.bounds.height)) })
                }
            }

            let pose = AngleCalculator.computePose(substanceCenter: localSubstanceCenter, cameraPosition: camLocalPos)
            updateState { state in
                state.updateObservationPose(pose: pose, timestamp: frame.timestamp, observedAt: observedAt)
            }

            // Update substance visuals ONLY when filter or step has changed to avoid material churning
            let currentFilter = gameState.currentFilter
            let currentStep = gameState.finalPuzzleStep
            if gameState.productionModeEnabled || currentFilter != lastVisualFilter || currentStep != lastVisualStep {
                lastVisualFilter = currentFilter
                lastVisualStep = currentStep
                if let portalEntity = portalContentEntity {
                    let openingTime = Float(portalOpenedAt.map { observedAt.timeIntervalSince($0) } ?? 0)
                    if gameState.productionModeEnabled { updateState { $0.setProductionOpeningComplete(openingTime >= 6.5) } }
                    PortalGeometry.updateSubstanceVisuals(
                        portalRoot: portalEntity,
                        filter: currentFilter,
                        step: currentStep,
                        distance: gameState.relativeDistanceMeters,
                        peelingStep: gameState.productionPeelingStep,
                        peel: gameState.productionPeel,
                        openingTime: gameState.productionModeEnabled ? openingTime : 6.5,
                        filterPass: gameState.productionFilterPass,
                        observedAt: observedAt
                    )
                }
            }
        } else {
            updateState { state in
                state.invalidateObservationPose()
                state.setProductionScreenCentre(nil)
            }
        }
    }

    func session(_ session: ARSession, didAdd anchors: [ARAnchor]) {
        processAnchors(anchors)
    }

    func session(_ session: ARSession, didUpdate anchors: [ARAnchor]) {
        processAnchors(anchors)
    }

    func session(_ session: ARSession, didRemove anchors: [ARAnchor]) {
        guard Thread.isMainThread else {
            DispatchQueue.main.async { [weak self] in self?.session(session, didRemove: anchors) }
            return
        }
        for anchor in anchors {
            trackedImageIDs.remove(anchor.identifier)
        }
    }

    private func processAnchors(_ anchors: [ARAnchor]) {
        for anchor in anchors {
            guard let imageAnchor = anchor as? ARImageAnchor,
                  let name = imageAnchor.referenceImage.name,
                  let definition = loadedMarkers?.definitionsByName[name] else { continue }

            updateState { state in
                state.setDetectedMarker(definition.id)
                state.setError(nil)
            }

            if imageAnchor.isTracked {
                isMarkerTracked = true
                let newlyTracked = trackedImageIDs.insert(imageAnchor.identifier).inserted

                switch definition.kind {
                case .floor:
                    handleFloorMarker(imageAnchor, definition: definition)

                case .filter:
                    if newlyTracked {
                        handleFilterMarker(definition: definition)
                    }

                case .poster:
                    if newlyTracked {
                        handlePosterMarker(definition: definition)
                    }
                }
            } else {
                trackedImageIDs.remove(imageAnchor.identifier)
                if definition.kind == .floor {
                    isMarkerTracked = false
                    candidateStart = nil
                    candidatePosition = nil
                    latestImagePose = nil
                }
            }
        }
    }

    // MARK: - Marker Kind Handlers (Polymorphic TODO 1-1)

    private func handleFilterMarker(definition: MarkerDefinition) {
        guard let payload = definition.payloadId else { return }
        switch payload.lowercased() {
        case "blue":
            updateState { $0.detectFilter(.blue) }
        case "red":
            updateState { $0.detectFilter(.red) }
        case "green":
            updateState { $0.detectFilter(.green) }
        case "yellow":
            updateState { $0.detectFilter(.yellow) }
        default:
            break
        }
    }

    private func handlePosterMarker(definition: MarkerDefinition) {
        updateState { state in
            state.setDebugStatus("POSTER DETECTED: \(definition.id)")
        }
    }

    private func handleFloorMarker(_ imageAnchor: ARImageAnchor, definition: MarkerDefinition) {
        guard case .normal = arView?.session.currentFrame?.camera.trackingState else {
            candidateStart = nil
            candidatePosition = nil
            latestImagePose = nil
            return
        }

        // Horizontal tilt check (must be placed on floor/table with tilt <= 15°)
        let normal = SIMD3<Float>(imageAnchor.transform.columns.1.x, imageAnchor.transform.columns.1.y, imageAnchor.transform.columns.1.z)
        let dot = max(-1, min(1, simd_dot(simd_normalize(normal), SIMD3<Float>(0, 1, 0))))
        let tilt = acos(dot) * 180 / Float.pi
        guard tilt <= 15 else {
            candidateStart = nil
            candidatePosition = nil
            latestImagePose = nil
            updateState { $0.setDebugStatus("TILTED: \(Int(tilt))° (KEEP FLAT)") }
            return
        }

        let pos = SIMD3<Float>(imageAnchor.transform.columns.3.x, imageAnchor.transform.columns.3.y, imageAnchor.transform.columns.3.z)
        let now = Date()

        if let previous = candidatePosition, simd_distance(previous, pos) > 0.03 {
            candidateStart = now
            candidatePosition = pos
        } else if candidateStart == nil {
            candidateStart = now
            candidatePosition = pos
        }

        latestImagePose = imageAnchor.transform

        // If portal is not placed yet, wait 0.5s of stable pose to lock
        if floorWorldAnchor == nil, let started = candidateStart, now.timeIntervalSince(started) >= 0.5 {
            placeFloorPortal(imagePose: imageAnchor.transform, definition: definition)
        }
    }

    // MARK: - Floor Portal Placement & Raycast Snapping

    private func placeFloorPortal(imagePose: simd_float4x4, definition: MarkerDefinition) {
        guard let arView else { return }
        guard var snappedTransform = snapToHorizontalPlane(imagePose: imagePose) else { return }
        if gameState.productionModeEnabled, let config = gameState.productionFloorConfiguration {
            let rotation = simd_float4x4(simd_quatf(angle: config.yawOffsetDegrees * .pi / 180, axis: SIMD3<Float>(0, 1, 0)))
            snappedTransform = snappedTransform * rotation
        }

        clearFloorPortal()

        let anchor = ARAnchor(name: "FLOOR_PORTAL_\(definition.id)", transform: snappedTransform)
        let entity = AnchorEntity(anchor: anchor)
        arView.session.add(anchor: anchor)
        arView.scene.addAnchor(entity)

        do {
            let portalGeometry = try PortalGeometry.makeRoot(occlusion: true, revealMask: false)
            portalGeometry.position = .zero
            entity.addChild(portalGeometry)

            floorWorldAnchor = anchor
            floorAnchorEntity = entity
            portalContentEntity = portalGeometry
            portalOpenedAt = Date()
            activeFloorDefinition = definition
            currentOffsetPosition = .zero
            lastVisualFilter = gameState.currentFilter
            lastVisualStep = gameState.finalPuzzleStep

            PortalGeometry.updateSubstanceVisuals(
                portalRoot: portalGeometry,
                filter: gameState.currentFilter,
                step: gameState.finalPuzzleStep
            )

            updateState { state in
                state.setActiveFloorPortalId(definition.id)
                state.setDebugStatus("PORTAL LOCKED (\(definition.id))")
            }
        } catch {
            fail("観測孔の生成に失敗しました: \(error.localizedDescription)")
        }
    }

    private func clearFloorPortal() {
        portalContentEntity = nil
        floorAnchorEntity?.removeFromParent()
        floorAnchorEntity = nil
        if let anchor = floorWorldAnchor {
            arView?.session.remove(anchor: anchor)
        }
        floorWorldAnchor = nil
        activeFloorDefinition = nil
        currentOffsetPosition = .zero
        candidateStart = nil
        candidatePosition = nil
        latestImagePose = nil
        isMarkerTracked = false
        lastVisualFilter = nil
        lastVisualStep = nil
        lastCameraPosition = nil
        lastCameraFrameTime = 0
        smoothedCameraSpeedMps = 0.0

        updateState { state in
            state.setActiveFloorPortalId(nil)
            state.invalidateObservationPose()
        }
    }

    /// Casts a ray from camera through image 3D coordinate onto physical horizontal plane
    /// to eliminate single-camera perspective depth ambiguity.
    private func snapToHorizontalPlane(imagePose: simd_float4x4) -> simd_float4x4? {
        let rawX = SIMD3<Float>(imagePose.columns.0.x, 0, imagePose.columns.0.z)
        guard simd_length(rawX) > 0.1 else { return nil }
        let x = simd_normalize(rawX)
        let y = SIMD3<Float>(0, 1, 0)
        let z = simd_cross(x, y)

        var finalPos = SIMD3<Float>(imagePose.columns.3.x, imagePose.columns.3.y, imagePose.columns.3.z)

        if let view = arView, let frame = view.session.currentFrame {
            let camPos = SIMD3<Float>(
                frame.camera.transform.columns.3.x,
                frame.camera.transform.columns.3.y,
                frame.camera.transform.columns.3.z
            )
            let rayDir = simd_normalize(finalPos - camPos)
            let query = ARRaycastQuery(
                origin: camPos,
                direction: rayDir,
                allowing: .estimatedPlane,
                alignment: .horizontal
            )
            let hits = view.session.raycast(query)
            if let hit = hits.first {
                finalPos = SIMD3<Float>(
                    hit.worldTransform.columns.3.x,
                    hit.worldTransform.columns.3.y,
                    hit.worldTransform.columns.3.z
                )
            }
        }

        var transform = matrix_identity_float4x4
        transform.columns.0 = SIMD4<Float>(x, 0)
        transform.columns.1 = SIMD4<Float>(y, 0)
        transform.columns.2 = SIMD4<Float>(z, 0)
        transform.columns.3 = SIMD4<Float>(finalPos, 1)
        return transform
    }

    /// Motion-masked velocity-gated tracking correction.
    /// Prevents portal sliding when still (< 0.04m/s) and blends correction smoothly during movement.
    private func updateSmoothCorrection() {
        guard let worldAnchor = floorWorldAnchor,
              let latestPose = latestImagePose,
              isMarkerTracked,
              let targetWorld = snapToHorizontalPlane(imagePose: latestPose) else {
            return
        }

        let invAnchor = simd_inverse(worldAnchor.transform)
        let localTarget = simd_mul(invAnchor, targetWorld)
        let targetPos = SIMD3<Float>(localTarget.columns.3.x, localTarget.columns.3.y, localTarget.columns.3.z)

        // Ignore large jumps (> 35cm) as tracking noise
        guard simd_length(targetPos) < 0.35 else { return }

        let stillThreshold: Float = 0.04
        let activeSpeed: Float = 0.22
        // Freeze correction when still (< 0.04m/s) to prevent portal sliding
        guard smoothedCameraSpeedMps >= stillThreshold else {
            // Camera is stationary: do not slide portal
            return
        }

        let speedRatio = min(1.0, (smoothedCameraSpeedMps - stillThreshold) / (activeSpeed - stillThreshold))
        let baseAlpha: Float = 0.06
        let dynamicAlpha = baseAlpha * speedRatio

        let diff = targetPos - currentOffsetPosition
        let dist = simd_length(diff)
        if dist > 0.0005 {
            let maxStep: Float = 0.003
            let step = min(dist * dynamicAlpha, maxStep)
            currentOffsetPosition += simd_normalize(diff) * step
            portalContentEntity?.position = currentOffsetPosition
        }
    }

    func session(_ session: ARSession, cameraDidChangeTrackingState camera: ARCamera) {
        let isNormal: Bool
        let status: String
        switch camera.trackingState {
        case .normal:
            status = "TRACKING NORMAL"
            isNormal = true
        case let .limited(reason):
            status = "TRACKING LIMITED: \(reason.description.uppercased())"
            isNormal = false
        case .notAvailable:
            status = "TRACKING UNAVAILABLE"
            isNormal = false
        @unknown default:
            status = "TRACKING UNKNOWN"
            isNormal = false
        }
        updateState { state in
            state.setDebugStatus(status)
            state.setTrackingNormal(isNormal)
        }
    }

    func session(_ session: ARSession, didFailWithError error: Error) {
        updateState { state in
            state.setTrackingNormal(false)
            state.invalidateObservationPose()
        }
        fail("ARセッションエラー: \(error.localizedDescription)")
    }

    func sessionWasInterrupted(_ session: ARSession) {
        updateState { state in
            state.setDebugStatus("TRACKING INTERRUPTED")
            state.setTrackingNormal(false)
            state.invalidateObservationPose()
        }
    }

    func sessionInterruptionEnded(_ session: ARSession) {
        DispatchQueue.main.async { [weak self] in self?.startSessionWhenReady() }
    }

    private func updateState(_ update: @escaping (GameState) -> Void) {
        guard arView != nil else { return }
        let generation = self.lastObservedResetGeneration
        if Thread.isMainThread {
            guard self.arView != nil, self.gameState.resetGeneration == generation else { return }
            update(self.gameState)
        } else {
            DispatchQueue.main.async { [weak self] in
                guard let self, self.arView != nil, self.gameState.resetGeneration == generation else { return }
                update(self.gameState)
            }
        }
    }

    private func fail(_ message: String) {
        updateState { state in
            state.setDebugStatus("ERROR")
            state.setTrackingNormal(false)
            state.setError(message)
        }
    }
}

private extension ARCamera.TrackingState.Reason {
    var description: String {
        switch self {
        case .initializing: return "INITIALIZING"
        case .excessiveMotion: return "EXCESSIVE MOTION"
        case .insufficientFeatures: return "INSUFFICIENT FEATURES"
        case .relocalizing: return "RELOCALIZING"
        @unknown default: return "UNKNOWN"
        }
    }
}
