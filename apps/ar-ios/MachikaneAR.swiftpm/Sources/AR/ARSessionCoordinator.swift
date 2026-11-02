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
    private var openingClock = OpeningProgressClock()
    private var lastOpeningReplayGeneration = 0
    private var interferencePrism = InterferencePrismPresentation()
    private var prismVisibilityBeforeInterference: [ObjectIdentifier: Bool] = [:]
    private var interferenceCentre: SIMD2<Float>?
    private var activeFloorDefinition: MarkerDefinition?

    // --- Tracking & Stability Filtering ---
    private var trackedImageIDs = Set<UUID>()
    private var latestImagePose: simd_float4x4?
    private var candidatePosition: SIMD3<Float>?
    private var candidateStart: Date?
    private var isMarkerTracked: Bool = false
    private var floorTracking = FloorTrackingState()
    private var startGate = ARStartGate()
    private var interruptionGate = ARInterruptionGate()
    private var cameraRequestPending = false
    private var minimumFrameTimestamp: TimeInterval = 0
    private var fixedFloorPosition: SIMD3<Float>?
    private var planeSnapHit: Bool?
    private var lastDiagnosticsPublish: Date = .distantPast
    private var lastCorrectionEnabled = true
    private var trackingStatus = "未取得"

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

    private var lastOfflineProjection = Date.distantPast
    private var offlineInterference:OfflineInterferencePostProcess?
    private var startRetryCount = 0
    private var lifecycleObservers: [NSObjectProtocol] = []

    init(gameState: GameState) {
        self.gameState = gameState
        self.lastObservedResetGeneration = gameState.resetGeneration
        super.init()
    }

    func attach(to arView: ARView) {
        guard self.arView == nil else { return }
        self.arView = arView
        startGate.attach()
        trace(.attached)
        trace(UIAccessibility.isGuidedAccessEnabled ? .guidedOn : .guidedOff)
        arView.automaticallyConfigureSession = false
        arView.session.delegateQueue = DispatchQueue.main
        arView.session.delegate = self
        installLifecycleObservers()
        do { offlineInterference=try OfflineInterferencePostProcess() } catch { gameState.setError("干渉の描画処理を初期化できません: \(error.localizedDescription)") }
        requestCameraAndStartIfNeeded()
    }

    func detach() {
        if let view=arView { offlineInterference?.detach(view:view) };offlineInterference=nil
        startGate.detach()
        interruptionGate.clear()
        trace(.detached)
        lifecycleObservers.forEach(NotificationCenter.default.removeObserver)
        lifecycleObservers.removeAll()
        clearFloorPortal()
        trace(.pauseOther)
        arView?.session.pause()
        trace(.pauseReturned)
        arView?.session.delegate = nil
        arView = nil
    }

    @discardableResult
    func checkResetGeneration(_ generation: Int) -> Bool {
        guard generation != lastObservedResetGeneration else { return false }
        lastObservedResetGeneration = generation
        handleSessionReset()
        return true
    }

    private func handleSessionReset() {
        if interruptionGate.deferResetIfInterrupted() {
            trace(.resetDeferred)
            invalidateFloorImage()
            updateState { state in
                state.setTrackingNormal(false)
                state.invalidateObservationPose()
            }
            return
        }
        pauseSession("TRACKING RESET")
        requestCameraAndStartIfNeeded()
    }

    private func installLifecycleObservers() {
        guard lifecycleObservers.isEmpty else { return }
        let center = NotificationCenter.default
        lifecycleObservers.append(center.addObserver(
            forName: UIApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.trace(.appDidBecomeActive)
            self?.requestCameraAndStartIfNeeded()
        })
        lifecycleObservers.append(center.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.trace(.appWillResign)
            guard let self else { return }
            if self.interruptionGate.isInterrupted { self.trace(.interruptionHolding) }
            else { self.pauseSession("TRACKING PAUSED") }
        })
        lifecycleObservers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.trace(.appDidEnterBackground)
        })
        lifecycleObservers.append(center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.trace(.appWillEnterForeground)
        })
        lifecycleObservers.append(center.addObserver(forName: UIAccessibility.guidedAccessStatusDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
            self?.trace(UIAccessibility.isGuidedAccessEnabled ? .guidedOn : .guidedOff)
        })
    }

    private func requestCameraAndStartIfNeeded() {
        trace(.cameraStartRequested)
        guard arView != nil, startGate.phase != .detached else { return }
        if interruptionGate.isInterrupted { trace(.interruptionHolding); return }
        if interruptionGate.consumeResetIfReady(isActive: UIApplication.shared.applicationState == .active) {
            pauseSession("TRACKING RESET")
        }
        if interruptionGate.hasDeferredReset { trace(.resetDeferred); return }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            trace(.cameraAuthorized)
            startSessionWhenReady()
        case .notDetermined:
            trace(.cameraUndetermined)
            guard !cameraRequestPending else { return }
            cameraRequestPending = true
            updateState { state in
                state.setDebugStatus("CAMERA PERMISSION REQUIRED")
                state.setTrackingNormal(false)
                state.setError(nil)
            }
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.cameraRequestPending = false
                    granted ? self.startSessionWhenReady() : self.fail("カメラの使用が許可されていません。設定でカメラを許可してください。")
                }
            }
        case .denied, .restricted:
            trace(.cameraDenied)
            fail("カメラの使用が許可されていません。設定でカメラを許可してください。")
        @unknown default:
            trace(.cameraDenied)
            fail("カメラの権限状態を確認できません。")
        }
    }

    private func startSessionWhenReady() {
        trace(.startRequested)
        guard let token = startGate.request() else { trace(.startIgnored); return }
        startRetryCount = 0
        attemptStart(token)
    }

    private func attemptStart(_ token: UUID) {
        guard startGate.permits(token) else { return }
        guard let arView else { return }
        guard UIApplication.shared.applicationState == .active, arView.window != nil else {
            if startRetryCount == 0 { trace(.startWait) }
            guard startRetryCount < 30 else {
                startGate.failed(token)
                trace(.startTimedOut)
                fail("ARビューの起動待機がタイムアウトしました。もう一度実行してください。")
                return
            }
            startRetryCount += 1
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                self?.attemptStart(token)
            }
            return
        }
        startRetryCount = 0
        startSession(token)
    }

    private func startSession(_ token: UUID) {
        guard startGate.permits(token) else { return }
        guard let arView else {
            fail("ARビューを初期化できませんでした。")
            return
        }
        guard ARWorldTrackingConfiguration.isSupported else {
            startGate.failed(token)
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
                minimumFrameTimestamp = arView.session.currentFrame?.timestamp ?? 0
                trace(.runRequested)
                arView.session.run(configuration, options: [.resetTracking, .removeExistingAnchors])
                startGate.started(token)
                trace(.runReturned)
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

            minimumFrameTimestamp = arView.session.currentFrame?.timestamp ?? 0
            trace(.runRequested)
            arView.session.run(configuration, options: [.resetTracking, .removeExistingAnchors])
            startGate.started(token)
            trace(.runReturned)
            updateState { state in
                state.setDebugStatus("TRACKING STARTING")
                state.setTrackingNormal(false)
                state.invalidateObservationPose()
                state.setError(nil)
            }
        } catch {
            startGate.failed(token)
            fail(error.localizedDescription)
        }
    }

    private func pauseSession(_ status: String) {
        guard startGate.phase != .detached else { return }
        let event: ARLifecycleTrace.Event
        switch status {
        case "TRACKING PAUSED": event = .pauseInactive
        case "TRACKING INTERRUPTED": event = .pauseInterruption
        case "TRACKING RESET": event = .pauseReset
        case "TRACKING ERROR": event = .pauseError
        default: event = .pauseOther
        }
        trace(event)
        startGate.pause()
        trackingStatus = status
        arView?.session.pause()
        trace(.pauseReturned)
        clearFloorPortal()
        trackedImageIDs.removeAll()
        updateState { state in
            state.setDebugStatus(status)
            state.setTrackingNormal(false)
            state.invalidateObservationPose()
        }
        publishDiagnostics(force: true)
    }

    // MARK: - ARSessionDelegate

    func session(_ session: ARSession, didUpdate frame: ARFrame) {
        ARLifecycleMonitor.shared.frame(timestamp: frame.timestamp, phase: startGate.phase.rawValue, accepted: false)
        guard startGate.phase == .running, !interruptionGate.isInterrupted, !interruptionGate.hasDeferredReset else { return }
        if checkResetGeneration(gameState.resetGeneration) { return }
        guard frame.timestamp > minimumFrameTimestamp else { return }
        ARLifecycleMonitor.shared.frame(timestamp: frame.timestamp, phase: startGate.phase.rawValue, accepted: true)
        minimumFrameTimestamp = frame.timestamp

        let observedAt = Date()
        if gameState.productionOpeningReplayGeneration != lastOpeningReplayGeneration {
            lastOpeningReplayGeneration = gameState.productionOpeningReplayGeneration
            openingClock.reset()
        }
        let prism = interferencePrism.update(mode: gameState.offlineVisual.mode,
            elapsed: gameState.offlineVisual.elapsed, finalPuzzleStep: gameState.finalPuzzleStep)
        if prism.replayOpening && gameState.productionModeEnabled {
            openingClock.reset()
            gameState.productionOpeningSeconds = 0
            gameState.setProductionOpeningComplete(false)
        }
        if let root = portalContentEntity { setPrismContentsHidden(prism.hidden, root: root) }
        if let view=arView { offlineInterference?.update(view:view,mode:gameState.offlineVisual.mode,elapsed:gameState.offlineVisual.elapsed,center:interferenceCentre) }
        let isNormal: Bool
        if case .normal = frame.camera.trackingState {
            isNormal = true
        } else {
            isNormal = false
        }
        updateState { $0.setTrackingNormal(isNormal) }

        guard isNormal else {
            _ = openingClock.update(timestamp: frame.timestamp, tracking: false)
            invalidateFloorImage()
            lastCameraPosition = nil
            lastCameraFrameTime = 0
            smoothedCameraSpeedMps = 0
            updateState { $0.invalidateObservationPose() }
            if let root=portalContentEntity { OfflineCompass.update(root:root,tracking:gameState) }
            publishDiagnostics()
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

        updateDiagnosticControls()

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
                let holeWorld = simd_mul(worldAnchor.transform, SIMD4<Float>(currentOffsetPosition,1))
                if let hole = view.project(SIMD3<Float>(holeWorld.x,holeWorld.y,holeWorld.z)) {
                    interferenceCentre = SIMD2(Float(hole.x/view.bounds.width), Float(hole.y/view.bounds.height))
                }
                updateState { state in
                    state.setProductionScreenCentre(point.map { SIMD2(Float($0.x/view.bounds.width),Float($0.y/view.bounds.height)) })
                }
            }

            gameState.offlineRenderDistanceMeters=OfflineObservationReference.pose(cameraPosition:camLocalPos,placementOffset:currentOffsetPosition,heightCM:0).distanceMeters
            let pose = OfflineObservationReference.pose(cameraPosition:camLocalPos,placementOffset:currentOffsetPosition,heightCM:gameState.offlineObservationHeightCM)
            updateState { state in
                state.updateObservationPose(pose: pose, timestamp: frame.timestamp, observedAt: observedAt)
            }
            let openingTime = Float(openingClock.update(timestamp: frame.timestamp,
                tracking: gameState.isObservationPoseValid,
                skip: OpeningProgressClock.shouldSkip(finalPuzzleStep: gameState.finalPuzzleStep, visualMode: gameState.offlineVisual.mode)))

            if OfflineVisualTimeline.projectsIdentification(mode: gameState.offlineVisual.mode), observedAt.timeIntervalSince(lastOfflineProjection) >= 1.0/30, let view=arView {
                lastOfflineProjection=observedAt
                gameState.offlineProjectionJSON=OfflineARProjection.json(view:view,anchor:worldAnchor.transform,offset:currentOffsetPosition,distance:gameState.offlineRenderDistanceMeters,yaw:pose.yawDegrees)
            }
            if let root=portalContentEntity { OfflineCompass.update(root:root,tracking:gameState) }

            // Update substance visuals ONLY when filter or step has changed to avoid material churning
            let currentFilter = gameState.currentFilter
            let currentStep = gameState.finalPuzzleStep
            if (gameState.productionModeEnabled && observedAt.timeIntervalSince(gameState.offlineLastMaterialDate ?? .distantPast) >= 1.0/30) || currentFilter != lastVisualFilter || currentStep != lastVisualStep {
                lastVisualFilter = currentFilter
                lastVisualStep = currentStep
                if let portalEntity = portalContentEntity {
                    if gameState.productionOpeningSeconds < 6.5 { gameState.productionOpeningSeconds=Double(min(6.5,openingTime)) }
                    if gameState.productionModeEnabled { updateState { $0.setProductionOpeningComplete(openingTime >= 6.5) } }
                    PortalGeometry.updateSubstanceVisuals(
                        portalRoot: portalEntity,
                        filter: currentFilter,
                        step: currentStep,
                        distance: gameState.offlineRenderDistanceMeters,
                        peelingStep: gameState.productionPeelingStep,
                        peel: gameState.productionPeel,
                        openingTime: gameState.productionModeEnabled ? openingTime : 6.5,
                        filterPass: gameState.productionFilterPass,
                        observedAt: observedAt, offlineVisual: gameState.offlineVisual, offlinePeelColor: gameState.offlinePeelColor, offlineSmallGlow: gameState.updateOfflineGlow(target: OfflineGlowPreview.target(normal: OfflineVisualTimeline.smallPuzzleGlow(yaw: pose.yawDegrees, elevation: pose.elevationDegrees, red: currentFilter == .red, enabled: gameState.offlineSmallPuzzleEnabled && openingTime >= 6.5 && gameState.isTrackingNormal && gameState.isObservationPoseValid), at: observedAt, eligible: OfflineGlowPreview.unavailableReason(red: currentFilter == .red, tracking: gameState.isTrackingNormal, poseValid: gameState.isObservationPoseValid, opening: openingTime >= 6.5, step: currentStep, peeling: gameState.productionPeelingStep != nil, mode: gameState.offlineVisual.mode) == nil),at:observedAt)
                    )
                    gameState.offlineLastMaterialDate=observedAt
                }
            }
        } else {
            _ = openingClock.update(timestamp: frame.timestamp, tracking: false)
            updateState { state in
                state.invalidateObservationPose()
                state.setProductionScreenCentre(nil)
            }
        }
        publishDiagnostics()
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
        guard startGate.phase == .running else { return }
        for anchor in anchors {
            trackedImageIDs.remove(anchor.identifier)
            switch floorTracking.remove(anchor.identifier) {
            case .imageLost:
                invalidateFloorImage()
            case .worldLost:
                clearFloorPortal(removeSessionAnchor: false)
                updateState { $0.setDebugStatus("固定位置が失われました。床マーカーを再スキャンしてください") }
            case .unrelated: break
            }
        }
        publishDiagnostics(force: true)
    }

    private func processAnchors(_ anchors: [ARAnchor]) {
        guard startGate.phase == .running, !interruptionGate.isInterrupted, !interruptionGate.hasDeferredReset else { return }
        for anchor in anchors {
            if anchor.identifier == floorTracking.worldAnchorID {
                floorWorldAnchor = anchor // Keep pose calculations in the same refined world frame as AnchorEntity.
            }
            guard let imageAnchor = anchor as? ARImageAnchor,
                  let name = imageAnchor.referenceImage.name,
                  let definition = loadedMarkers?.definitionsByName[name] else { continue }
            if definition.kind == .floor, let active = activeFloorDefinition, active.id != definition.id { continue }

            updateState { state in
                state.setDetectedMarker(definition.id)
                state.setError(nil)
            }

            if imageAnchor.isTracked {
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
                    if floorTracking.usableImageID == imageAnchor.identifier { invalidateFloorImage() }
                }
            }
        }
        publishDiagnostics()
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
            invalidateFloorImage()
            return
        }

        // Horizontal tilt check (must be placed on floor/table with tilt <= 15°)
        let normal = SIMD3<Float>(imageAnchor.transform.columns.1.x, imageAnchor.transform.columns.1.y, imageAnchor.transform.columns.1.z)
        let dot = max(-1, min(1, simd_dot(simd_normalize(normal), SIMD3<Float>(0, 1, 0))))
        let tilt = acos(dot) * 180 / Float.pi
        guard tilt <= 15 else {
            invalidateFloorImage()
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
        floorTracking.observeImage(imageAnchor.identifier)
        isMarkerTracked = true

        // If portal is not placed yet, wait 0.5s of stable pose to lock
        if floorWorldAnchor == nil, let started = candidateStart, now.timeIntervalSince(started) >= 0.5 {
            placeFloorPortal(imagePose: imageAnchor.transform, imageID: imageAnchor.identifier, definition: definition)
        }
    }

    // MARK: - Floor Portal Placement & Raycast Snapping

    private func placeFloorPortal(imagePose: simd_float4x4, imageID: UUID, definition: MarkerDefinition) {
        guard let arView else { return }
        guard var snappedTransform = snapToHorizontalPlane(imagePose: imagePose) else { return }
        let initialSnapHit = planeSnapHit
        if gameState.productionModeEnabled, let config = gameState.productionFloorConfiguration {
            let rotation = simd_float4x4(simd_quatf(angle: config.yawOffsetDegrees * .pi / 180, axis: SIMD3<Float>(0, 1, 0)))
            snappedTransform = snappedTransform * rotation
        }

        do {
            let portalGeometry = try PortalGeometry.makeRoot(occlusion: true, revealMask: false)
            // Diagnostic reference is separate from the occlusion mask and never appears by default.
            let reference = PortalGeometry.makeGroundReferenceMarker()
            reference.isEnabled = gameState.floorReferenceVisible
            portalGeometry.addChild(reference)
            clearFloorPortal()
            setPrismContentsHidden(InterferencePrismPresentation.hidesContents(mode: gameState.offlineVisual.mode,
                elapsed: gameState.offlineVisual.elapsed), root: portalGeometry)
            OfflineCompass.update(root: portalGeometry, tracking: gameState)
            let skipOpening = OpeningProgressClock.shouldSkip(finalPuzzleStep: gameState.finalPuzzleStep,
                                                               visualMode: gameState.offlineVisual.mode)
            let initialOpeningTime: Float
            if gameState.productionModeEnabled {
                initialOpeningTime = Float(openingClock.update(timestamp: 0, tracking: false, skip: skipOpening))
            } else {
                initialOpeningTime = 6.5
            }
            // Prepare the correct opening state before the portal enters the scene;
            // otherwise the default completed material can flash for one frame.
            PortalGeometry.updateSubstanceVisuals(
                portalRoot: portalGeometry,
                filter: gameState.currentFilter,
                step: gameState.finalPuzzleStep,
                distance: gameState.offlineRenderDistanceMeters,
                peelingStep: gameState.productionPeelingStep,
                peel: gameState.productionPeel,
                openingTime: initialOpeningTime,
                filterPass: gameState.productionFilterPass,
                offlineVisual: gameState.offlineVisual,
                offlinePeelColor: gameState.offlinePeelColor
            )
            if gameState.productionModeEnabled {
                gameState.productionOpeningSeconds = Double(initialOpeningTime)
                gameState.setProductionOpeningComplete(initialOpeningTime >= 6.5)
            }
            let anchor = ARAnchor(name: "FLOOR_PORTAL_\(definition.id)", transform: snappedTransform)
            let entity = AnchorEntity(anchor: anchor)
            arView.session.add(anchor: anchor)
            arView.scene.addAnchor(entity)
            portalGeometry.position = .zero
            entity.addChild(portalGeometry)

            floorWorldAnchor = anchor
            floorTracking.placedWorld(anchor.identifier)
            floorTracking.observeImage(imageID)
            latestImagePose = imagePose
            isMarkerTracked = true
            fixedFloorPosition = SIMD3(snappedTransform.columns.3.x,snappedTransform.columns.3.y,snappedTransform.columns.3.z)
            planeSnapHit = initialSnapHit
            floorAnchorEntity = entity
            portalContentEntity = portalGeometry
            interferenceCentre = nil
            activeFloorDefinition = definition
            currentOffsetPosition = .zero
            lastVisualFilter = gameState.currentFilter
            lastVisualStep = gameState.finalPuzzleStep

            updateState { state in
                state.setActiveFloorPortalId(definition.id)
                state.setDebugStatus("PORTAL LOCKED (\(definition.id))")
            }
        } catch {
            fail("観測孔の生成に失敗しました: \(error.localizedDescription)")
        }
    }

    private func setPrismContentsHidden(_ hidden: Bool, root: Entity) {
        for name in ["UNKNOWN_SUBSTANCE_ROOT", "ADOPTED_CAVITY"] {
            guard let entity = root.findEntity(named: name) else { continue }
            let id = ObjectIdentifier(entity)
            if hidden {
                if prismVisibilityBeforeInterference[id] == nil {
                    prismVisibilityBeforeInterference[id] = entity.isEnabled
                }
                if entity.isEnabled { entity.isEnabled = false }
            } else if let original = prismVisibilityBeforeInterference.removeValue(forKey: id) {
                entity.isEnabled = original
            }
        }
    }

    private func clearFloorPortal(removeSessionAnchor: Bool = true) {
        prismVisibilityBeforeInterference.removeAll()
        portalContentEntity = nil
        floorAnchorEntity?.removeFromParent()
        floorAnchorEntity = nil
        if removeSessionAnchor, let anchor = floorWorldAnchor {
            arView?.session.remove(anchor: anchor)
        }
        floorWorldAnchor = nil
        floorTracking.clearPlacement()
        fixedFloorPosition = nil
        openingClock.reset()
        interferenceCentre = nil
        offlineInterference?.resetCenter()
        activeFloorDefinition = nil
        currentOffsetPosition = .zero
        candidateStart = nil
        candidatePosition = nil
        latestImagePose = nil
        isMarkerTracked = false
        planeSnapHit = nil
        lastVisualFilter = nil
        lastVisualStep = nil
        lastCameraPosition = nil
        lastCameraFrameTime = 0
        smoothedCameraSpeedMps = 0.0

        updateState { state in
            state.setActiveFloorPortalId(nil)
            state.setProductionOpeningComplete(false)
            state.productionOpeningSeconds = 0
            state.setProductionScreenCentre(nil)
            state.invalidateObservationPose()
        }
    }

    private func invalidateFloorImage() {
        floorTracking.invalidateImage()
        latestImagePose = nil
        isMarkerTracked = false
        candidateStart = nil
        candidatePosition = nil
        planeSnapHit = nil
    }

    private func updateDiagnosticControls() {
        portalContentEntity?.findEntity(named: "GROUND_REFERENCE_MARKER")?.isEnabled = gameState.floorReferenceVisible
        if lastCorrectionEnabled != gameState.floorCorrectionEnabled {
            lastCorrectionEnabled = gameState.floorCorrectionEnabled
            if !lastCorrectionEnabled {
                currentOffsetPosition = .zero
                portalContentEntity?.position = .zero
            }
        }
    }

    private func publishDiagnostics(force: Bool = false) {
        let now = Date()
        guard force || now.timeIntervalSince(lastDiagnosticsPublish) >= 0.08 else { return }
        lastDiagnosticsPublish = now
        var snapshot = FloorTrackingDiagnostics()
        snapshot.session = startGate.phase.rawValue
        snapshot.tracking = trackingStatus
        snapshot.imageTracked = isMarkerTracked
        snapshot.worldPlaced = floorWorldAnchor != nil
        snapshot.cameraSpeed = smoothedCameraSpeedMps
        snapshot.offset = currentOffsetPosition
        snapshot.fixedPosition = fixedFloorPosition
        snapshot.cameraPosition = lastCameraPosition
        snapshot.planeSnapHit = planeSnapHit
        if let pose = latestImagePose {
            let p = SIMD3<Float>(pose.columns.3.x,pose.columns.3.y,pose.columns.3.z)
            snapshot.imagePosition = p
            if let fixed = fixedFloorPosition { snapshot.imageToFixedCM = simd_distance(p,fixed)*100 }
        }
        if let entity = floorAnchorEntity { snapshot.renderedPosition = entity.convert(position: currentOffsetPosition,to: nil) }
        updateState { $0.setFloorDiagnostics(snapshot) }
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
            planeSnapHit = !hits.isEmpty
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
        guard gameState.floorCorrectionEnabled, floorTracking.canCorrect,
              let worldAnchor = floorWorldAnchor,
              let latestPose = latestImagePose,
              isMarkerTracked,
              let targetWorld = snapToHorizontalPlane(imagePose: latestPose) else {
            return
        }

        let invAnchor = simd_inverse(worldAnchor.transform)
        let localTarget = simd_mul(invAnchor, targetWorld)
        let targetPos = SIMD3<Float>(localTarget.columns.3.x, localTarget.columns.3.y, localTarget.columns.3.z)

        currentOffsetPosition = FloorCorrection.next(current: currentOffsetPosition,target: targetPos,speed: smoothedCameraSpeedMps)
        portalContentEntity?.position = currentOffsetPosition
    }

    func session(_ session: ARSession, cameraDidChangeTrackingState camera: ARCamera) {
        guard startGate.phase == .running, !interruptionGate.isInterrupted, !interruptionGate.hasDeferredReset else { return }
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
        if status != trackingStatus {
            switch camera.trackingState {
            case .normal: trace(.trackingNormal)
            case .limited: trace(.trackingLimited)
            case .notAvailable: trace(.trackingUnavailable)
            @unknown default: trace(.trackingUnknown)
            }
        }
        updateState { state in
            state.setDebugStatus(status)
            state.setTrackingNormal(isNormal)
        }
        trackingStatus = status
        if !isNormal {
            _ = openingClock.update(timestamp: 0, tracking: false)
            invalidateFloorImage()
        }
    }

    func session(_ session: ARSession, didFailWithError error: Error) {
        guard arView?.session === session, startGate.phase != .detached else { return }
        trace(.sessionError((error as NSError).code))
        interruptionGate.clear()
        pauseSession("TRACKING ERROR")
        updateState { state in
            state.setTrackingNormal(false)
            state.invalidateObservationPose()
        }
        fail("ARセッションエラー: \(error.localizedDescription)")
    }

    func sessionWasInterrupted(_ session: ARSession) {
        guard arView?.session === session else { return }
        trace(.interrupted)
        guard interruptionGate.begin(phase: startGate.phase) else { return }
        trace(.interruptionHolding)
        trackingStatus = "TRACKING INTERRUPTED"
        invalidateFloorImage()
        updateState { state in
            state.setDebugStatus("TRACKING INTERRUPTED")
            state.setTrackingNormal(false)
            state.invalidateObservationPose()
        }
        publishDiagnostics(force: true)
    }

    func sessionInterruptionEnded(_ session: ARSession) {
        guard arView?.session === session else { return }
        trace(.interruptionEnded)
        guard interruptionGate.end() else { return }
        if UIApplication.shared.applicationState == .active {
            requestCameraAndStartIfNeeded()
        }
    }

    private func trace(_ event: ARLifecycleTrace.Event) {
        ARLifecycleMonitor.shared.event(event, phase: startGate.phase.rawValue)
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
