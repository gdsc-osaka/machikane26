import Foundation
import Combine

/// Legacy AR coordinator consumes tracking facts from GameState. It never owns transport progression.
private final class TrackingOnlyClient: GameServerClient {
    var eventHandler: ((ServerEventEnvelope) -> Void)?
    var outboundLog: [ClientEventRecord] { [] }
    func start(sessionId: String, teamId: String) {}
    func stop() {}
    func send(_ event: ClientEvent) {}
}

@MainActor
public final class ProductionSession: ObservableObject {
    public let connection = ServerConnectionService()
    public let tracking = GameState(serverClient: TrackingOnlyClient())
    @Published public private(set) var communication = ARCommunicationState()
    @Published public private(set) var isDebugPreviewActive = false
    @Published public private(set) var debugPreviewCue: PrizmDebugCue = .observation
    private var debugPlayback = PrizmDebugPlayback()
    private var debugCueStartedAt = Date()
    @Published public private(set) var selection = OpticalSelection()
    @Published public private(set) var injector = OpticalInjector()
    @Published public private(set) var filterPanelOpen = false
    public private(set) var filterOpenedAt = Date()
    private var lastFilterInteraction = Date()
    @Published public private(set) var scanDecision: ProductionScanDecision?
    @Published public private(set) var displayProgress: Double = 0
    @Published public private(set) var peakProgress: Double = 0
    @Published public private(set) var peelTicket: ProductionPeelTicket?
    @Published public private(set) var floorConfiguration = ProductionFloorConfiguration()
    @Published public private(set) var notice = "接続と床マーカーの設定をしてください"
    @Published public private(set) var now = Date()
    @Published public private(set) var removalToken: ProductionPresentationToken?
    /// Operator-provided fixed coordinates. Never taken from a gameplay RESULT.
    @Published public private(set) var configuredCoordinates: CelestialCoordinates?
    private var cancellables = Set<AnyCancellable>()
    private var lastTick = Date()
    private var visualCue: OfflineCue = .observation
    private var visualCueStartedAt = Date()
    private var removalStartedAt: Date?
    private var foreground = true
    private var presentationVisible = false

    public init() {
        configuredCoordinates = ProductionCoordinateStore.load() ?? CelestialCoordinates(ra: 217, dec: -62)
        tracking.enableProductionMode()
        let initialFloor = ProductionFloorStore.loadOrDefault()
        floorConfiguration = initialFloor
        tracking.configureProductionFloor(initialFloor)
        notice = "床マーカーをカメラに映し、接続を確認してください"
        connection.$progress.sink { [weak self] value in
            guard let self, !self.isDebugPreviewActive else { return }
            self.apply(value)
        }.store(in: &cancellables)
        connection.objectWillChange.sink { [weak self] in self?.objectWillChange.send() }.store(in: &cancellables)
    }
    public var online: Bool { isDebugPreviewActive || (connection.status == .synced && !DebugNoticeSuspension.isSuspended(on: connection)) }

    /// Local-only preview. The real socket keeps receiving state, but never sends
    /// gameplay notices from this preview. Closing it restores the latest real state.
    public func startDebugPreview() {
        guard !isDebugPreviewActive else { return }
        cancelLocalPresentation()
        DebugNoticeSuspension.set(true, on: connection)
        isDebugPreviewActive = true
        selectDebugPreview(.observation)
    }
    public func selectDebugPreview(_ cue: PrizmDebugCue) {
        guard isDebugPreviewActive else { return }
        cancelLocalPresentation()
        debugPreviewCue = cue
        debugCueStartedAt = Date()
        debugPlayback.select(cue, now: serverNow)
        apply(debugPlayback.state)
        if cue == .observation { tracking.replayProductionOpening() }
        selection.clear()
        if [.interference, .removal, .resonance, .identified, .stopWave].contains(cue) {
            if cue == .identified || cue == .stopWave { selection.toggle(.red) }
            selection.toggle(.blue)
        }
        tracking.setFilter(selection.filter ?? .none)
        notice = "プレビュー / " + cue.title
        updateDebugVisuals(Date())
    }
    public func previousDebugPreview() { moveDebugPreview(-1) }
    public func nextDebugPreview() { moveDebugPreview(1) }
    private func moveDebugPreview(_ offset: Int) {
        guard isDebugPreviewActive,
              let i = PrizmDebugCue.allCases.firstIndex(of: debugPreviewCue) else { return }
        let cues = PrizmDebugCue.allCases
        selectDebugPreview(cues[max(0, min(cues.count - 1, i + offset))])
    }
    public func stopDebugPreview() {
        guard isDebugPreviewActive else { return }
        cancelLocalPresentation()
        isDebugPreviewActive = false
        // Reapply the latest received state, not the state captured on entry.
        apply(connection.progress)
        DebugNoticeSuspension.set(false, on: connection)
    }
    private func updateDebugVisuals(_ date: Date) {
        guard isDebugPreviewActive else { return }
        let cue = debugPreviewCue
        if cue != .stopWave && (!tracking.isTrackingNormal ||
            (cue == .removal && !tracking.isObservationPoseValid) ||
            (cue != .interference && cue != .removal && !tracking.productionOpeningComplete)) {
            debugCueStartedAt = date
        }
        let elapsed: Double
        switch stopWaveClock {
        case .playing(let position, _): elapsed = position
        case .ended: elapsed = 16
        default: elapsed = date.timeIntervalSince(debugCueStartedAt)
        }
        // Cue names intentionally map to the existing production visual timeline.
        let timelineCue = OfflineCue(rawValue: cue.rawValue) ?? .observation
        tracking.offlineSmallPuzzleEnabled = OfflineVisualTimeline.smallPuzzleCueEnabled(cue: timelineCue, completedSteps: communication.completedSteps)
        var sample = OfflineVisualTimeline.sample(cue: timelineCue, elapsed: elapsed)
        if peelTicket?.step == 3 && tracking.isTrackingNormal && tracking.isObservationPoseValid {
            sample.finalScanProgress = OfflineVisualTimeline.finalScanStars(step: 3, progress: displayProgress)
        }
        if tracking.offlineVisual != sample { tracking.offlineVisual = sample }
    }
    public var coordinates: CelestialCoordinates? { communication.coordinatesRevealed ? configuredCoordinates : nil }
    public func setConfiguredCoordinates(_ value: CelestialCoordinates) {
        ProductionCoordinateStore.save(value)
        configuredCoordinates = value
    }
    public var finalVerifying: Bool { communication.completedSteps == 3 && !communication.coordinatesRevealed }
    /// Server の時計に合わせた今の時刻。Server が決めた時刻（QR の期限・effectAt・startedAt）と比べるときに使う
    public var serverNow: Date { connection.serverClock.now() }
    public var joinQR: ParticipantJoinQR? {
        guard let qr = communication.participantJoinQR, qr.isVisible(at: serverNow) else { return nil }
        return qr
    }
    public var stopWaveClock: ProductionStopWaveClock.State {
        ProductionStopWaveClock.state(start: communication.stopWaveStartedAt, end: communication.stopWaveEndsAt, now: serverNow)
    }
    public var presentationNotice: String {
        switch stopWaveClock {
        case .waiting: return "停止波の送信開始時刻を待っています"
        case .playing: return "停止波を送信しています"
        case .ended: return "停止波の送信シーケンスが終了しました"
        case .idle:
            if communication.rejectedNoticeType != nil { return "通信が拒否されました。スタッフにお知らせください" }
            return communication.phase == "FINAL_TRANSMISSION" ? "停止波の送信開始を待っています" : notice
        }
    }
    public var isPeeling: Bool { peelTicket != nil }
    public var canRetryRejectedNotice: Bool {
        communication.rejectedNoticeType != nil && online && communication.canPerform(.retryPendingNotices)
    }
    /// Recovery is an operator action after inspecting the server error.
    public func retryRejectedNotice() {
        guard !isDebugPreviewActive, canRetryRejectedNotice else { return }
        connection.performDebugAction(.retryPendingNotices)
    }
    public func rescanFloor() {
        cancelLocalPresentation()
        tracking.rescanProductionFloor()
        notice = "床マーカーを再スキャンしてください"
    }
    public func configureFloor(_ config: ProductionFloorConfiguration) {
        guard config.isReady else { notice = "印刷した床マーカーの実寸・地点を入力してください"; return }
        cancelLocalPresentation(); floorConfiguration = config
        tracking.configureProductionFloor(config)
        ProductionFloorStore.save(config)
        notice = "床マーカーをカメラに映してください"
    }
    public func holdChannels(_ channels: Set<OpticalChannel>) {
        guard !isPeeling, foreground, presentationVisible, filterPanelOpen || !injector.held.isEmpty else { return }
        if !channels.isEmpty { tracking.offlinePeelColor=0 }
        lastFilterInteraction = Date()
        injector.setHeld(channels, at: Date())
    }
    public func openFilters() {
        guard tracking.offlineVisual.mode != 1 && tracking.offlineVisual.mode != 2 else { return }
        guard !isPeeling else { return }
        injector.cancel(); lastFilterInteraction = Date(); filterOpenedAt = lastFilterInteraction; filterPanelOpen = true
    }
    public func closeFilters() { injector.cancel(); filterPanelOpen = false; tracking.setProductionFilterPass(nil) }
    public var filterTrayOpacity: Double {
        guard let completion = injector.completedAt else { return 1 }
        return max(0, 1 - now.timeIntervalSince(completion) / 0.18)
    }
    public var filterPresentation: OpticalFilterPass? {
        let formed = OpticalFilmMotion.filledFraction(injector.fraction)
        guard formed > 0 else { return nil }
        if let completion = injector.completedAt, now.timeIntervalSince(completion) >= OpticalInjector.passDuration { return nil }
        var forming = OpticalSelection()
        for channel in injector.formingChannels { forming.toggle(channel) }
        return .init(target: forming.filter ?? MarkerFilter.none, completedAt: injector.completedAt, formedFraction: formed)
    }
    public func clearFilters() {
        guard !isPeeling else { return }; closeFilters(); selection.clear(); tracking.setFilter(.none)
    }
    public func scan() {
        // AR frames may arrive after the last 30Hz UI tick. Judge freshness at the button event.
        let pressedAt = Date()
        let result = ProductionScanGate.evaluate(step: communication.completedSteps, selection: selection,
            yaw: tracking.relativeYawDegrees, elevation: tracking.relativeElevationDegrees,
            observedAt: tracking.lastObservationReceivedAt, pressedAt: pressedAt,
            tracking: tracking.isTrackingNormal && tracking.isObservationPoseValid,
            floorAvailable: tracking.activeFloorPortalId != nil, online: online && foreground && presentationVisible,
            unlocked: communication.finalPuzzleUnlocked, animating: isPeeling || injector.isBusy || !tracking.productionOpeningComplete,
            phase: communication.phase)
        scanDecision = result
        guard case .accepted(let step) = result,
              let session = communication.assignedSessionId, let team = communication.assignedTeamId else {
            notice = feedback(result); return
        }
        tracking.offlinePeelColor=step
        peelTicket = ProductionPeelTicket(generation: communication.presentationGeneration, sessionId: session,
            teamId: team, step: step, startedAt: pressedAt, fromProgress: displayProgress)
        notice = "解析中・光粒子を回収しています"
    }
    public func setForeground(_ active: Bool) {
        foreground = active
        if active { lastTick = Date(); connection.handleForegroundTransition() }
        else { cancelLocalPresentation(); tracking.invalidateObservationPose(); connection.handleBackgroundTransition() }
    }
    public func setPresentationVisible(_ visible: Bool) {
        presentationVisible = visible
        if !visible { cancelLocalPresentation() }
    }
    public func noiseRemovalRendered(_ token: ProductionPresentationToken) {
        if isDebugPreviewActive {
            guard foreground, presentationVisible, removalFraction >= 1, token == removalToken,
                  debugPreviewCue == .removal, tracking.isTrackingNormal, tracking.isObservationPoseValid,
                  let rendered = tracking.offlineLastMaterialDate,
                  rendered.timeIntervalSince(debugCueStartedAt) >= 4 else { return }
            debugPlayback.finishNoisePresentation(now: serverNow)
            debugPreviewCue = .resonance
            debugCueStartedAt = Date()
            apply(debugPlayback.state)
            return
        }
        guard foreground, presentationVisible, online, removalFraction >= 1,
              token == removalToken,
              token.isCurrent(generation: communication.presentationGeneration,
                sessionId: communication.assignedSessionId, teamId: communication.assignedTeamId) else { return }
        // Do not require the floor marker to be tracked (docs/effects/INVENTORY.md E14). Participants
        // enter Mission 2 on their phones and often set the iPad down; with a tracking gate the
        // notice was never sent, so the Server never unlocked the final puzzle and the Web waited forever.
        guard visualCue == .removal else { return }
        connection.finishNoisePresentation()
    }
    public func tick(_ date: Date) {
        let dt = max(0, min(0.1, date.timeIntervalSince(lastTick))); lastTick = date; now = date
        guard foreground, presentationVisible else { return }
        if isDebugPreviewActive { updateDebugVisuals(date) }
        else { updateOfflineVisuals(date) }
        if let applied = injector.tick(at: date) {
            selection = applied
            tracking.setFilter(applied.filter ?? MarkerFilter.none)
            filterPanelOpen = false
            notice = applied.filter == nil ? "非共鳴の波長です" : applied.filter == .purple ? "PURPLE FILTER [複合波長] · SIGNAL LOCKED // TRACE RATE ×4" : "\((applied.filter ?? .none).rawValue) FILTER 適用完了"
        }
        tracking.setProductionFilterPass(filterPresentation)
        if filterPanelOpen, !injector.isBusy, date.timeIntervalSince(lastFilterInteraction) >= 3.5 { closeFilters() }
        if let ticket = peelTicket {
            guard ProductionScanGate.canContinuePeel(ticket, generation: communication.presentationGeneration,
                sessionId: communication.assignedSessionId, teamId: communication.assignedTeamId,
                completedStep: communication.completedSteps, online: online, unlocked: communication.finalPuzzleUnlocked,
                phase: communication.phase, tracking: tracking.isTrackingNormal && tracking.isObservationPoseValid,
                floorAvailable: tracking.activeFloorPortalId != nil,
                observedAt: tracking.lastObservationReceivedAt, now: date) else {
                let lostTracking = !tracking.isTrackingNormal || !tracking.isObservationPoseValid || tracking.activeFloorPortalId == nil
                    || tracking.lastObservationReceivedAt.map { date.timeIntervalSince($0) > 0.5 } != false
                cancelLocalPresentation()
                if lostTracking { notice = "床の追跡を再確認してから、もう一度スキャンしてください" }
                return
            }
            let p = ticket.fraction(at: date)
            displayProgress = ticket.progress(at: date); peakProgress = max(peakProgress, displayProgress)
            tracking.setProductionVisuals(step: communication.completedSteps, peelingStep: ticket.step, peel: Float(p))
            if p >= 1 {
                peelTicket = nil
                if isDebugPreviewActive {
                    debugPlayback.commitValidatedScan(step: ticket.step, now: serverNow)
                    if debugPlayback.state.completedSteps >= 3 {
                        debugPreviewCue = .identified
                        debugCueStartedAt = date
                    }
                    apply(debugPlayback.state)
                } else {
                    connection.commitValidatedScan(step: ticket.step)
                }
            }
        } else {
            let step = communication.completedSteps
            if step == 1 || step == 2, tracking.isTrackingNormal, tracking.isObservationPoseValid {
                let config = FinalPuzzleConfig().config(forStep: step + 1)!
                let aligned = AngleCalculator.isWithinTolerance(current: tracking.relativeYawDegrees, target: config.targetYawDegrees, tolerance: config.yawToleranceDegrees)
                    && abs(tracking.relativeElevationDegrees - config.targetElevationDegrees) <= config.elevationToleranceDegrees
                if !aligned { displayProgress = max(step == 1 ? 31 : 61, displayProgress - dt * 4 / 6.5) }
            }
        }
        if communication.interferenceCleared && !communication.finalPuzzleUnlocked && !communication.coordinatesRevealed {
            if !online { removalStartedAt = nil; removalToken = nil }
            if removalStartedAt == nil, online,
               let session = communication.assignedSessionId, let team = communication.assignedTeamId {
                removalStartedAt = date
                removalToken = .init(generation: communication.presentationGeneration, sessionId: session, teamId: team)
            }
        } else { removalStartedAt = nil; removalToken = nil }
    }
    public var removalFraction: Double {
        guard let start = removalStartedAt else { return 0 }
        return max(0, min(1, now.timeIntervalSince(start) / 4.0))
    }
    private func apply(_ value: ARCommunicationState) {
        let old = communication
        let changed = old.presentationGeneration != value.presentationGeneration
            || old.assignedSessionId != value.assignedSessionId || old.assignedTeamId != value.assignedTeamId
        communication = value
        if isDebugPreviewActive { updateDebugVisuals(Date()) }
        else { updateOfflineVisuals(Date()) }
        if peelTicket != nil && (!value.finalPuzzleUnlocked || !ProductionScanGate.phaseAllowsScan(value.phase)) {
            cancelLocalPresentation()
        }
        if value.completedSteps != old.completedSteps { cancelLocalPresentation() }
        if changed {
            cancelLocalPresentation(); selection.clear(); tracking.setFilter(.none)
            displayProgress = 0; peakProgress = 0
        }
        if value.completedSteps != old.completedSteps || changed {
            let target = value.completedSteps == 0 ? 0.0 : value.completedSteps == 1 ? 35.0 : value.completedSteps == 2 ? 65.0 : 100.0
            displayProgress = target; peakProgress = target
            tracking.setProductionVisuals(step: value.completedSteps, peelingStep: nil, peel: 0)
        }
        if value.coordinatesRevealed { notice = "発信源を同定しました" }
        else if value.finalPuzzleUnlocked { notice = finalVerifying ? "解析結果を照合しています" : "色と観測位置を選んで解析してください" }
        else if value.noiseVisible { notice = "干渉信号を検出" }
    }
    private func cancelLocalPresentation() {
        if let ticket = peelTicket {
            displayProgress = ticket.fromProgress; peakProgress = ticket.fromProgress
            tracking.offlinePeelColor = 0
        }
        closeFilters()
        peelTicket = nil; removalStartedAt = nil; removalToken = nil
        tracking.setProductionVisuals(step: communication.completedSteps, peelingStep: nil, peel: 0)
    }
    private func feedback(_ result: ProductionScanDecision) -> String {
        switch result {
        case .accepted: return "解析中"
        case .offline: return "通信の復元を待っています"
        case .locked: return "次の解析はまだ解禁されていません"
        case .busy: return "現在の解析が終わるまでお待ちください"
        case .staleTracking: return "床マーカーを再捕捉してください"
        case .invalidMixture: return "この色の組み合わせでは共鳴しません"
        case .wrongFilter: return "フィルターと観測条件を見直してください"
        case .wrongAngle: return "観測位置を調整して再解析してください"
        case .completed: return "全ての層を解析済みです"
        }
    }
}


extension ProductionSession {
    private func setVisualCue(_ cue: OfflineCue, at date: Date) {
        guard cue != visualCue else { return }
        // An in-flight filter pass otherwise masks the material mode, allowing
        // the identifying shader to survive behind the newly opened HUD.
        if cue == .stopWave { closeFilters() }
        visualCue = cue; visualCueStartedAt = date
    }
    private func updateOfflineVisuals(_ date: Date) {
        let desired: OfflineCue
        switch stopWaveClock {
        case .playing, .ended: desired = .stopWave
        default:
            if communication.coordinatesRevealed || communication.completedSteps >= 3 { desired = .identified }
            // Wait for the Server's effectAt so the noise starts with the LED warning and the warning sound.
            else if communication.isNoiseShown(at: serverNow) { desired = .interference }
            else if communication.interferenceCleared && !communication.finalPuzzleUnlocked { desired = .removal }
            else if communication.finalPuzzleUnlocked {
                if visualCue == .removal || (visualCue == .resonance && date.timeIntervalSince(visualCueStartedAt) < 6.5) { desired = .resonance }
                else { desired = communication.completedSteps == 2 ? .step3 : communication.completedSteps == 1 ? .step2 : .step1 }
            } else { desired = .observation }
        }
        setVisualCue(desired, at: date)
        if desired != .stopWave && (!tracking.isTrackingNormal
            || (desired == .removal && !tracking.isObservationPoseValid)
            || (desired != .interference && desired != .removal && !tracking.productionOpeningComplete)) {
            visualCueStartedAt = date
        }
        let smallPuzzle = OfflineVisualTimeline.smallPuzzleCueEnabled(cue: desired, completedSteps: communication.completedSteps)
        if tracking.offlineSmallPuzzleEnabled != smallPuzzle { tracking.offlineSmallPuzzleEnabled = smallPuzzle }
        // Follow the server clock during the handover, including a late reconnect:
        // do not replay the fade after the HUD is already underway or finished.
        let visualElapsed: Double
        switch stopWaveClock {
        case .playing(let elapsed, _): visualElapsed = elapsed
        case .ended: visualElapsed = 16
        default: visualElapsed = date.timeIntervalSince(visualCueStartedAt)
        }
        var sample = OfflineVisualTimeline.sample(cue: desired, elapsed: visualElapsed)
        if peelTicket?.step == 3 && tracking.isTrackingNormal && tracking.isObservationPoseValid {
            sample.finalScanProgress = OfflineVisualTimeline.finalScanStars(step: 3, progress: displayProgress)
        }
        if tracking.offlineVisual != sample { tracking.offlineVisual = sample }
    }
}
