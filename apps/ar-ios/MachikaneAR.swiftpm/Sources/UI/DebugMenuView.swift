import SwiftUI

/// Developer debug and test menu for simulating Game Server events and inspecting internal state.
/// Drives the exact same production GameState logic.
public struct DebugMenuView: View {
    @ObservedObject var gameState: GameState
    @Environment(\.dismiss) private var dismiss

    @State private var lastOverrideRequestId: String? = nil
    @State private var lastOverrideStep: Int = 1

    public init(gameState: GameState) {
        self.gameState = gameState
    }

    public var body: some View {
        NavigationStack {
            List {
                Section("SESSION MANAGEMENT") {
                    HStack {
                        Text("Session ID:")
                        Spacer()
                        Text(gameState.sessionId.prefix(8) + "...")
                            .font(.system(.caption, design: .monospaced))
                            .foregroundStyle(.secondary)
                    }
                    HStack {
                        Text("Team:")
                        Spacer()
                        Text("TEAM \(gameState.teamId)")
                            .font(.system(.body, design: .monospaced).weight(.bold))
                    }
                    HStack {
                        Text("Protocol Phase:")
                        Spacer()
                        Text(gameState.protocolPhase.rawValue)
                            .font(.system(.body, design: .monospaced))
                            .foregroundStyle(.blue)
                    }
                    HStack {
                        Text("Reset Generation:")
                        Spacer()
                        Text("\(gameState.resetGeneration)")
                            .font(.system(.caption, design: .monospaced))
                    }
                    Button(role: .destructive) {
                        gameState.resetGameSession()
                    } label: {
                        Label("Reset Session Baseline", systemImage: "arrow.counterclockwise")
                    }
                }

                Section("SERVER SIMULATION (MOCK)") {
                    if let mockClient = gameState.serverClient as? MockGameServerClient {
                        Button {
                            mockClient.triggerInterferenceStarted()
                        } label: {
                            Label("Simulate: INTERFERENCE_STARTED", systemImage: "exclamationmark.triangle")
                        }

                        Button {
                            mockClient.triggerInterferenceCleared()
                        } label: {
                            Label("Simulate: INTERFERENCE_CLEARED", systemImage: "checkmark.shield")
                        }

                        Menu {
                            Button("Step 1 (BLUE / 35%)") {
                                sendOverride(step: 1, mockClient: mockClient)
                            }
                            Button("Step 2 (RED / 65%)") {
                                sendOverride(step: 2, mockClient: mockClient)
                            }
                            Button("Step 3 (PURPLE / 100% + Coordinates)") {
                                sendOverride(step: 3, mockClient: mockClient)
                            }
                        } label: {
                            Label("Simulate: FINAL_PUZZLE_STEP_SET (New UUID)", systemImage: "gearshape.arrow.triangle.2.circlepath")
                        }

                        // Replay last override with identical ID to test deduplication
                        if let lastId = lastOverrideRequestId {
                            Button {
                                replayLastOverride(mockClient: mockClient)
                            } label: {
                                Label("Replay Last Override (Same ID: \(lastId.prefix(6))...)", systemImage: "arrow.clockwise.circle")
                            }
                        }

                        Button {
                            mockClient.triggerStopWaveEffectStarted()
                        } label: {
                            Label("Simulate: STOP_WAVE_EFFECT_STARTED", systemImage: "waveform.path")
                        }

                        Button {
                            mockClient.triggerGameCleared()
                        } label: {
                            Label("Simulate: GAME_CLEARED", systemImage: "flag.checkered")
                        }
                    } else {
                        Text("Connected to non-mock server client")
                            .foregroundStyle(.secondary)
                    }
                }

                Section("ACTIVE CONFIG PROVISIONAL TARGETS") {
                    ForEach(gameState.finalPuzzle.config.steps, id: \.step) { stepConfig in
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("Step \(stepConfig.step):")
                                    .font(.system(.subheadline, design: .monospaced).weight(.bold))
                                Text(stepConfig.requiredFilter.rawValue)
                                    .font(.system(.caption, design: .monospaced).weight(.semibold))
                                    .foregroundStyle(.cyan)
                            }
                            Text(String(format: "Target Yaw: %+.1f° (±%.0f°) | Elev: %+.1f° (±%.0f°)",
                                        stepConfig.targetYawDegrees, stepConfig.yawToleranceDegrees,
                                        stepConfig.targetElevationDegrees, stepConfig.elevationToleranceDegrees))
                                .font(.system(.caption2, design: .monospaced))
                                .foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 2)
                    }
                    Text("Note: 3D authoring calibration ref is 45° / 1.1m; gameplay provisional targets above are distinct.")
                        .font(.system(.caption2))
                        .foregroundStyle(.secondary)
                }

                Section("LIVE OBSERVATION & TRACKING") {
                    HStack {
                        Text("Tracking Status:")
                        Spacer()
                        Text(gameState.debugStatus)
                            .font(.system(.caption, design: .monospaced))
                    }
                    HStack {
                        Text("Camera Tracking Normal:")
                        Spacer()
                        Text(gameState.isTrackingNormal ? "YES" : "NO")
                            .foregroundStyle(gameState.isTrackingNormal ? .green : .red)
                    }
                    HStack {
                        Text("Floor Portal:")
                        Spacer()
                        Text(gameState.activeFloorPortalId ?? "NONE")
                            .font(.system(.caption, design: .monospaced))
                    }
                    HStack {
                        Text("Relative Yaw:")
                        Spacer()
                        Text(String(format: "%.1f°", gameState.relativeYawDegrees))
                            .font(.system(.body, design: .monospaced))
                    }
                    HStack {
                        Text("Relative Elevation:")
                        Spacer()
                        Text(String(format: "%.1f°", gameState.relativeElevationDegrees))
                            .font(.system(.body, design: .monospaced))
                    }
                    HStack {
                        Text("Relative Distance:")
                        Spacer()
                        Text(String(format: "%.2f m", gameState.relativeDistanceMeters))
                            .font(.system(.body, design: .monospaced))
                    }
                    HStack {
                        Text("Active Filter:")
                        Spacer()
                        Text(gameState.currentFilter.rawValue)
                            .font(.system(.caption, design: .monospaced))
                    }
                }

                Section("FINAL PUZZLE STATE") {
                    HStack {
                        Text("Unlocked:")
                        Spacer()
                        Text(gameState.isFinalPuzzleUnlocked ? "YES" : "NO")
                            .foregroundStyle(gameState.isFinalPuzzleUnlocked ? .green : .secondary)
                    }
                    HStack {
                        Text("Step:")
                        Spacer()
                        Text("Step \(gameState.finalPuzzleStep) / 3")
                    }
                    HStack {
                        Text("Progress:")
                        Spacer()
                        Text("\(gameState.finalPuzzleProgress) %")
                    }
                    if let coords = gameState.revealedCoordinates {
                        HStack {
                            Text("Coordinates:")
                            Spacer()
                            Text("RA \(coords.ra) / DEC \(coords.dec)")
                                .font(.system(.body, design: .monospaced).weight(.bold))
                                .foregroundStyle(.green)
                        }
                    }
                    if let lastScan = gameState.lastScanResult {
                        HStack {
                            Text("Last Scan:")
                            Spacer()
                            Text(String(describing: lastScan))
                                .font(.system(.caption2, design: .monospaced))
                        }
                    }
                }

                Section("OUTBOUND EVENT LOG (AR -> SERVER)") {
                    if gameState.serverClient.outboundLog.isEmpty {
                        Text("No outbound events sent yet.")
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(gameState.serverClient.outboundLog) { record in
                            VStack(alignment: .leading, spacing: 3) {
                                HStack {
                                    Text(record.type)
                                        .font(.system(.caption, design: .monospaced).weight(.bold))
                                        .foregroundStyle(.blue)
                                    Spacer()
                                    Text(record.timestamp, style: .time)
                                        .font(.system(.caption2, design: .monospaced))
                                        .foregroundStyle(.secondary)
                                }
                                Text("Payload: \(record.payloadSummary)")
                                    .font(.system(.caption2, design: .monospaced))
                                    .foregroundStyle(.secondary)
                            }
                            .padding(.vertical, 2)
                        }
                    }
                }
            }
            .navigationTitle("AR Debug Menu")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Close") { dismiss() }
                }
            }
        }
    }

    private func sendOverride(step: Int, mockClient: MockGameServerClient) {
        let newId = UUID().uuidString
        lastOverrideRequestId = newId
        lastOverrideStep = step
        mockClient.triggerFinalPuzzleStepSet(step: step, overrideRequestId: newId)
    }

    private func replayLastOverride(mockClient: MockGameServerClient) {
        guard let id = lastOverrideRequestId else { return }
        mockClient.triggerFinalPuzzleStepSet(step: lastOverrideStep, overrideRequestId: id)
    }
}
