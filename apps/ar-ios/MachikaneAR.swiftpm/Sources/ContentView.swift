import SwiftUI

struct ContentView: View {
    @StateObject private var gameState = GameState()

    var body: some View {
        ZStack(alignment: .topLeading) {
            // 1. AR Tracking & RealityKit View
            ARViewContainer(gameState: gameState)
                .ignoresSafeArea()

            // 2. Optical Filter Screen Tint Overlay
            FilterOverlay(filter: gameState.currentFilter)
                .ignoresSafeArea()
                .allowsHitTesting(false)
                .animation(.easeInOut(duration: 0.25), value: gameState.currentFilter)

            // 3. Screen-Centered Crosshair Guide (Large Riddle Aiming Reticle)
            if shouldShowCrosshairGuide {
                CenteredCrosshairOverlay()
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
            }

            // 4. Medium Riddle Interference Glitch / Warning Overlay
            if gameState.interferencePresentation == .glitchWarning || gameState.interferencePresentation == .recovering {
                InterferenceOverlay(state: gameState.interferencePresentation)
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
            }

            // 5. Finale Stop Wave / Game Cleared Overlay
            if gameState.stopWaveEffectActive || gameState.isGameCleared {
                StopWaveOverlay(isCleared: gameState.isGameCleared)
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
            }

            // 6. Main Top HUD View
            VStack {
                HUDView(gameState: gameState)
                    .padding(.top, 16)
                    .padding(.horizontal, 16)

                Spacer()

                // 7. Large Riddle Signal Trace & Angle Readouts HUD
                if gameState.isFinalPuzzleUnlocked && !gameState.stopWaveEffectActive && !gameState.isGameCleared {
                    SignalTraceHUD(gameState: gameState)
                        .padding(.horizontal, 16)
                        .padding(.bottom, 24)
                }
            }
        }
        .preferredColorScheme(.dark)
        .sheet(isPresented: $gameState.isDebugMenuPresented) {
            DebugMenuView(gameState: gameState)
        }
        .alert(
            filterAlertTitle,
            isPresented: Binding(
                get: { gameState.isFilterChoicePresented },
                set: { _ in }
            )
        ) {
            Button("はい") { gameState.acceptPendingFilter() }
            Button("いいえ") { gameState.declinePendingFilter() }
        } message: {
            Text(filterAlertMessage)
        }
    }

    private var shouldShowCrosshairGuide: Bool {
        gameState.isFinalPuzzleUnlocked
            && !gameState.stopWaveEffectActive
            && !gameState.isGameCleared
            && (gameState.interferencePresentation == .none || gameState.interferencePresentation == .cleared)
    }

    private var filterAlertTitle: String {
        guard let pending = gameState.pendingFilter else {
            return "フィルターを認識しました"
        }
        return "\(pending.rawValue) FILTERを認識しました"
    }

    private var filterAlertMessage: String {
        switch gameState.filterPromptKind {
        case .apply:
            guard let pending = gameState.pendingFilter else { return "" }
            return "\(pending.rawValue) FILTERを適用しますか？"
        case .replace:
            return "現在のフィルターと入れ替えますか？"
        case .none:
            return ""
        }
    }
}

// MARK: - Centered Aiming Crosshair Overlay

private struct CenteredCrosshairOverlay: View {
    var body: some View {
        ZStack {
            // Reticle circle
            Circle()
                .stroke(Color.white.opacity(0.55), lineWidth: 1.5)
                .frame(width: 44, height: 44)

            // Center small pip
            Circle()
                .fill(Color.white.opacity(0.75))
                .frame(width: 4, height: 4)

            // Crosshair lines
            Rectangle()
                .fill(Color.white.opacity(0.6))
                .frame(width: 14, height: 1.5)
                .offset(x: -32)

            Rectangle()
                .fill(Color.white.opacity(0.6))
                .frame(width: 14, height: 1.5)
                .offset(x: 32)

            Rectangle()
                .fill(Color.white.opacity(0.6))
                .frame(width: 1.5, height: 14)
                .offset(y: -32)

            Rectangle()
                .fill(Color.white.opacity(0.6))
                .frame(width: 1.5, height: 14)
                .offset(y: 32)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
    }
}

// MARK: - Filter Tint Overlay

private struct FilterOverlay: View {
    let filter: MarkerFilter

    var body: some View {
        Group {
            switch filter {
            case .none:
                Color.clear
            case .blue:
                Color.blue.opacity(0.22)
            case .red:
                Color.red.opacity(0.22)
            case .green:
                Color.green.opacity(0.22)
            case .yellow:
                Color.yellow.opacity(0.22)
            case .purple:
                Color.purple.opacity(0.26)
            }
        }
    }
}

// MARK: - Medium Riddle Interference Overlay

private struct InterferenceOverlay: View {
    let state: InterferencePresentationState

    var body: some View {
        ZStack {
            Color.black.opacity(state == .glitchWarning ? 0.35 : 0.20)

            VStack(spacing: 12) {
                if state == .glitchWarning {
                    HStack(spacing: 10) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.title)
                            .foregroundStyle(.yellow)
                        Text("INTERFERENCE DETECTED")
                            .font(.system(.title2, design: .monospaced).weight(.black))
                            .foregroundStyle(.red)
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 12)
                    .background(Color.black.opacity(0.85), in: RoundedRectangle(cornerRadius: 10))
                    .overlay(
                        RoundedRectangle(cornerRadius: 10)
                            .stroke(Color.red, lineWidth: 2)
                    )

                    Text("UNKNOWN SIGNAL NOISE IN PROGRESS — AWAITING FREQUENCY CLEARANCE")
                        .font(.system(.caption, design: .monospaced).weight(.bold))
                        .foregroundStyle(.white.opacity(0.8))
                } else {
                    HStack(spacing: 10) {
                        ProgressView()
                            .tint(.cyan)
                        Text("DECRYPTING & REMOVING SIGNAL NOISE...")
                            .font(.system(.headline, design: .monospaced).weight(.bold))
                            .foregroundStyle(.cyan)
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 10)
                    .background(Color.black.opacity(0.85), in: RoundedRectangle(cornerRadius: 10))
                }
            }
        }
    }
}

// MARK: - Large Riddle Signal Trace & Angle Readouts HUD

private struct SignalTraceHUD: View {
    @ObservedObject var gameState: GameState

    var body: some View {
        VStack(spacing: 14) {
            // Target Coordinates Reveal Banner (if completed)
            if let coords = gameState.revealedCoordinates {
                VStack(spacing: 4) {
                    Text("SIGNAL SOURCE IDENTIFIED: PROXIMA CENTAURI b")
                        .font(.system(.caption, design: .monospaced).weight(.bold))
                        .foregroundStyle(.green)
                    HStack(spacing: 20) {
                        Text(String(format: "RA %02dh", coords.ra))
                        Text(String(format: "DEC +%02d°", coords.dec))
                    }
                    .font(.system(.title, design: .monospaced).weight(.black))
                    .foregroundStyle(.white)
                    Text("伝達用座標: 机のWeb管制端末へ入力してください")
                        .font(.system(.caption2, design: .monospaced))
                        .foregroundStyle(.white.opacity(0.8))
                }
                .padding(14)
                .frame(maxWidth: .infinity)
                .background(Color.green.opacity(0.25), in: RoundedRectangle(cornerRadius: 12))
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(Color.green, lineWidth: 2)
                )
            }

            // Crosshair & Angle Diagnostics Box
            HStack(alignment: .center, spacing: 20) {
                // Angle Diagnostics Box
                VStack(alignment: .leading, spacing: 4) {
                    Text("SIGNAL TRACE [ \(gameState.finalPuzzleProgress)% ]")
                        .font(.system(.caption, design: .monospaced).weight(.bold))
                        .foregroundStyle(stepColor)

                    HStack {
                        Text("YAW:")
                            .foregroundStyle(.white.opacity(0.7))
                        Text(String(format: "%+6.1f°", gameState.relativeYawDegrees))
                            .foregroundStyle(.white)
                    }
                    HStack {
                        Text("ELEV:")
                            .foregroundStyle(.white.opacity(0.7))
                        Text(String(format: "%+5.1f°", gameState.relativeElevationDegrees))
                            .foregroundStyle(.white)
                    }
                    HStack {
                        Text("DIST:")
                            .foregroundStyle(.white.opacity(0.7))
                        Text(String(format: "%.2f m", gameState.relativeDistanceMeters))
                            .foregroundStyle(.white)
                    }
                }
                .font(.system(.subheadline, design: .monospaced))
                .padding(12)
                .background(Color.black.opacity(0.75), in: RoundedRectangle(cornerRadius: 10))
                .overlay(
                    RoundedRectangle(cornerRadius: 10)
                        .stroke(stepColor.opacity(0.6), lineWidth: 1)
                )

                Spacer()

                // SCAN Button (Edge-triggered snapshot verification)
                Button {
                    gameState.pressScanButton()
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: "scope")
                            .font(.system(size: 26, weight: .bold))
                        Text("SCAN")
                            .font(.system(.headline, design: .monospaced).weight(.black))
                    }
                    .foregroundStyle(.white)
                    .frame(width: 88, height: 88)
                    .background(
                        Circle().fill(stepColor.opacity(0.85))
                    )
                    .overlay(
                        Circle().stroke(Color.white, lineWidth: 2.5)
                    )
                    .shadow(color: stepColor.opacity(0.5), radius: 8)
                }
                .disabled(gameState.revealedCoordinates != nil || gameState.stopWaveEffectActive || gameState.isGameCleared)
            }
        }
    }

    private var stepColor: Color {
        switch gameState.finalPuzzleStep {
        case 0: return .red
        case 1: return .blue
        case 2: return .purple
        default: return .green
        }
    }
}

// MARK: - Finale Stop Wave / Cleared Overlay

private struct StopWaveOverlay: View {
    let isCleared: Bool

    var body: some View {
        ZStack {
            Color.black.opacity(0.75)

            VStack(spacing: 16) {
                if isCleared {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 64))
                        .foregroundStyle(.green)
                    Text("MISSION COMPLETE")
                        .font(.system(.largeTitle, design: .monospaced).weight(.black))
                        .foregroundStyle(.white)
                    Text("UNKNOWN SIGNAL TERMINATED — SYSTEM STABILIZED")
                        .font(.system(.headline, design: .monospaced).weight(.bold))
                        .foregroundStyle(.green)
                } else {
                    Image(systemName: "waveform.path")
                        .font(.system(size: 54))
                        .foregroundStyle(.cyan)
                    Text("STOP WAVE TRANSMISSION ACTIVE")
                        .font(.system(.title, design: .monospaced).weight(.black))
                        .foregroundStyle(.cyan)
                    Text("SYNCHRONIZING CELESTIAL STOP WAVE EMISSION...")
                        .font(.system(.subheadline, design: .monospaced))
                        .foregroundStyle(.white.opacity(0.8))
                }
            }
            .padding(32)
            .background(Color.black.opacity(0.85), in: RoundedRectangle(cornerRadius: 16))
            .overlay(
                RoundedRectangle(cornerRadius: 16)
                    .stroke(isCleared ? Color.green : Color.cyan, lineWidth: 2)
            )
        }
    }
}

// MARK: - Main Top HUD

private struct HUDView: View {
    @ObservedObject var gameState: GameState

    var body: some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text("MACHIKANE OBSERVATION DEVICE")
                        .font(.system(.headline, design: .monospaced).weight(.bold))
                    Spacer()
                    Text("TEAM \(gameState.teamId)")
                        .font(.system(.caption, design: .monospaced).weight(.semibold))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.blue.opacity(0.35), in: RoundedRectangle(cornerRadius: 4))
                }

                Divider().overlay(Color.white.opacity(0.35))

                statusLine("PHASE", value: gameState.protocolPhase.rawValue)
                statusLine("DETECTED", value: gameState.detectedMarker ?? "NONE")
                if let portal = gameState.activeFloorPortalId {
                    statusLine("PORTAL", value: portal)
                }
                statusLine("FILTER", value: gameState.currentFilter.rawValue)
                statusLine("STATUS", value: gameState.debugStatus)

                if let errorMessage = gameState.errorMessage {
                    Text(errorMessage)
                        .font(.system(.footnote, design: .monospaced))
                        .foregroundStyle(.yellow)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .foregroundStyle(.white)
            .padding(14)
            .background(.black.opacity(0.72), in: RoundedRectangle(cornerRadius: 12))
            .overlay {
                RoundedRectangle(cornerRadius: 12)
                    .stroke(Color.white.opacity(0.25), lineWidth: 1)
            }

            Spacer()

            // Debug Menu Button
            Button {
                gameState.isDebugMenuPresented = true
            } label: {
                Image(systemName: "wrench.and.screwdriver.fill")
                    .font(.headline)
                    .foregroundStyle(.white)
                    .padding(12)
                    .background(Color.black.opacity(0.72), in: Circle())
                    .overlay(Circle().stroke(Color.white.opacity(0.25), lineWidth: 1))
            }
        }
    }

    private func statusLine(_ label: String, value: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("\(label):")
                .foregroundStyle(.white.opacity(0.7))
            Text(value)
                .foregroundStyle(label == "STATUS" && value.contains("ERROR") ? .yellow : .white)
        }
        .font(.system(.subheadline, design: .monospaced))
    }
}
