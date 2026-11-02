import Foundation

private func productionSnapshot(_ version: Int, team: String = "A", unlocked: Bool = true) -> ARStateSyncData {
    ARStateSyncData(assigned:true,phase:"INTERFERENCE",interferenceCleared:true,finalPuzzleUnlocked:unlocked,coordinatesRevealed:false,
        stopWaveEffectStarted:false,stopWaveEffectStartedAt:nil,stopWaveEffectEndsAt:nil,gameClearedAt:nil,
        stateVersion:version,sessionId:"integration-session",teamId:team,timestamp:"2026-10-26T00:00:00.000Z")
}
private func productionEvent(_ type: String, version: Int = 10, team: String? = "A", payload: ARGameplayPayload) -> ARGameplayEnvelope {
    ARGameplayEnvelope(protocolVersion:"0.1",type:type,requestId:nil,sessionId:"integration-session",teamId:team,
        timestamp:"2026-10-26T00:00:01.000Z",stateVersion:version,payload:payload)
}
public func runProductionTransportTests() {
    var state = ARCommunicationState();state.setConnectionReady(true);_ = state.applySnapshot(productionSnapshot(10))
    let issue1 = "11111111-1111-4111-8111-111111111111", issue2 = "22222222-2222-4222-8222-222222222222"
    let qr1 = productionEvent("PARTICIPANT_JOIN_QR_SET",payload:.participantJoinQR(issueRequestId:issue1,joinUrl:"https://join.example.invalid/?code=fixture1",expiresAt:"2026-10-26T00:02:00.000Z"))
    _ = state.receive(qr1)
    assertEqual(state.participantJoinQR?.issueRequestId,issue1,"QR exact issue retained")
    assertTest(state.participantJoinQR!.isVisible(at:ProtocolDateFormatter.date(from:"2026-10-26T00:01:59.999Z")!),"QR visible before expiry")
    assertTest(!state.participantJoinQR!.isVisible(at:ProtocolDateFormatter.date(from:"2026-10-26T00:02:00.000Z")!),"QR hides at expiry")
    _ = state.receive(productionEvent("PARTICIPANT_JOIN_QR_SET",payload:.participantJoinQR(issueRequestId:issue2,joinUrl:"https://join.example.invalid/?code=fixture2",expiresAt:"2026-10-26T00:03:00.000Z")))
    assertEqual(state.participantJoinQR?.issueRequestId,issue2,"New QR replaces old QR at SAME gameplay version per PR34")
    _ = state.receive(qr1)
    assertEqual(state.participantJoinQR?.issueRequestId,issue2,"Duplicate previous QR cannot replace current issue")
    _ = state.receive(productionEvent("PARTICIPANT_JOIN_QR_SET",team:"B",payload:.participantJoinQR(issueRequestId:UUID().uuidString,joinUrl:"https://join.example.invalid/foreign",expiresAt:"2026-10-26T00:04:00.000Z")))
    assertEqual(state.participantJoinQR?.issueRequestId,issue2,"Foreign team QR ignored")
    _ = state.applySnapshot(productionSnapshot(10))
    assertEqual(state.participantJoinQR?.issueRequestId,issue2,"Same assignment sync does not reconstruct/replace ephemeral QR")
    let joinedWire = #"{"protocolVersion":"0.1","type":"PARTICIPANT_JOINED","sessionId":"integration-session","teamId":"A","timestamp":"2026-10-26T00:00:02.000Z","stateVersion":10,"payload":{}}"#
    let joined = try? ARGameplayEnvelope.decode(Data(joinedWire.utf8))
    assertEqual(joined?.payload,.participantJoined,"PARTICIPANT_JOINED decodes with an empty payload")
    assertTest((try? ARGameplayEnvelope.decode(Data(joinedWire.replacingOccurrences(of:#""payload":{}"#,with:#""payload":{"code":"x"}"#).utf8))) == nil,"PARTICIPANT_JOINED payload fields rejected")
    assertTest((try? ARGameplayEnvelope.decode(Data(joinedWire.replacingOccurrences(of:#""teamId":"A""#,with:#""teamId":null"#).utf8))) == nil,"PARTICIPANT_JOINED requires its team")
    _ = state.receive(joined!)
    assertTest(state.participantJoinQR == nil,"Participant join hides the used QR")
    assertEqual(state.joinedQRIssueId,issue2,"Participant join remembers the used issue so it is not reported as unavailable")
    let issue3 = "33333333-3333-4333-8333-333333333333"
    _ = state.receive(productionEvent("PARTICIPANT_JOIN_QR_SET",payload:.participantJoinQR(issueRequestId:issue3,joinUrl:"https://join.example.invalid/?code=fixture3",expiresAt:"2026-10-26T00:04:00.000Z")))
    assertEqual(state.participantJoinQR?.issueRequestId,issue3,"A QR reissued for another phone after the join is shown")
    _ = state.receive(joined!)
    assertTest(state.participantJoinQR == nil,"The next phone's join at the same gameplay version hides the reissued QR")
    assertEqual(state.joinedQRIssueId,issue3,"The second join belongs to the reissued QR")
    _ = state.commitValidatedScan(step:1)
    _ = state.commitValidatedScan(step:1)
    assertEqual(state.completedSteps,1,"Double completed-frame callback cannot advance twice")
    assertTest(state.pendingNotices.isEmpty,"Intermediate scan sends nothing")
    _ = state.commitValidatedScan(step:2);_ = state.commitValidatedScan(step:3);_ = state.commitValidatedScan(step:3)
    assertEqual(state.pendingNotices.count,1,"Final scan sends one logical request")
    assertTest(!state.coordinatesRevealed,"Local final scan never unlocks coordinates")
    let epoch = state.presentationGeneration
    _ = state.receive(productionEvent("TEAM_RESET",version:1,team:nil,payload:.teamReset(teamId:"B")))
    assertEqual(state.presentationGeneration,epoch,"Foreign reset ignored")
    let reset = productionEvent("TEAM_RESET",version:1,team:nil,payload:.teamReset(teamId:"A"))
    _ = state.receive(reset)
    assertEqual(state.presentationGeneration,epoch+1,"Reset invalidates presentation generation despite lower version")
    assertEqual(state.completedSteps,0,"Reset clears local steps")
    assertTest(state.pendingNotices.isEmpty && state.participantJoinQR == nil,"Reset clears old notices and QR")
    _ = state.applySnapshot(productionSnapshot(1,unlocked:false));state.setConnectionReady(true)
    _ = state.receive(reset)
    assertEqual(state.presentationGeneration,epoch+1,"Duplicate reset is harmless after resync")
    _ = state.applySnapshot(productionSnapshot(0))
    assertEqual(state.lastStateVersion,1,"Reset exception is one-shot; normal lower snapshot ignored again")
    _ = state.applySnapshot(productionSnapshot(2,team:"B"))
    assertTest(state.participantJoinQR == nil && state.completedSteps == 0,"Assignment change cannot inherit local progress")
    // Strict wire validation for newly supported message types.
    let valid: [String:Any] = ["protocolVersion":"0.1","type":"PARTICIPANT_JOIN_QR_SET",
        "sessionId":"integration-session","teamId":"A","timestamp":"2026-10-26T00:00:00.000Z","stateVersion":10,
        "payload":["issueRequestId":issue1,"joinUrl":"https://join.example.invalid/?code=fixture","expiresAt":"2026-10-26T00:02:00.000Z"]]
    assertTest((try? ARGameplayEnvelope.decode(JSONSerialization.data(withJSONObject:valid))) != nil,"QR exact wire accepted")
    var bad = valid;var payload = valid["payload"] as! [String:Any];payload["joinUrl"] = "javascript:alert(1)";bad["payload"] = payload
    assertTest((try? ARGameplayEnvelope.decode(JSONSerialization.data(withJSONObject:bad))) == nil,"Non-http QR rejected")
    payload["joinUrl"] = "https://join.example.invalid/space here"; bad["payload"] = payload
    assertTest((try? ARGameplayEnvelope.decode(JSONSerialization.data(withJSONObject:bad))) == nil,"Whitespace in join URL rejected by PR34 schema")
    payload["joinUrl"] = "https://join.example.invalid/" + String(repeating: "x", count: 512); bad["payload"] = payload
    assertTest((try? ARGameplayEnvelope.decode(JSONSerialization.data(withJSONObject:bad))) == nil,"Oversize join URL rejected by PR34 schema")
}
