import SwiftUI
import CoreImage.CIFilterBuiltins

struct ProductionContentView: View {
    @StateObject private var session = ProductionSession()
    @Environment(\.scenePhase) private var scenePhase
    @State private var setup = true
    private let clock = Timer.publish(every: 1.0 / 30, on: .main, in: .common).autoconnect()
    var body: some View {
        ZStack {
            ZStack {
                ARViewContainer(gameState: session.tracking).ignoresSafeArea()
                if !session.selection.channels.isEmpty {
                    let t = OpticalColorant.screenTransmission(session.selection.channels)
                    Color(red: t.x, green: t.y, blue: t.z)
                        .blendMode(.multiply)
                        .mask(OpticalPassMask(presentation: session.filterPresentation, now: session.now))
                        .transaction { $0.animation = nil }
                        .ignoresSafeArea().allowsHitTesting(false)
                    RadialGradient(colors: [opticalColor(session.selection.channels).opacity(0.14),
                        opticalColor(session.selection.channels).opacity(0.30)],
                        center: .center, startRadius: 80, endRadius: 600)
                        .mask(OpticalPassMask(presentation: session.filterPresentation, now: session.now))
                        .transaction { $0.animation = nil }
                        .ignoresSafeArea().allowsHitTesting(false)
                }
                if let presentation = session.filterPresentation {
                    let channels = session.injector.formingChannels
                    let t = OpticalColorant.screenTransmission(channels)
                    Color(red: t.x, green: t.y, blue: t.z).blendMode(.multiply)
                        .mask(OpticalPassMask(presentation: presentation, now: session.now, incoming: true))
                        .transaction { $0.animation = nil }.ignoresSafeArea().allowsHitTesting(false)
                    RadialGradient(colors: [opticalColor(channels).opacity(0.14), opticalColor(channels).opacity(0.30)],
                        center: .center, startRadius: 80, endRadius: 600)
                        .mask(OpticalPassMask(presentation: presentation, now: session.now, incoming: true))
                        .transaction { $0.animation = nil }.ignoresSafeArea().allowsHitTesting(false)
                }
            }.compositingGroup()
            ProductionInterferenceView(visible: session.communication.noiseVisible,
                removal: session.removalFraction, now: session.now,
                token: session.removalToken, completion: session.noiseRemovalRendered)
                .allowsHitTesting(false)
            NativeStopWaveHUD(state: session.stopWaveClock)
                .opacity(isStopWavePlaying ? 1 : 0)
                .allowsHitTesting(false)
            if !isStopWavePlaying {
                ProductionIdentificationView(tracking: session.tracking, completed: session.communication.completedSteps == 3,
                    accepted: session.communication.coordinatesRevealed, coordinates: session.coordinates)
            }
            VStack(spacing: 0) {
                HStack {
                    Spacer()
                    Button { setup = true } label: { Image(systemName: "slider.horizontal.3").padding(10) }
                        .background(.ultraThinMaterial, in: Circle()).accessibilityLabel("運営・端末設定")
                }.padding(.horizontal, 18).padding(.top, 8)
                if let qr = session.joinQR { ParticipantQRView(value: qr.joinUrl).padding(.top, 14) }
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
                        ProductionGauge(session: session).frame(maxWidth: .infinity).padding(.bottom, 2)
                    } else { Spacer(minLength: 0) }
                    VStack(alignment: .trailing, spacing: 7) {
                        if session.tracking.isObservationPoseValid {
                            Text(String(format: "YAW %6.1f° / EL %5.1f°", session.tracking.relativeYawDegrees, session.tracking.relativeElevationDegrees))
                                .font(.caption2.monospaced())
                        } else { Text("TRACKING —").font(.caption2.monospaced()).foregroundStyle(.orange) }
                        if showsScanControls { Button { session.scan() } label: {
                            Text(session.isPeeling ? "ANALYZING" : "SCAN / 解析")
                                .font(.callout.weight(.semibold).monospaced()).frame(width: 145, height: 44)
                                .background(.cyan.opacity(0.22), in: RoundedRectangle(cornerRadius: 6))
                                .overlay(RoundedRectangle(cornerRadius: 6).stroke(.cyan.opacity(0.8)))
                        }.disabled(session.isPeeling || session.injector.isBusy || session.filterPanelOpen || !session.tracking.productionOpeningComplete || !session.online || isStopWavePlaying) }
                    }
                }.padding(18).background(.ultraThinMaterial)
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
            .sheet(isPresented: $setup) { ProductionSetupView(session: session) }
            .onAppear { session.setPresentationVisible(!setup) }
            .onChange(of: setup) { session.setPresentationVisible(!$0) }
            .onReceive(clock) { session.tick($0) }
            .onChange(of: scenePhase) { phase in session.setForeground(phase == .active) }
    }
    private var isStopWavePlaying: Bool { if case .playing = session.stopWaveClock { return true }; return false }
    private var showsScanControls: Bool {
        session.communication.finalPuzzleUnlocked && !session.communication.coordinatesRevealed
            && ProductionScanGate.phaseAllowsScan(session.communication.phase) && !isStopWavePlaying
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

private struct ProductionInterferenceView: View {
    let visible: Bool
    let removal: Double
    let now: Date
    let token: ProductionPresentationToken?
    let completion: (ProductionPresentationToken) -> Void
    var body: some View {
        Canvas { ctx, size in
            let strength = visible ? 1.0 : removal > 0 ? 1 - removal : 0
            guard strength > 0 else { return }
            ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(.black.opacity(0.18 * strength)))
            for i in 0..<20 {
                let phase = now.timeIntervalSince1970 * 7 + Double(i) * 3.71
                let y = size.height * (Double(i) / 20 + sin(phase) * 0.006)
                let x = sin(phase * 0.7) * size.width * 0.03 * strength
                ctx.fill(Path(CGRect(x: x, y: y, width: size.width, height: i % 4 == 0 ? 3 : 1)), with: .color(.cyan.opacity(0.08 * strength)))
            }
        }.ignoresSafeArea()
            .onChange(of: removal >= 1) { completed in
                if completed, let token { DispatchQueue.main.async { completion(token) } }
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
    @State private var url = ""
    @State private var clientId = ""
    @State private var token = ""
    @State private var width = ""
    @State private var point = "A-1"
    @State private var yaw = 0
    @State private var ra = ""
    @State private var dec = ""
    var body: some View {
        NavigationStack {
            Form {
                Section("通信状態") {
                    Label(session.connection.status.displayTitle, systemImage: session.online ? "checkmark.circle" : "wifi.exclamationmark")
                    Text(session.communication.assignedTeamId.map { "TEAM " + $0 } ?? "未割当")
                }
                ProductionTrackingControls(tracking: session.tracking, rescan: session.rescanFloor)
                Section("実Serverへ接続") {
                    TextField("wss://…/ws?sessionId=…&teamId=A", text: $url).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("端末のclientId", text: $clientId).textInputAutocapitalization(.never)
                    SecureField("AR_DEVICE_TOKEN（保存しません）", text: $token)
                    Button("接続 & HELLO") {
                        session.connection.connect(urlString: url, clientId: clientId, clientVersion: "production-20261026", deviceToken: token)
                        token = ""
                    }
                    Button("現在状態を再同期") { session.connection.requestSync() }.disabled(!session.online)
                }
                Section("新しい床マーカー") {
                    Text("印刷した画像の実幅を入力してください。画像のピクセル寸法からは推測しません。")
                    TextField("実幅（cm）", text: $width).keyboardType(.decimalPad)
                    Picker("床地点", selection: $point) { ForEach(["A-1", "A-2", "A-3", "A-4"], id: \.self) { Text($0) } }
                    Picker("設置方向の較正", selection: $yaw) { ForEach([0, 90, 180, 270], id: \.self) { Text("\($0)°") } }
                    Button("床設定を適用") {
                        let metres = Double(width).map { $0 / 100 }
                        session.configureFloor(.init(widthMeters: metres, pointId: point, yawOffsetDegrees: Float(yaw)))
                    }
                }
                Section("事前に確定した本番座標") {
                    Text("Serverは座標の表示解禁を通知します。未確定値やMock値を自動採用しません。")
                    TextField("RA（時）", text: $ra).keyboardType(.numberPad)
                    TextField("DEC（度）", text: $dec).keyboardType(.numberPad)
                    Button("確定座標を設定") {
                        if let a = Int(ra), let d = Int(dec) { session.configuredCoordinates = CelestialCoordinates(ra: a, dec: d) }
                    }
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
    let rescan: () -> Void
    var body: some View {
        Section("運営用 AR診断") {
            Toggle("床の基準十字を表示", isOn: $tracking.floorReferenceVisible)
            Toggle("POC08の移動時補正", isOn: $tracking.floorCorrectionEnabled)
            Text("十字は床面の固定確認用です。補正OFFでは設置時の位置へ戻し、画像マーカーからの追従補正を止めます。")
                .font(.caption).foregroundStyle(.secondary)
            Text(tracking.floorDiagnostics.summary).font(.caption.monospaced()).textSelection(.enabled)
            Button("床マーカーを再スキャン", action: rescan)
            Text("通信・チーム・解析進捗は保持します。閉じてから床を再捕捉してください。")
                .font(.caption).foregroundStyle(.secondary)
        }
    }
}
