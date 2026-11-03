import SwiftUI
import CoreImage.CIFilterBuiltins

struct ProductionContentView: View {
    @StateObject private var session: ProductionSession
    @StateObject private var control: DeviceControlService
    init() {
        let session = ProductionSession()
        _session = StateObject(wrappedValue: session)
        _control = StateObject(wrappedValue: DeviceControlService(game: session.connection))
    }
    @Environment(\.scenePhase) private var scenePhase
    @State private var setup = true
    @State private var prizmDebugPresented = false
    @State private var prizmTapSequence = PrizmTapSequence()
    private let clock = Timer.publish(every: 1.0 / 30, on: .main, in: .common).autoconnect()
    var body: some View {
        ZStack {
            ZStack {
                ARViewContainer(gameState: session.tracking).ignoresSafeArea()
                if !session.selection.channels.isEmpty {
                    let t = OpticalColorant.screenTransmission(session.selection.channels)
                    Color(red: t.x, green: t.y, blue: t.z)
                        .blendMode(.multiply).opacity(0.55)
                        .mask(OpticalPassMask(presentation: session.filterPresentation, now: session.now))
                        .transaction { $0.animation = nil }
                        .ignoresSafeArea().allowsHitTesting(false)
                    RadialGradient(colors: [opticalColor(session.selection.channels).opacity(0.04),
                        opticalColor(session.selection.channels).opacity(0.10)],
                        center: .center, startRadius: 80, endRadius: 600)
                        .mask(OpticalPassMask(presentation: session.filterPresentation, now: session.now))
                        .transaction { $0.animation = nil }
                        .ignoresSafeArea().allowsHitTesting(false)
                }
                if let presentation = session.filterPresentation {
                    let channels = session.injector.formingChannels
                    let t = OpticalColorant.screenTransmission(channels)
                    Color(red: t.x, green: t.y, blue: t.z).blendMode(.multiply).opacity(0.55)
                        .mask(OpticalPassMask(presentation: presentation, now: session.now, incoming: true))
                        .transaction { $0.animation = nil }.ignoresSafeArea().allowsHitTesting(false)
                    RadialGradient(colors: [opticalColor(channels).opacity(0.04), opticalColor(channels).opacity(0.10)],
                        center: .center, startRadius: 80, endRadius: 600)
                        .mask(OpticalPassMask(presentation: presentation, now: session.now, incoming: true))
                        .transaction { $0.animation = nil }.ignoresSafeArea().allowsHitTesting(false)
                }
            }.compositingGroup()
            OfflineOverlayView(session: session,tracking: session.tracking)
                .opacity(OfflineVisualTimeline.identificationOpacity(mode: session.tracking.offlineVisual.mode, elapsed: session.tracking.offlineVisual.elapsed))
                .ignoresSafeArea().allowsHitTesting(false)
            OfflineAngleReadout(tracking: session.tracking,dimmed: session.isPeeling || session.filterPanelOpen || session.injector.isBusy,now: session.now).ignoresSafeArea()
            // Mounted hidden once the stop wave is due, so the web view and its assets are loaded before
            // startedAt. Creating it at startedAt spent the opening on loading and the HUD appeared late.
            if mountsStopWaveHUD { NativeStopWaveHUD(state: session.stopWaveClock).allowsHitTesting(false) }
            VStack(spacing: 0) {
                HStack {
                    Spacer()
                        .overlay(alignment: .leading) {
                            ObservationScopeBadge(isPreview: session.isDebugPreviewActive, onTap: registerPrizmTap)
                        }
                    // Always visible so the team is identifiable at a glance and staff can see where to long-press.
                    // Management online: 2s long press opens settings (no accidental taps while visitors use the iPad).
                    // Management offline: a plain tap opens settings so staff can recover the device.
                    TeamBadge(teamId: session.connection.progress.assignedTeamId, requiresLongPress: control.managementOnline) { setup = true }
                }.padding(.horizontal, 18).padding(.top, 8)
                if !control.isEnabled, let qr = session.joinQR { ParticipantQRView(value: qr.joinUrl).padding(.top, 14) }
                if let error = session.tracking.errorMessage { Text(error).font(.caption).foregroundStyle(.orange).padding(12).background(.black.opacity(0.75)) }
                Spacer()
                Text(session.presentationNotice).font(.caption).foregroundStyle(.white.opacity(0.85))
                    .padding(.horizontal, 14).padding(.vertical, 7).background(.black.opacity(0.6), in: Capsule())
                    .padding(.bottom, 12)
                    .opacity(session.filterPanelOpen || session.injector.isBusy ? 0 : 1)
                HStack(alignment: .bottom, spacing: 24) {
                    HStack(spacing: 10) {
                        Button { session.filterPanelOpen ? session.closeFilters() : session.openFilters() } label: {
                            Label(session.selection.channels.isEmpty ? "FILTER · OFF" : "FILTER · \(session.selection.filter?.rawValue.uppercased() ?? "—")", systemImage: "camera.filters")
                                .font(.caption.monospaced()).padding(.vertical, 12)
                        }.disabled(session.isPeeling)
                        if !session.selection.channels.isEmpty { Button { session.clearFilters() } label: { Image(systemName: "xmark") }.accessibilityLabel("フィルターを解除") }
                    }.frame(width: 200, alignment: .leading).opacity(isStopWavePlaying ? 0 : 1).allowsHitTesting(!isStopWavePlaying)
                    if showsScanControls {
                        OfflineGauge(session: session).frame(maxWidth: .infinity).padding(.bottom, 2)
                    } else { Spacer(minLength: 0) }
                    VStack(alignment: .trailing, spacing: 7) {
                        if showsScanControls { Button { session.scan() } label: {
                            Text(session.isPeeling ? "ANALYZING" : "SCAN / 解析")
                                .font(.callout.weight(.semibold).monospaced()).frame(width: 145, height: 44)
                                .background(.cyan.opacity(0.22), in: RoundedRectangle(cornerRadius: 6))
                                .overlay(RoundedRectangle(cornerRadius: 6).stroke(.cyan.opacity(0.8)))
                        }.disabled(session.isPeeling || session.injector.isBusy || session.filterPanelOpen || !session.tracking.productionOpeningComplete || !session.online || isStopWavePlaying || session.communication.completedSteps >= 3) }
                    }
                }.padding(18).background(.ultraThinMaterial)
            }
            if !setup, scenePhase == .active, let issue = control.qrIssueId, let url = control.qrUrl, let team = control.qrTeam {
                DeviceJoinQRView(control: control, issue: issue, team: team, url: url, openSettings: { setup = true }).id(issue)
            }
            if session.filterPanelOpen || !session.injector.held.isEmpty, !isStopWavePlaying {
                Color.clear.contentShape(Rectangle())
                    .onTapGesture { session.closeFilters() }.allowsHitTesting(session.filterPanelOpen)
                    .padding(.bottom, 104).ignoresSafeArea(edges: .top)
                VStack {
                    Spacer()
                    ResonanceNodeBar(session: session).padding(.bottom, 126)
                }.opacity(session.filterPanelOpen ? session.filterTrayOpacity : 0)
                    .offset(y: (1-session.filterTrayOpacity)*16)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
            }
        }.overlayPreferenceValue(InjectorBarAnchor.self) { anchor in
            GeometryReader { geometry in
                if let anchor, !isStopWavePlaying {
                    ResonanceChamber(injector: session.injector, now: session.now, nodes: geometry[anchor],
                        panelOpen: session.filterPanelOpen, openedAt: session.filterOpenedAt)
                }
            }.ignoresSafeArea().allowsHitTesting(false)
        }.preferredColorScheme(.dark)
            .animation(.easeOut(duration: 0.22), value: session.filterPanelOpen)
            .sheet(isPresented: $setup) { ProductionSetupView(session: session, control: control) }
            .sheet(isPresented: $prizmDebugPresented) { PrizmDebugMenu(session: session) }
            .onAppear {
                traceScenePhase(scenePhase); control.restore(); session.setPresentationVisible(!setup)
                if prizmDebugPresented { session.setPresentationVisible(false) }
            }
            .onChange(of: setup) { session.setPresentationVisible(!$0 && !prizmDebugPresented) }
            .onChange(of: prizmDebugPresented) { session.setPresentationVisible(!$0 && !setup) }
            .onReceive(clock) { session.tick($0); if let token=session.removalToken { session.noiseRemovalRendered(token) } }
            .onChange(of: scenePhase) { phase in
                traceScenePhase(phase)
                if phase != .active { prizmTapSequence.reset() }
                control.setForeground(phase == .active); session.setForeground(phase == .active)
            }
    }
    private func registerPrizmTap() {
        if prizmTapSequence.record(at: ProcessInfo.processInfo.systemUptime) {
            prizmDebugPresented = true
        }
    }
    private func traceScenePhase(_ phase: ScenePhase) {
        switch phase {
        case .active: ARLifecycleMonitor.shared.sceneEvent(.sceneActive)
        case .inactive: ARLifecycleMonitor.shared.sceneEvent(.sceneInactive)
        case .background: ARLifecycleMonitor.shared.sceneEvent(.sceneBackground)
        @unknown default: ARLifecycleMonitor.shared.sceneEvent(.sceneUnknown)
        }
    }
    private var isStopWavePlaying: Bool { switch session.stopWaveClock { case .playing, .ended: return true; default: return false } }
    private var mountsStopWaveHUD: Bool { session.stopWaveClock != .idle || session.communication.phase == "FINAL_TRANSMISSION" }
    private var showsScanControls: Bool {
        session.communication.finalPuzzleUnlocked && (!session.communication.coordinatesRevealed || (session.tracking.offlineVisual.mode == 4 && session.tracking.offlineVisual.elapsed < 1))
            && ProductionScanGate.phaseAllowsScan(session.communication.phase) && !isStopWavePlaying
    }
}

/// Top-right team indicator that doubles as the entry point to the staff settings sheet.
private struct TeamBadge: View {
    let teamId: String?
    let requiresLongPress: Bool
    let open: () -> Void
    var body: some View {
        let label = Text(teamId.map { "TEAM \($0)" } ?? "TEAM —")
            .font(.callout.weight(.semibold).monospaced()).foregroundStyle(.white.opacity(0.9))
            .padding(.horizontal, 16).padding(.vertical, 10).frame(minWidth: 96, minHeight: 44)
            .background(.ultraThinMaterial, in: Capsule())
            .contentShape(Capsule())
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(teamId.map { "チーム \($0)。運営・端末設定" } ?? "チーム未割当。運営・端末設定")
            .accessibilityAddTraits(.isButton)
            .accessibilityAction(.default, open)
        if requiresLongPress {
            label.onLongPressGesture(minimumDuration: 2, perform: open)
                .accessibilityHint("2秒間長押しすると設定を開きます")
        } else {
            label.onTapGesture(perform: open)
                .accessibilityHint("タップすると設定を開きます")
        }
    }
}

/// A quiet label whose seven-tap sequence opens the developer menu.
private struct ObservationScopeBadge: View {
    let isPreview: Bool
    let onTap: () -> Void
    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 8) {
                Text("観測スコープ")
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(.white.opacity(0.76))
                Text("Prizm")
                    .font(.system(size: 17, weight: .semibold, design: .rounded))
                    .foregroundStyle(.white)
                if isPreview {
                    Text("プレビュー")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(.cyan)
                }
            }
            .padding(.horizontal, 12).padding(.vertical, 8)
            .background(.black.opacity(0.52), in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(.cyan.opacity(0.35), lineWidth: 0.7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("観測スコープ Prizm")
        .accessibilityHint("7回タップするとデバッグメニューを開きます")
    }
}

private struct ProductionGauge: View {
    @ObservedObject var session: ProductionSession
    var body: some View {
        let value = session.finalVerifying ? min(99, session.displayProgress) : session.displayProgress
        let loss = session.finalVerifying ? 0 : max(0, session.peakProgress - value)
        VStack(spacing: 8) {
            HStack {
                ForEach(1...3, id: \.self) { step in
                    Image(systemName: session.communication.completedSteps >= step ? "diamond.fill" : "diamond")
                        .font(.system(size: 7)).foregroundStyle(.cyan.opacity(session.communication.completedSteps >= step ? 1 : 0.35))
                }
                Spacer()
                Text(session.finalVerifying ? "照合待ち" : String(format: "%.1f%%", value)).font(.caption.monospaced())
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Rectangle().fill(.cyan.opacity(0.12))
                    Rectangle().fill(.red.opacity(0.3)).frame(width: g.size.width * session.peakProgress / 100)
                    Rectangle().fill(LinearGradient(colors: [.cyan.opacity(0.5), loss > 0.1 ? .orange : .white], startPoint: .leading, endPoint: .trailing))
                        .frame(width: g.size.width * max(0, min(100, value)) / 100)
                }
            }.frame(height: 5)
            HStack {
                Text(session.isPeeling ? "SCANNING" : loss > 0.1 ? "ALIGNMENT SLIP" : "SIGNAL TRACE")
                Spacer()
                if loss > 0.1 { Text(String(format: "−%.1f%%", loss)) }
            }.font(.system(size: 8, design: .monospaced)).foregroundStyle(loss > 0.1 ? .orange : .cyan)
        }
    }
}

private struct ParticipantQRView: View {
    let value: String
    var body: some View {
        VStack(spacing: 6) {
            if let image = image {
                Image(uiImage: image).interpolation(.none).resizable().scaledToFit().frame(width: 170, height: 170)
                    .padding(12).background(.white)
            }
            Text("スマートフォンで読み取って参加").font(.caption)
        }.padding(12).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 8))
    }
    private var image: UIImage? {
        let filter = CIFilter.qrCodeGenerator(); filter.message = Data(value.utf8); filter.correctionLevel = "M"
        guard let output = filter.outputImage, let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
}

private struct ProductionSetupView: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var session: ProductionSession
    @ObservedObject var control: DeviceControlService
    @State private var url = ""
    @State private var clientId = ""
    @State private var token = ""
    @State private var width = ""
    @State private var point = "A-1"
    @State private var yaw = 0
    @State private var ra = ""
    @State private var dec = ""
    @State private var coordinateError: String?
    var body: some View {
        NavigationStack {
            Form {
                Section("通信状態") {
                    Label(session.connection.status.displayTitle, systemImage: session.online ? "checkmark.circle" : "wifi.exclamationmark")
                    Text(session.communication.assignedTeamId.map { "TEAM " + $0 } ?? "未割当")
                }
                if let rejected = session.communication.rejectedNoticeType {
                    Section("通信の復旧") {
                        Text(rejected == "INTERFERENCE_REMOVAL_PRESENTED" ? "干渉解除の通知が拒否されました。" : "解析完了の通知が拒否されました。")
                        Text("理由: \(session.communication.lastErrorCode ?? "UNKNOWN_ERROR")。サーバー状態を確認してから再送してください。")
                            .font(.caption).foregroundStyle(.orange)
                        Button("スタッフが確認して再送") { session.retryRejectedNotice() }.disabled(!session.canRetryRejectedNotice)
                        if !session.canRetryRejectedNotice { Text("接続とゲームの状態を確認してください。").font(.caption) }
                    }
                }
                ProductionTrackingControls(tracking: session.tracking, rescan: session.rescanFloor)
                DeviceControlSetupSection(control: control)
                DisclosureGroup("高度な設定（旧方式の直接接続）") {
                    TextField("wss://…/ws?sessionId=…&teamId=A", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("端末のclientId", text: $clientId).textInputAutocapitalization(.never)
                    SecureField("AR_DEVICE_TOKEN（保存しません）", text: $token)
                    Button("接続 & HELLO") {
                        session.connection.connect(urlString: url, clientId: clientId, clientVersion: "production-20261026", deviceToken: token)
                        token = ""
                    }
                    Button("現在状態を再同期") { session.connection.requestSync() }.disabled(!session.online)
                }.disabled(control.isEnabled)
                Section("新しい床マーカー") {
                    Text("マーカーの実幅は20cmを初期値にしています。異なる場合は変更してください。")
                    TextField("実幅（cm）", text: $width).keyboardType(.decimalPad)
                    Picker("床地点", selection: $point) { ForEach(["A-1", "A-2", "A-3", "A-4"], id: \.self) { Text($0) } }
                    Picker("設置方向の較正", selection: $yaw) { ForEach([0, 90, 180, 270], id: \.self) { Text("\($0)°") } }
                    Button("床設定を適用") {
                        let metres = Double(width).map { $0 / 100 }
                        session.configureFloor(.init(widthMeters: metres, pointId: point, yawOffsetDegrees: Float(yaw)))
                    }
                }
                Section("事前に確定した本番座標") {
                    Text("暫定値は RA 217° / DEC −62° です。Serverは座標の表示解禁を通知します。")
                    TextField("RA（度、0〜359）", text: $ra).keyboardType(.numberPad)
                    TextField("DEC（度、−90〜90）", text: $dec).keyboardType(.numbersAndPunctuation)
                    Button("確定座標を設定") {
                        guard let a = Int(ra), let d = Int(dec), let coordinates = CelestialCoordinates(ra: a, dec: d) else {
                            coordinateError = "RAは0〜359、DECは−90〜90の整数で入力してください。"
                            return
                        }
                        coordinateError = nil
                        session.setConfiguredCoordinates(coordinates)
                    }
                    if let coordinateError { Text(coordinateError).foregroundStyle(.orange) }
                }
                Section { Text(session.notice) }
            }.navigationTitle("端末設定")
                .onAppear {
                    if let metres = session.floorConfiguration.widthMeters { width = String(format: "%.1f", metres * 100) }
                    point = session.floorConfiguration.pointId ?? "A-1"
                    yaw = Int(session.floorConfiguration.yawOffsetDegrees)
                    if let coordinates = session.configuredCoordinates { ra = String(coordinates.ra); dec = String(coordinates.dec) }
                }
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("閉じる") { dismiss() } } }
        }
    }
}

/// Observes tracking directly so diagnostics remain live while the setup sheet pauses presentation.
private struct ProductionTrackingControls: View {
    @ObservedObject var tracking: GameState
    @ObservedObject private var lifecycle = ARLifecycleMonitor.shared
    let rescan: () -> Void
    var body: some View {
        Section("運営用 AR診断") {
            Toggle("床の基準十字を表示", isOn: $tracking.floorReferenceVisible)
            Toggle("POC08の移動時補正", isOn: $tracking.floorCorrectionEnabled)
            Text("十字は床面の固定確認用です。補正OFFでは設置時の位置へ戻し、画像マーカーからの追従補正を止めます。")
                .font(.caption).foregroundStyle(.secondary)
            Text(tracking.floorDiagnostics.summary).font(.caption.monospaced()).textSelection(.enabled)
            DisclosureGroup("アクセスガイド・カメラ停止の診断") {
                Text("このアプリの実行中だけ記録。画像・端末ID・URL・認証情報は記録しません。")
                    .font(.caption).foregroundStyle(.secondary)
                TimelineView(.periodic(from: .now, by: 1)) { timeline in
                    Text(lifecycle.summary(now: timeline.date))
                        .font(.caption.monospaced()).textSelection(.enabled)
                }
            }
            Button("ARをリセット（床マーカーを再認識）", action: rescan)
            Text("通信・チーム・解析進捗は保持します。閉じてから床を再捕捉してください。")
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}
