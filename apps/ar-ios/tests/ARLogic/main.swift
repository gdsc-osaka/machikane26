import Foundation

// MARK: - Standalone Test Suite for AR Logic (Vertical Slice)
// Tests Angle calculations, wraparound, exact inclusive tolerance edges,
// 3-step state machine (configured Yaw/Elevation targets and tolerances), atomic staff override validation
// (UUID, step range, coordinate nullability/ranges), duplicate suppression,
// coordinates acceptance when normal step 3 awaits server response,
// session reset, and transport Mock client round-trip logging.
//
// NOTE: Pure Foundation portable execution (simd import eliminated).

var totalTests = 0
var passedTests = 0

func assertTest(_ condition: Bool, _ name: String) {
    totalTests += 1
    if condition {
        passedTests += 1
        print("  [PASS] \(name)")
    } else {
        print("  [FAIL] \(name)")
    }
}

func testAngleCalculations() {
    print("\n--- 1. Angle Calculation & Exact Tolerance Edge Tests ---")

    // Substance center at (0, -0.25, 0), Camera at (0, 0.50, 1.0)
    let substance = SIMD3<Float>(0, -0.25, 0)
    let camera = SIMD3<Float>(0, 0.50, 1.0)
    let pose = AngleCalculator.computePose(substanceCenter: substance, cameraPosition: camera)

    assertTest(abs(pose.yawDegrees - 0.0) < 0.01, "Camera directly in front (+Z) has yaw = 0.0°")
    assertTest(pose.elevationDegrees > 30.0 && pose.elevationDegrees < 40.0, "Camera above substance has positive elevation (~36.8°)")
    assertTest(abs(pose.horizontalDistanceMeters - 1.0) < 0.001, "Horizontal distance is 1.0m")

    // Wraparound checks
    assertTest(abs(AngleCalculator.angleDifferenceDegrees(a: 179.0, b: -179.0) - 2.0) < 0.01, "Wraparound between 179° and -179° is 2°")
    assertTest(abs(AngleCalculator.angleDifferenceDegrees(a: 0.0, b: 350.0) - 10.0) < 0.01, "Wraparound between 0° and 350° is 10°")
    assertTest(abs(AngleCalculator.angleDifferenceDegrees(a: -170.0, b: 170.0) - 20.0) < 0.01, "Wraparound between -170° and 170° is 20°")
    assertTest(AngleCalculator.angleDifferenceDegrees(a: -150.0, b: 210.0) == 0.0, "Measured yaw -150° matches the production Step 3 target 210°")

    // Exact Inclusive Tolerance Edge Checks
    assertTest(AngleCalculator.isWithinTolerance(current: 15.0, target: 15.0, tolerance: 0.0), "Exact center is within 0 tolerance")
    assertTest(AngleCalculator.isWithinTolerance(current: 25.0, target: 15.0, tolerance: 10.0), "Inclusive upper edge: 15.0 + 10.0 = 25.0 is accepted")
    assertTest(AngleCalculator.isWithinTolerance(current: 5.0, target: 15.0, tolerance: 10.0), "Inclusive lower edge: 15.0 - 10.0 = 5.0 is accepted")
    assertTest(!AngleCalculator.isWithinTolerance(current: 25.05, target: 15.0, tolerance: 10.0), "Just beyond upper edge is rejected")
    assertTest(!AngleCalculator.isWithinTolerance(current: 4.95, target: 15.0, tolerance: 10.0), "Just beyond lower edge is rejected")
    assertTest(AngleCalculator.isWithinTolerance(current: 178.0, target: -179.0, tolerance: 5.0), "178° is within -179° ± 5° via wraparound (diff 3°)")
}

func testScanEvaluationAndStepProgression() {
    print("\n--- 2. SCAN Evaluation & 3-Step Progression Tests (Configured Targets/Tolerances) ---")

    let sm = FinalPuzzleStateMachine()

    // 1. Locked puzzle check
    var result = sm.evaluateScan(filter: .blue, currentYaw: 90, currentElevation: 45, isTrackingNormal: true)
    assertTest(result == .puzzleNotUnlocked, "Scan rejected when puzzle is locked")

    sm.unlockPuzzle()

    // 2. Tracking not ready check
    result = sm.evaluateScan(filter: .blue, currentYaw: 90, currentElevation: 45, isTrackingNormal: false)
    assertTest(result == .trackingNotReady, "Scan rejected when tracking is not normal")

    // 3. Wrong filter check (Step 1 requires BLUE)
    result = sm.evaluateScan(filter: .red, currentYaw: 90, currentElevation: 45, isTrackingNormal: true)
    assertTest(result == .wrongFilter(expected: .blue, actual: .red), "Scan rejected on wrong filter")

    // 4. Wrong angle check (Step 1 requires Yaw 90° ± 15°)
    result = sm.evaluateScan(filter: .blue, currentYaw: 45, currentElevation: 45, isTrackingNormal: true)
    if case .wrongAngle = result {
        assertTest(true, "Scan rejected when yaw is misaligned (45° vs target 90°)")
    } else {
        assertTest(false, "Scan should fail on misaligned yaw")
    }

    // 5. Successful Step 1 scan (BLUE + 90° yaw + 45° elevation)
    result = sm.evaluateScan(filter: .blue, currentYaw: 92.0, currentElevation: 46.0, isTrackingNormal: true)
    assertTest(result == .success(newStep: 1), "Scan succeeds with BLUE + matching angles (Elev ~45°) -> Step 1")
    assertTest(sm.currentStep == 1, "Current step is 1")
    assertTest(!sm.isLayerAVisible, "Pattern Layer A is removed after Step 1")
    assertTest(sm.isLayerBVisible, "Pattern Layer B is still visible after Step 1")
    assertTest(!sm.shouldSendCompletion(), "Step 1 does NOT trigger completion event")

    // 6. Successful Step 2 scan (RED + 135° yaw + 45° elevation)
    result = sm.evaluateScan(filter: .red, currentYaw: 133.0, currentElevation: 46.0, isTrackingNormal: true)
    assertTest(result == .success(newStep: 2), "Scan succeeds with RED + matching angles -> Step 2")
    assertTest(sm.currentStep == 2, "Current step is 2")
    assertTest(!sm.isLayerAVisible, "Pattern Layer A remains removed")
    assertTest(!sm.isLayerBVisible, "Pattern Layer B is removed after Step 2")
    assertTest(!sm.shouldSendCompletion(), "Step 2 does NOT trigger completion event")

    // 7. Successful Step 3 scan (PURPLE + 210° yaw, measured as -150°, + 45° elevation)
    result = sm.evaluateScan(filter: .purple, currentYaw: -152.0, currentElevation: 44.0, isTrackingNormal: true)
    assertTest(result == .success(newStep: 3), "Scan succeeds with PURPLE + matching angles -> Step 3")
    assertTest(sm.currentStep == 3, "Current step is 3")
    assertTest(sm.isCompleted, "Puzzle is marked completed")
    assertTest(sm.isConstellationBoosted, "Constellation glow boost is enabled at Step 3")

    // 8. Completion Event Deduplication
    assertTest(sm.shouldSendCompletion(), "shouldSendCompletion is true ONCE upon reaching Step 3")
    sm.markCompletionSent()
    assertTest(!sm.shouldSendCompletion(), "shouldSendCompletion is false after being marked sent")

    // 9. Subsequent scan on already completed puzzle
    result = sm.evaluateScan(filter: .purple, currentYaw: -150.0, currentElevation: 45.0, isTrackingNormal: true)
    assertTest(result == .alreadyCompleted, "Subsequent scan returns .alreadyCompleted")
    assertTest(!sm.shouldSendCompletion(), "Subsequent scan does not re-arm completion event")
}

func testStaffOverrideValidationAndDeduplication() {
    print("\n--- 3. Staff Override Atomic Validation & Monotonicity Tests ---")

    let sm = FinalPuzzleStateMachine()
    sm.unlockPuzzle()
    let sessionId = "session-test-01"
    let teamId = "A"

    // 1. Invalid UUID rejection
    let resBadUUID = sm.applyStepOverride(overrideRequestId: "not-a-uuid", targetStep: 2, coordinates: nil, sessionId: sessionId, teamId: teamId)
    assertTest(resBadUUID == .invalidPayloadRejection, "Invalid UUID is rejected atomically without recording dedup")
    assertTest(sm.appliedOverrideRequestIds.isEmpty, "Dedup table remained clean after bad UUID")

    // 2. Invalid Step range rejection
    let validUUID1 = UUID().uuidString
    let resBadStep = sm.applyStepOverride(overrideRequestId: validUUID1, targetStep: 4, coordinates: nil, sessionId: sessionId, teamId: teamId)
    assertTest(resBadStep == .invalidPayloadRejection, "Step 4 rejected as invalid payload")

    // 3. Step 3 without coordinates rejection
    let validUUID2 = UUID().uuidString
    let resStep3NilCoords = sm.applyStepOverride(overrideRequestId: validUUID2, targetStep: 3, coordinates: nil, sessionId: sessionId, teamId: teamId)
    assertTest(resStep3NilCoords == .invalidPayloadRejection, "Step 3 with nil coordinates rejected as invalid payload")

    // 4. Step 1 or 2 with non-nil coordinates rejection
    let validUUID3 = UUID().uuidString
    let dummyCoords = CelestialCoordinates(ra: 12, dec: 35)!
    let resStep1WithCoords = sm.applyStepOverride(overrideRequestId: validUUID3, targetStep: 1, coordinates: dummyCoords, sessionId: sessionId, teamId: teamId)
    assertTest(resStep1WithCoords == .invalidPayloadRejection, "Step 1 with non-nil coordinates rejected as invalid payload")

    // 5. Valid Step 2 override application
    let validUUID4 = UUID().uuidString
    let resStep2 = sm.applyStepOverride(overrideRequestId: validUUID4, targetStep: 2, coordinates: nil, sessionId: sessionId, teamId: teamId)
    assertTest(resStep2 == .applied(newStep: 2), "Valid Step 2 override applied")
    assertTest(sm.currentStep == 2, "Current step advanced to 2")

    // 6. Replay with SAME overrideRequestId is ignored as duplicate
    let resStep2Dup = sm.applyStepOverride(overrideRequestId: validUUID4, targetStep: 2, coordinates: nil, sessionId: sessionId, teamId: teamId)
    assertTest(resStep2Dup == .duplicateIgnored, "Same overrideRequestId is detected and ignored as duplicate")

    // 7. Stale step override attempt (step 1 when at step 2)
    let validUUID5 = UUID().uuidString
    let resStale = sm.applyStepOverride(overrideRequestId: validUUID5, targetStep: 1, coordinates: nil, sessionId: sessionId, teamId: teamId)
    assertTest(resStale == .staleStepIgnored(currentStep: 2, requestedStep: 1), "Stale step 1 ignored without rewinding progress")
    assertTest(sm.currentStep == 2, "Monotonic safeguard preserved: current step remains 2")

    // 8. Normal completion followed by Step 3 override coordinate injection
    // Simulate player advancing to Step 3 normally (awaiting server response: coords are nil)
    let smNormal = FinalPuzzleStateMachine()
    smNormal.unlockPuzzle()
    _ = smNormal.evaluateScan(filter: .blue, currentYaw: 90, currentElevation: 45, isTrackingNormal: true)
    _ = smNormal.evaluateScan(filter: .red, currentYaw: 135, currentElevation: 45, isTrackingNormal: true)
    _ = smNormal.evaluateScan(filter: .purple, currentYaw: -150, currentElevation: 45, isTrackingNormal: true)
    assertTest(smNormal.currentStep == 3, "Setup: smNormal reached Step 3 normally")
    assertTest(smNormal.revealedCoordinates == nil, "Setup: smNormal has no coordinates yet")

    let validUUID6 = UUID().uuidString
    let targetCoords = CelestialCoordinates(ra: 14, dec: 60)!
    let resStep3Inject = smNormal.applyStepOverride(overrideRequestId: validUUID6, targetStep: 3, coordinates: targetCoords, sessionId: sessionId, teamId: teamId)
    assertTest(resStep3Inject == .applied(newStep: 3), "Step 3 override successfully injects coordinates into normal completed state")
    assertTest(smNormal.revealedCoordinates == targetCoords, "Coordinates stored from Step 3 override injection")
}

func testSessionResetBehavior() {
    print("\n--- 4. Session Reset Behavior Tests (Scoped Cache Preservation) ---")

    let sm = FinalPuzzleStateMachine()
    sm.unlockPuzzle()
    let uuid = UUID().uuidString
    let coords = CelestialCoordinates(ra: 12, dec: 35)!
    _ = sm.applyStepOverride(overrideRequestId: uuid, targetStep: 3, coordinates: coords, sessionId: "s1", teamId: "A")

    assertTest(sm.currentStep == 3, "Setup: at step 3 before reset")
    assertTest(sm.revealedCoordinates != nil, "Setup: coordinates present before reset")

    // 1. Context change reset: preserve applied overrides cache
    sm.reset(keepAppliedOverrides: true)
    assertTest(sm.currentStep == 0, "After scoped reset: current step reset to 0")
    assertTest(!sm.isUnlocked, "After scoped reset: puzzle locked")
    assertTest(sm.appliedOverrideRequestIds["s1:A"]?.contains(uuid) == true, "After scoped reset: s1:A cache preserved")

    // 2. Full baseline reset: clear all caches
    sm.reset(keepAppliedOverrides: false)
    assertTest(sm.appliedOverrideRequestIds.isEmpty, "After full reset: applied override cache completely cleared")
}

func testMockClientTransportRoundTrip() {
    print("\n--- 5. Mock Client Transport Round-Trip, Stop Wave & Timestamp Tests ---")

    let client = MockGameServerClient()
    let sessionId = "test-session-123"
    let teamId = "A"

    client.start(sessionId: sessionId, teamId: teamId)

    var receivedEnvelopes: [ServerEventEnvelope] = []
    client.eventHandler = { envelope in
        receivedEnvelopes.append(envelope)
    }

    // 1. Send interference removal presented
    client.send(.interferenceRemovalPresented)
    assertTest(receivedEnvelopes.count == 1, "Received 1 response for removal presented")
    if let env = receivedEnvelopes.first {
        assertTest(env.sessionId == sessionId && env.teamId == teamId, "Response envelope contains matching session and team")
        assertTest(env.event == .interferenceRemovalPresentedResult(ok: true, finalPuzzleUnlocked: true), "Correct removal result received")
    }

    // 2. Send final puzzle completed
    client.send(.finalPuzzleCompleted)
    assertTest(receivedEnvelopes.count == 2, "Received response for final puzzle completed")
    if receivedEnvelopes.count >= 2 {
        let env = receivedEnvelopes[1]
        assertTest(env.event == .finalPuzzleCompletedResult(accepted: true, coordinates: client.defaultMockCoordinates), "Correct coordinates result received")
    }

    // 3. Check outbound log
    assertTest(client.outboundLog.count == 2, "Outbound log recorded exactly 2 sent events")
    assertTest(client.outboundLog[0].type == "FINAL_PUZZLE_COMPLETED", "Latest log item is FINAL_PUZZLE_COMPLETED")
    assertTest(client.outboundLog[1].type == "INTERFERENCE_REMOVAL_PRESENTED", "First log item is INTERFERENCE_REMOVAL_PRESENTED")

    // 4. Test Stop Wave Trigger with fractional RFC3339 timestamps
    client.triggerStopWaveEffectStarted(durationSeconds: 10.0)
    assertTest(receivedEnvelopes.count == 3, "Received stop wave effect envelope")
    if let env = receivedEnvelopes.last, case let .stopWaveEffectStarted(started, startedAt, endsAt) = env.event {
        assertTest(started, "Stop wave started is true")
        let isoFormatter = ISO8601DateFormatter()
        isoFormatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let parsedStart = isoFormatter.date(from: startedAt)
        let parsedEnd = isoFormatter.date(from: endsAt)
        assertTest(parsedStart != nil, "startedAt is valid fractional RFC3339 timestamp")
        assertTest(parsedEnd != nil, "endsAt is valid fractional RFC3339 timestamp")
        if let s = parsedStart, let e = parsedEnd {
            let diff = e.timeIntervalSince(s)
            assertTest(abs(diff - 10.0) < 0.1, "Duration between startedAt and endsAt is ~10.0s")
        }
    }

    client.stop()
}

// MARK: - Main Execution

print("========================================")
print(" MACHIKANE AR LOGIC STANDALONE TEST SUITE ")
print("========================================")

func testCoordinateDegreeContract() {
    print("\n--- Coordinate degree contract ---")
    assertTest(CelestialCoordinates(ra: 217, dec: -62) != nil, "Adopted RA 217° / DEC -62° is valid")
    assertTest(CelestialCoordinates(ra: 0, dec: -90) != nil, "Lower degree boundaries are valid")
    assertTest(CelestialCoordinates(ra: 359, dec: 90) != nil, "Upper degree boundaries are valid")
    assertTest(CelestialCoordinates(ra: -1, dec: 0) == nil, "RA below 0 is rejected")
    assertTest(CelestialCoordinates(ra: 360, dec: 0) == nil, "RA 360 is rejected")
    assertTest(CelestialCoordinates(ra: 0, dec: -91) == nil, "DEC below -90 is rejected")
    assertTest(CelestialCoordinates(ra: 0, dec: 91) == nil, "DEC above 90 is rejected")
    let valid = Data("{\"ra\":217,\"dec\":-62}".utf8)
    let invalid = Data("{\"ra\":360,\"dec\":-62}".utf8)
    assertTest((try? JSONDecoder().decode(CelestialCoordinates.self, from: valid)) == CelestialCoordinates(ra: 217, dec: -62), "Decode signed coordinates")
    assertTest((try? JSONDecoder().decode(CelestialCoordinates.self, from: invalid)) == nil, "Decoder rejects out-of-range coordinates")
}

testCoordinateDegreeContract()
testAngleCalculations()
testScanEvaluationAndStepProgression()
testStaffOverrideValidationAndDeduplication()
testSessionResetBehavior()
testMockClientTransportRoundTrip()

print("\n========================================")
print("TEST SUMMARY: \(passedTests) / \(totalTests) passed")
if passedTests == totalTests {
    print("ALL TESTS PASSED SUCCESSFULLY! (EXIT 0)")
    exit(0)
} else {
    print("SOME TESTS FAILED! (EXIT 1)")
    exit(1)
}
