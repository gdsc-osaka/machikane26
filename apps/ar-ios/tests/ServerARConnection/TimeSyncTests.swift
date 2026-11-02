import Foundation

// MARK: - TIME_SYNC と ServerClock（message-catalog 2.7）

public func runTimeSyncTests() {
    testServerClockSampleSelection()
    testServerClockRejectsAndResets()
    testTimeSyncWireFormat()
}

/// 単調な時計と OS の時計を手で進める。OS の時計は Server より 1.234 秒進んでいる
private final class FakeTime {
    var monotonic: TimeInterval = 1
    var wall = Date(timeIntervalSince1970: 1_000 + 1.234)
    lazy var clock = ServerClock(monotonicNow: { [unowned self] in self.monotonic }, wallNow: { [unowned self] in self.wall })
}

private func server(_ seconds: TimeInterval) -> Date { Date(timeIntervalSince1970: seconds) }

func testServerClockSampleSelection() {
    print("\n--- 18. ServerClock picks the shortest round trip ---")
    let time = FakeTime()
    assertEqual(time.clock.now(), time.wall, "Before any sample the OS clock is used")
    assertTest(time.clock.estimate == nil, "No estimate before any sample")

    // Server の時刻 = 単調な時計 + 999 秒。往復 80ms（上りだけ遅い）と 20ms（対称）
    assertTest(time.clock.addSample(sentAt: 1, serverReceivedAt: server(1_000.070), serverSentAt: server(1_000.070), receivedAt: 1.080),
               "A slow sample is accepted")
    assertTest(time.clock.addSample(sentAt: 2, serverReceivedAt: server(1_001.010), serverSentAt: server(1_001.010), receivedAt: 2.020),
               "A fast sample is accepted")
    time.monotonic = 3
    time.wall = Date(timeIntervalSince1970: 1_002 + 1.234)
    assertTest(abs(time.clock.now().timeIntervalSince1970 - 1_002) < 0.000_001, "The 20ms sample sets the Server time")
    if let estimate = time.clock.estimate {
        assertTest(abs(estimate.deviceAhead - 1.234) < 0.000_001, "The OS clock is reported 1.234s ahead")
        assertTest(abs(estimate.error - 0.010) < 0.000_001, "The error is half the round trip")
    } else {
        assertTest(false, "An estimate exists after samples")
    }
    time.monotonic = 123
    time.wall = Date(timeIntervalSince1970: 1_500)
    assertEqual(time.clock.now(), time.wall, "Expired samples fall back to the OS clock without a new sample")
    assertTest(time.clock.estimate == nil, "Expired samples are no longer reported as current")
    let reset = FakeTime()
    reset.clock.addSample(sentAt: 1, serverReceivedAt: server(1_000.005), serverSentAt: server(1_000.005), receivedAt: 1.010)
    assertTest(reset.clock.estimate != nil, "A valid sample supplies a clock estimate")
    reset.clock.reset()
    assertEqual(reset.clock.now(), reset.wall, "Reset returns to the OS clock")
    assertTest(reset.clock.estimate == nil, "Reset drops samples from the previous connection")

    // Server が受信から返信まで 300ms かけても、往復は 20ms と数える
    let busy = FakeTime()
    busy.clock.addSample(sentAt: 1, serverReceivedAt: server(1_000.010), serverSentAt: server(1_000.310), receivedAt: 1.320)
    assertTest(abs((busy.clock.estimate?.error ?? 0) - 0.010) < 0.000_001, "Server processing time is not network delay")

    let first = ServerClock.continuousSeconds()
    assertTest(ServerClock.continuousSeconds() >= first, "The continuous clock never goes back")
}

func testServerClockRejectsAndResets() {
    print("\n--- 19. ServerClock rejects bad samples and survives a clock jump ---")
    let time = FakeTime()
    assertTest(!time.clock.addSample(sentAt: 2, serverReceivedAt: server(1_001), serverSentAt: server(1_001.100), receivedAt: 2.050),
               "A negative round trip is rejected")
    assertTest(!time.clock.addSample(sentAt: 3, serverReceivedAt: server(1_002), serverSentAt: server(1_002), receivedAt: 6.100),
               "A round trip over 3 seconds is rejected")
    assertTest(time.clock.estimate == nil, "Rejected samples leave the OS clock in use")

    // 単調な時計が 5 秒止まったように見える食い違い: 往復は長いが、新しい offset が正しい
    time.clock.addSample(sentAt: 1, serverReceivedAt: server(1_000.005), serverSentAt: server(1_000.005), receivedAt: 1.010)
    time.clock.addSample(sentAt: 2, serverReceivedAt: server(1_006.050), serverSentAt: server(1_006.050), receivedAt: 2.100)
    time.monotonic = 3
    assertTest(abs(time.clock.now().timeIntervalSince1970 - 1_007) < 0.000_001, "A sample far outside the error drops older ones")

    // 2 分後: 水晶のずれで 6ms 進んだ。誤差の範囲内なので足し、古い方は期間外で外れる
    let aging = FakeTime()
    aging.clock.addSample(sentAt: 1, serverReceivedAt: server(1_000.002), serverSentAt: server(1_000.002), receivedAt: 1.004)
    aging.clock.addSample(sentAt: 121.1, serverReceivedAt: server(1_120.106), serverSentAt: server(1_120.106), receivedAt: 121.12)
    aging.monotonic = 122
    assertTest(abs(aging.clock.now().timeIntervalSince1970 - 1_120.996) < 0.000_001, "Samples older than two minutes are replaced")
}

func testTimeSyncWireFormat() {
    print("\n--- 20. TIME_SYNC wire format ---")
    let requestId = "b9bfc855-1c2f-4abe-a736-bb5b7d086062"
    let request = TimeSyncRequestEnvelope(requestId: requestId, timestamp: "2026-10-30T00:00:00.000Z")
    guard let data = try? JSONEncoder().encode(request),
          let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
        assertTest(false, "TIME_SYNC_REQUEST encodes")
        return
    }
    assertEqual(Set(json.keys), ["protocolVersion", "type", "requestId", "sessionId", "teamId", "timestamp", "payload"],
                "TIME_SYNC_REQUEST has the Schema keys and no stateVersion")
    assertEqual(json["type"] as? String, "TIME_SYNC_REQUEST", "type is TIME_SYNC_REQUEST")
    assertTest(json["sessionId"] is NSNull && json["teamId"] is NSNull, "A clock sample is not scoped to a session or team")
    assertEqual((json["payload"] as? [String: Any])?.count, 0, "payload is empty")

    func result(_ changes: [String: Any] = [:], payload: [String: Any]? = nil) -> Data {
        var top: [String: Any] = ["protocolVersion": "0.1", "type": "TIME_SYNC_RESULT", "requestId": requestId,
                                  "sessionId": NSNull(), "teamId": NSNull(), "timestamp": "2026-10-30T00:00:00.015Z",
                                  "payload": payload ?? ["receivedAt": "2026-10-30T00:00:00.012Z", "sentAt": "2026-10-30T00:00:00.015Z"]]
        for (key, value) in changes { top[key] = value }
        return try! JSONSerialization.data(withJSONObject: top)
    }
    let parsed = TimeSyncResult.parse(result())
    assertEqual(parsed?.requestId, requestId, "TIME_SYNC_RESULT parses")
    assertTest(abs((parsed?.serverSentAt.timeIntervalSince(parsed!.serverReceivedAt) ?? 0) - 0.003) < 0.000_001,
               "receivedAt and sentAt keep millisecond precision")
    assertTest(TimeSyncResult.parse(result(["sessionId": "session-01"])) == nil, "A scoped TIME_SYNC_RESULT is rejected")
    assertTest(TimeSyncResult.parse(result(["requestId": "not-a-uuid"])) == nil, "An invalid requestId is rejected")
    assertTest(TimeSyncResult.parse(result(["extra": true])) == nil, "An unknown top-level key is rejected")
    assertTest(TimeSyncResult.parse(result(payload: ["receivedAt": "2026-10-30T00:00:00.012Z"])) == nil, "A missing sentAt is rejected")
    assertTest(TimeSyncResult.parse(result(payload: ["receivedAt": "yesterday", "sentAt": "2026-10-30T00:00:00.015Z"])) == nil,
               "An invalid time is rejected")
}
