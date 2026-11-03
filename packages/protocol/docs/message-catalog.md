# WebSocketメッセージカタログ

Status: Working Draft  
Protocol Version: 0.1  
対象: Participant Web / Staff Web / AR / Hardware / Game Server

## 1. この文書の使い方

各班が機能を実装するときに最初に確認する、WebSocket信号のクイックリファレンスです。

各項目には次だけを記載します。

- いつ送るか
- 誰から誰へ送るか
- `type` と `payload`
- 対応するresultまたは後続event

JSON例では共通Envelopeを省略しています。実際の送信時は通信共通処理が `protocolVersion`、`requestId`、`sessionId`、`teamId`、`timestamp`、必要なServer messageの `stateVersion` を付与します。

```json
{
  "protocolVersion": "0.1",
  "type": "FINAL_PUZZLE_COMPLETED",
  "requestId": "123e4567-e89b-42d3-a456-426614174003",
  "sessionId": "session-001",
  "teamId": "A",
  "timestamp": "2026-10-05T10:00:00.000Z",
  "payload": {}
}
```

field名、型、必須条件、enum、数値範囲の機械的な正本は [`../schemas/websocket-message.schema.json`](../schemas/websocket-message.schema.json) です。カタログとSchemaに差異がある場合は推測で実装せず、両方を同じ変更で修正します。ゲーム全体は [共通仕様](../../../docs/game-flow.md)、通信の横断ルールは [protocol-design.md](./protocol-design.md)、追加判断が必要な項目は [open-decisions.md](./open-decisions.md) を参照してください。

## 2. 接続・共通処理

### 2.1 CLIENT_HELLO / CLIENT_HELLO_RESULT

ARまたはHardwareがWebSocket接続・再接続直後の最初に送ります。Participant WebとStaff WebはCookieで認証するため送りません。

AR / Hardware → Server:

```json
{
  "type": "CLIENT_HELLO",
  "payload": {
    "role": "AR",
    "clientId": "ipad-ar-01",
    "clientVersion": "0.1.0",
    "deviceToken": "<token>"
  }
}
```

Server → 送信元端末:

```json
{
  "type": "CLIENT_HELLO_RESULT",
  "payload": {
    "accepted": true,
    "role": "AR",
    "clientId": "ipad-ar-01",
    "assignedSessionId": "session-001",
    "assignedTeamId": "A"
  }
}
```

Hardwareと未割り当てARでは `assignedSessionId` と `assignedTeamId` を `null` にします。

### 2.2 ERROR

requestを処理できなかった場合にServerから送信元へ返します。元requestを特定できる場合は、共通Envelopeの `requestId` に同じ値を入れます。

```json
{
  "type": "ERROR",
  "payload": {
    "code": "INVALID_STATE",
    "message": "このphaseでは実行できません",
    "retryable": false,
    "details": {
      "field": "phase"
    }
  }
}
```

`details`は任意です。現在使用する詳細fieldは `field` と `retryAfterMs` だけです。

### 2.3 STATE_SYNC_REQUESTED / STATE_SYNC

接続直後、再接続後、または現在状態を取り直したいときにClientから送ります。

Client → Server:

```json
{
  "type": "STATE_SYNC_REQUESTED",
  "payload": {}
}
```

Serverはroleに応じた完全snapshotを `STATE_SYNC` で返します。

Participant Web向け:

```json
{
  "type": "STATE_SYNC",
  "payload": {
    "role": "PARTICIPANT_WEB",
    "sessionStatus": "ACTIVE",
    "phase": "INTERFERENCE",
    "teamId": "A",
    "wavelength": null,
    "sensitivity": null,
    "interferenceCleared": false,
    "finalPuzzleUnlocked": false,
    "coordinatesRevealed": false,
    "ready": false,
    "stopWaveEffectStarted": false,
    "stopWaveEffectStartedAt": null,
    "stopWaveEffectEndsAt": null,
    "gameClearedAt": null,
    "result": null,
    "afterStoryAvailableUntil": "2027-01-01T00:00:00+09:00",
    "interferenceStartedAt": "2026-10-05T10:02:00.000Z",
    "interferenceEndsAt": "2026-10-05T10:20:00.000Z",
    "observation": {
      "yaw": 210,
      "correct": true
    },
    "coordinatesSubmission": null
  }
}
```

- `interferenceEndsAt`: 未知信号の警告からの制限時間が切れる時刻です。Serverが干渉開始時に確定し、再接続・遅れて参加・再読み込みでは変わりません。Staffの `INTERFERENCE_DEADLINE_ADJUST_REQUESTED`（4.7）でだけ動き、そのときServerが `STATE_SYNC` を送り直します。干渉開始前は `null`。Participant Webは `INTERFERENCE_STARTED` を受け取ったら `STATE_SYNC_REQUESTED` で取り直します。
- `interferenceStartedAt`: 制限時間の数え始め（干渉開始時刻）です。締切を調整しても動きません。クリアタイムと残り時間の割合はここから数えます。干渉開始前は `null`。旧Serverとの互換性のため省略可能。
- `observation`: このteamが最後に送った小謎の観測と正誤です。未送信は `null`。
- `coordinatesSubmission`: このteamが最後に送った座標と、RA・DECそれぞれの正誤です。未送信は `null`。正解の値は含めません。
- 停止波・クリア（`stopWaveEffect*`・`gameClearedAt`）と `result` は保存済みの状態から組み立てます。

Staff Web向け:

```json
{
  "type": "STATE_SYNC",
  "payload": {
    "role": "STAFF_WEB",
    "sessionStatus": "ACTIVE",
    "phase": "INTERFERENCE",
    "teams": [
      {
        "teamId": "A",
        "wavelength": null,
        "sensitivity": null,
        "interferenceCleared": false,
        "finalPuzzleUnlocked": false,
        "coordinatesRevealed": false,
        "ready": false,
        "result": null,
        "observation": { "yaw": 210, "correct": true },
        "coordinatesSubmission": {
          "coordinates": { "ra": 200, "dec": -25 },
          "raCorrect": true,
          "decCorrect": false
        }
      }
    ],
    "stopWaveEffectStarted": false,
    "stopWaveEffectStartedAt": null,
    "stopWaveEffectEndsAt": null,
    "gameClearedAt": null,
    "interferenceStartedAt": "2026-10-05T10:02:00.000Z",
    "interferenceEndsAt": "2026-10-05T10:20:00.000Z",
    "participatingTeamIds": ["A"]
  }
}
```

`interferenceStartedAt`・`interferenceEndsAt` はParticipant Web向けと同じ制限時間。NOVAの18分タイマーはこの締切とServer時刻から残り時間を出す。干渉開始前は `null`。旧Serverとの互換性のため省略可能。

`participatingTeamIds` はQRから入場したチーム。完了判定や演出の自動進行を、参加していないチームに引きずられないようにするために使う。

`finalTransmissionReason` は最終送信へ移行した理由。`STAFF` はスタッフ・運営操作、`TIMEOUT` はServerの制限時間切れ、`ALL_READY` は参加チーム（QRで入場したチーム。誰も入場していなければA〜D）が全て座標を入力し終えたことによるServerの自動遷移で、未遷移・旧保存データとStaffが干渉中へ戻したあと（8.2）は `null`。旧Serverとの互換性のため省略可能。Staff/NOVA向けにのみ送り、AR・Hardwareのpayloadは変更しない。時間切れの移行後にスタッフが同じ操作を再送しても、理由は `TIMEOUT` のまま維持する。NOVAはこれを使い、大謎やQ04の完了を待たずQ05へ進める。

割り当て済みAR向け:

```json
{
  "type": "STATE_SYNC",
  "payload": {
    "role": "AR",
    "assigned": true,
    "phase": "INTERFERENCE",
    "interferenceCleared": true,
    "finalPuzzleUnlocked": true,
    "coordinatesRevealed": false,
    "stopWaveEffectStarted": false,
    "stopWaveEffectStartedAt": null,
    "stopWaveEffectEndsAt": null,
    "gameClearedAt": null
  }
}
```

ARは `coordinatesRevealed: true` なら完了・表示解禁状態を復元し、初めから保持している固定RA・DECを表示します。`false` または未割り当ての `null` では表示しません。snapshotに座標値は含めません。未完了の場合、通信再接続ではメモリ内の途中Stepを維持し、アプリ終了・再起動ではStep 0からやり直します。過去のStaff強制指示はsnapshotに含めず、途中進行へ再適用しません。

未割り当てAR向け:

```json
{
  "type": "STATE_SYNC",
  "payload": {
    "role": "AR",
    "assigned": false,
    "phase": null,
    "interferenceCleared": null,
    "finalPuzzleUnlocked": null,
    "coordinatesRevealed": null,
    "stopWaveEffectStarted": null,
    "stopWaveEffectStartedAt": null,
    "stopWaveEffectEndsAt": null,
    "gameClearedAt": null
  }
}
```

Hardware向け:

```json
{
  "type": "STATE_SYNC",
  "payload": {
    "role": "HARDWARE",
    "activeEffects": []
  }
}
```

`activeEffects` は再接続・再同期時点で有効な**出力状態の完全snapshot**です。Hardwareは配列に含まれない状態や予約を解除してから、含まれる状態を適用します。

| `effectType` | 意味 | 有効になるevent |
|---|---|---|
| `INTERFERENCE_WARNING_LIGHT` | LEDの警告点灯を継続 | `INTERFERENCE_STARTED` |
| `DIM_LIGHT` | LEDを減光した状態で維持 | `INTERFERENCE_ALL_TEAMS_COMPLETED` |
| `STOP_WAVE` | `startedAt`から`endsAt`までの停止波。開始前も予約として含む | `STOP_WAVE_EFFECT_STARTED` |

`INTERFERENCE_STARTED`を受けたときは警告音も鳴らしますが、受信時刻ではなく`payload.effectAt`に開始します。音は一度限りとして扱い、snapshotには含めません。`INTERFERENCE_COMPLETED`の成功音も再接続時に再生しません。空配列は通常出力を意味します。減光は警告点灯を置き換えます。

`STOP_WAVE`は`{ "effectType": "STOP_WAVE", "startedAt": "2026-10-30T00:00:02Z", "endsAt": "2026-10-30T00:00:17Z" }`の形で同期します。開始前は直前の警告点灯／減光と予約を一緒に含み、開始時刻で停止波がそれらを置き換えます。演出中はSTOP_WAVEだけ、終了後は空配列にします。機器は受信時刻ではなく同じ絶対時刻で開始・終了し、演出中の再接続は途中状態へ復元します。音PCは対応する音源の経過位置から再開し、LEDは同じ時刻範囲の出力を復元します。snapshotは再生開始指示の追加発火ではなく、同じ予約・現在状態の置換です。重複受信で最初から再生し直しません。

警告点灯中のsnapshot例:

```json
{
  "type": "STATE_SYNC",
  "sessionId": null,
  "teamId": null,
  "stateVersion": 12,
  "payload": {
    "role": "HARDWARE",
    "activeEffects": [{ "effectType": "INTERFERENCE_WARNING_LIGHT" }]
  }
}
```

全team完了後は `activeEffects` が `[{ "effectType": "DIM_LIGHT" }]` になり、通常状態へ戻すsnapshotは空配列です。Hardwareは古い `stateVersion` のsnapshotを適用せず、新しい完全snapshotで現在の出力状態を置き換えます。

中謎の `wavelength` は単位を nm とし、候補値を `450`、`420`、`590`、`640` とします。色の目安は `450` = 青、`420` = 紫〜青、`590` = 黄〜橙、`640` = 赤です。また、`sensitivity` は「感度」を表し、候補値を `Low`、`Mid`、`High`、`Max` とします。これはゲーム上の4択候補であり、request / result payload の確定とは別に扱います。

正解設定は全team共通で `wavelength: 590`、`sensitivity: High` です。Serverだけが正解として参照し、Participant向けの状態同期や通常ログへ正解設定を含めません。

### 2.4 AR_SESSION_ASSIGNMENT_SET

Server → 対象ARの管理接続へdirect。保存済みの新session割当を通知する。

```json
{
  "type": "AR_SESSION_ASSIGNMENT_SET",
  "payload": {
    "switchId": "sw_002",
    "assignmentVersion": 12,
    "sessionId": "session-02",
    "teamId": "A"
  }
}
```

管理messageのEnvelopeはsessionId・teamIdがnull、stateVersionなし。この指示はrequestIdなし。ARは管理接続を維持して旧QR・旧ゲーム処理を解除し、新ゲーム接続でHELLO・STATE_SYNCを行う。再送で割当世代を増やさない。

| field | 制約・意味 |
|---|---|
| `switchId` | 一括切替の操作ID。既存IDの制約（1〜64文字、英数字・underscore・hyphen） |
| `assignmentVersion` | 端末ごとの割当世代。1〜9007199254740991の整数。新しい割当でだけ増加 |
| `sessionId` | 接続先session。既存IDの制約 |
| `teamId` | 固定担当のA〜D |

Serverは操作・希望割当と認可割当を保存してから、認証したclientIdの管理接続へ送る。payloadへ別のdeviceIdやcredentialを追加しない。同じ指示の再送ではARは不足する処理だけを行い、完了済みなら現在の報告を返す。旧versionは適用せず、同じversionで異なるswitchId・割当は矛盾として扱う。

契約のSchema・生成物は実装済みだが、管理DO・公開管理入口・実接続やQR発行IDの業務照合は後続実装。[全体仕様](../../../docs/qr-session-ar-spec.md)と班別手順書に従う。

### 2.5 AR_SESSION_SWITCH_STATUS

AR → Serverの管理接続。requestId必須。同じ報告の再送は同じID、状態が変わる報告は新IDを使う。

EnvelopeのsessionId・teamIdはnull、stateVersionは禁止。payloadのswitchId・assignmentVersion・status・issueRequestIdはすべて必須。requestIdは既存のUUID形式で、UUID v7を推奨する。

```json
{
  "type": "AR_SESSION_SWITCH_STATUS",
  "payload": {
    "switchId": "sw_002",
    "assignmentVersion": 12,
    "status": "CONNECTED",
    "issueRequestId": null
  }
}
```

CONNECTEDは新ゲーム接続のHELLO認証・初回STATE_SYNC完了。Serverも実接続を確認する。

```json
{
  "type": "AR_SESSION_SWITCH_STATUS",
  "payload": {
    "switchId": "sw_002",
    "assignmentVersion": 12,
    "status": "READY",
    "issueRequestId": "019a2f00-0000-7000-8000-000000000010"
  }
}
```

READYは#34の今回のQRを期限内に画面へ表示した後。Serverは最新発行IDと割当・実接続・期限を照合する。ゲームのTEAM_READYや参加者ログインの完了ではない。

```json
{
  "type": "AR_SESSION_SWITCH_STATUS",
  "payload": {
    "switchId": "sw_002",
    "assignmentVersion": 12,
    "status": "FAILED",
    "issueRequestId": "019a2f00-0000-7000-8000-000000000010",
    "errorCode": "QR_RENDER_FAILED",
    "retryable": true
  }
}
```

FAILEDだけはerrorCodeとretryableも必須。retryableはbooleanで復旧・再試行の可否を示すが、ARがcodeを発行したり旧sessionへ戻ったりする権限は与えない。単なるQR配信待ちではFAILEDを送らない。

| status | issueRequestId | 追加field |
|---|---|---|
| `CONNECTED` | 必ずnull。項目は省略しない | なし |
| `READY` | #34から受け取った今回の発行UUID | なし |
| `FAILED` | 下記errorCodeに応じたUUIDまたはnull | `errorCode`・`retryable` |

| errorCode | 意味 | issueRequestId |
|---|---|---|
| `GAME_CONNECTION_FAILED` | ゲーム接続失敗 | null |
| `GAME_AUTHENTICATION_FAILED` | ゲーム接続の認証失敗 | null |
| `ASSIGNMENT_MISMATCH` | 指示と認証・同期結果の割当が不一致 | null |
| `STATE_SYNC_TIMEOUT` | 初期同期timeout | null |
| `QR_RENDER_FAILED` | 受信したQRの描画失敗 | 発行UUID必須 |
| `QR_UNAVAILABLE` | 再起動等で表示するURLを失った | 発行UUIDが分かれば指定、不明ならnull |
| `QR_EXPIRED` | 表示対象QRの期限切れ | 発行UUID必須 |

発行前の接続失敗例:

```json
{
  "type": "AR_SESSION_SWITCH_STATUS",
  "payload": {
    "switchId": "sw_002",
    "assignmentVersion": 12,
    "status": "FAILED",
    "issueRequestId": null,
    "errorCode": "STATE_SYNC_TIMEOUT",
    "retryable": true
  }
}
```

URLと発行IDを失った場合の例:

```json
{
  "type": "AR_SESSION_SWITCH_STATUS",
  "payload": {
    "switchId": "sw_002",
    "assignmentVersion": 12,
    "status": "FAILED",
    "issueRequestId": null,
    "errorCode": "QR_UNAVAILABLE",
    "retryable": true
  }
}
```

QR関連の失敗は発行IDで相関し、旧QRの遅い描画失敗で新QRのREADYを壊さない。QR_UNAVAILABLEはURLと発行IDの両方を失う場合があるためnullを許可する。画像生成・message受信・socketのopenだけをCONNECTED／READYとしない。

### 2.6 AR_SESSION_SWITCH_STATUS_RESULT

Server → 報告元ARへdirect。検証・保存後、元報告と同じrequestIdで受理を返す。管理用のためstateVersionは付けない。

```json
{
  "type": "AR_SESSION_SWITCH_STATUS_RESULT",
  "payload": {
    "ok": true,
    "switchId": "sw_002",
    "assignmentVersion": 12
  }
}
```

CONNECTEDは実際のゲーム接続・認証・初回同期と割当も検証する。READYでは次の全条件を確認する。

- 認証されたclientIdが対象端末で、現在のswitchId・version・session/teamと一致する。
- 新GameStateの実接続・認証・初回同期が確認できる。
- issueRequestIdが今回の割当で最新の成功発行IDと一致する。
- expiresAtがServer時刻で有効で、失効・置換された旧発行ではない。

Serverの接続確認とAR報告の到着順は固定しない。実接続情報の確認待ちは保留・再照合し、即座に確定的な不一致と扱わない。ARはRESULT待ちで受信loopを止めず、後続のQR配信を処理する。

拒否は既存ERRORを使う。未認証はUNAUTHENTICATED、role・経路違いはFORBIDDEN、現在の割当・発行ID・期限と矛盾する報告はINVALID_STATE、同requestIdで異なる内容はCONFLICT、Server処理失敗はINTERNAL_ERROR。管理経路のERRORもsessionId・teamIdはnull、stateVersionなしとし、schema-validな元requestIdだけを反映する。

READYの受理・FAILEDの受理・4端末の準備完了・ゲーム開始を区別する。4/4は現在の条件を満たす端末数であり、ACK受信数ではない。Schema・identityチェックだけで業務上の受理条件を満たしたとは扱わない。

JSON形式は[device-control.schema.json](../schemas/device-control.schema.json)、認証・再接続・再送は[protocol-design.md](./protocol-design.md)を参照。通信例は他の信号と同じく本カタログへ置き、テストも本カタログのJSONを検証する。

### 2.6.1 AR_TEAM_CLAIM_REQUESTED / AR_TEAM_CLAIM_RESULT

匿名ARが管理WebSocket上でチームを確保する。競合した場合は占有端末IDと割当世代を返し、明示確認後にその両方を指定して上書きする。端末IDは認証情報ではない。

```json
{
  "type": "AR_TEAM_CLAIM_REQUESTED",
  "payload": {
    "teamId": "A",
    "takeover": false,
    "expectedOccupantId": null,
    "expectedAssignmentVersion": null
  }
}
```

```json
{
  "type": "AR_TEAM_CLAIM_RESULT",
  "payload": {
    "status": "CLAIMED",
    "teamId": "A",
    "sessionId": "session-02",
    "occupantId": "anon_12345678-1234-1234-1234-123456789abc",
    "assignmentVersion": 12
  }
}
```

管理messageのsessionId・teamIdはnullで、両messageはrequestIdを持つ。statusは `CLAIMED`、`TEAM_IN_USE`、`STALE`。予約だけでセッションがない場合、結果payloadのsessionIdはnullとなる。成功後に既存の割当指示を通知する。管理・ゲーム両HELLOの `deviceToken` は匿名ARに限り空文字を受け付け、従来のcredential端末とHardwareの認証は維持する。

### 2.7 TIME_SYNC_REQUEST / TIME_SYNC_RESULT

`effectAt`・`startedAt`・`endsAt` など演出の時刻は、すべてServerの時計で決まります。各端末はこのmessageでServerの時計との差を測り、演出の開始・終了をServerの時計に合わせた時刻で判断します。端末のOSの時刻同期には頼りません。会場の回線でNTP（UDP 123）が通るとは限らず、iOS・ブラウザでは同期先も同期できているかも分からず、Windowsの既定の同期は数日おきのためです。

Client → Server:

```json
{
  "type": "TIME_SYNC_REQUEST",
  "payload": {}
}
```

Server → 送ったconnectionだけ:

```json
{
  "type": "TIME_SYNC_RESULT",
  "payload": {
    "receivedAt": "2026-10-05T10:00:00.012Z",
    "sentAt": "2026-10-05T10:00:00.015Z"
  }
}
```

- 認証済みの全role（Participant Web、Staff Web、AR、Hardware）が、ゲーム用の接続とHardwareHubの接続のどちらでも送れます。ARとHardwareは `CLIENT_HELLO_RESULT` の後に送ります。未認証なら `UNAUTHENTICATED` です。
- connection単位のmessageなので、requestもRESULTも `sessionId`・`teamId` は `null` です。ゲーム状態・stateVersionを変えず、processed_requestsにも保存しません。同じrequestIdで送り直しても、その時点の時刻で答えます。
- `receivedAt` はServerがrequestを受け取った時刻、`sentAt` は返した時刻です（ms精度）。接続の再確認などServer内の処理時間は2つの差に入るので、往復時間には数えません。

端末はNTPと同じ式で計算します。

- requestを送った時刻をt0、RESULTを受け取った時刻をt3とし、端末の単調増加する時計で測ります（OSの時計が途中で直されても影響を受けないように）。t1 = `receivedAt`、t2 = `sentAt` です。
- 時計の差 `offset = ((t1 − t0) + (t2 − t3)) / 2`、往復時間 `delay = (t3 − t0) − (t2 − t1)`。Serverの時刻は「単調な時計 + offset」で、誤差は最大で `delay / 2` です。
- 接続（認証）直後に100ms間隔で8回送り、その後は接続中30秒ごとに3回送ります。直近2分の測定のうち `delay` が最も小さいものを使います。無線の待機からの復帰やServerの起動で遅れた測定は、これで外れます。
- `delay` が負、または3秒を超える測定は捨てます。新しい測定が今の値と誤差の範囲を超えて食い違ったら、端末の時計が止まったか飛んだとみなし、それまでの測定を捨てます。
- 最初の測定が返るまでは、OSの時計をそのまま使います。古いServerが `ERROR` を返したら、その接続では測定をやめてOSの時計を使います。

## 3. 観測

### 3.1 OBSERVATION_SUBMITTED / OBSERVATION_SUBMITTED_RESULT

参加者が観測結果（小謎の答え）を確定したときに送ります。入力するのは、観測装置が表示する物質がいちばん強く輝く水平角（`yaw`、0〜360度）だけです。反応色はAR端末が扱います。

Participant Web → Server:

```json
{
  "type": "OBSERVATION_SUBMITTED",
  "payload": {
    "pointId": "A-1",
    "yaw": 210
  }
}
```

Serverは観測結果を履歴として保存し、小謎の正解の角度（`game_puzzle_configs.correct_observation_yaw`。全session・全team共通）と一致したかを返します。正解の値そのものは返しません。

Server → 送信元Participant Web:

```json
{
  "type": "OBSERVATION_SUBMITTED_RESULT",
  "payload": {
    "ok": true,
    "observationId": "observation-001",
    "submittedAt": "2026-09-14T07:55:00.000Z",
    "correct": true
  }
}
```

- `correct: false` でも観測結果は保存し、`ok: true` を返します。Participant Webは角度を探し直すよう案内し、何度でも送り直せます。
- 一致判定は、設定された正解Yawを中心に角度の最短距離（0°と360°を同一視）で±10°（境界含む: 例として正解210°に対して200°・210°・220°は正解、199°・221°は不正解）を許容します。
- 観測結果は送信元にだけ返し、他teamへは共有しません。

### 3.2 OBSERVATION_OVERRIDE_REQUESTED / RESULT

参加者端末が使えないなどで観測を登録できないとき、Staffが代わりに送ります。対象teamはpayloadで指定し、Envelopeの `teamId` は `null` にします。

Serverは通常の `OBSERVATION_SUBMITTED` と同じようにObservationを保存し、同じ基準で判定します。代理入力だからといって判定を飛ばしません。正誤に関わらず保存し、結果は送信元のStaff Webにだけ返します。他teamへは共有しません。ここも通常の入力と同じ扱いです。

Staffは正解の角度を知っている前提の操作です。`correct` が `false` でも保存して `ok: true` を返すので、画面にそのまま出して入れ直せるようにします。

`pointId` が payload の `teamId` の担当する観測孔かどうかは、Serverが `observation_point_configs` の対応で検証します。`pointId` はチームとの対応を持たない自由な文字列なので、Schemaでは別のteamの孔を指定したpayloadを弾けません。対応しない組み合わせは `FORBIDDEN` を返します。

Staff Web → Server:

```json
{
  "type": "OBSERVATION_OVERRIDE_REQUESTED",
  "payload": {
    "teamId": "A",
    "pointId": "A-1",
    "yaw": 210
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "OBSERVATION_OVERRIDE_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A",
    "observationId": "observation-001",
    "submittedAt": "2026-09-14T07:55:00.000Z",
    "correct": true
  }
}
```

## 4. 中謎

### 4.1 INTERFERENCE_START_REQUESTED / RESULT / STARTED

Analysis終了後、Staffが未知信号開始ボタンを押したときに送ります。

Staff Web → Server:

```json
{
  "type": "INTERFERENCE_START_REQUESTED",
  "payload": {}
}
```

Serverはphaseを `INTERFERENCE` に変更してから、送信元Staff Webへ結果を返します。

```json
{
  "type": "INTERFERENCE_START_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "phase": "INTERFERENCE"
  }
}
```

Server → 同じsessionのParticipant Web / Staff Web / 割り当て済みAR、およびHardware:

```json
{
  "type": "INTERFERENCE_STARTED",
  "payload": {
    "phase": "INTERFERENCE",
    "effectAt": "2026-10-05T09:40:00.500Z"
  }
}
```

Participant Webは警告画面へ遷移し、ARはノイズ表示を開始し、Hardwareは警告音などの固定演出を開始します。現在はHardware専用effect messageへ変換せず、全roleが同じeventを受け取ってroleごとの動作を行います。

`effectAt` は、ARのノイズ表示・LEDの警告点灯・音PCの警告音をそろえて始めるための共通開始時刻です。Serverが干渉開始を確定した時刻に準備猶予（初期値500ms）を足して1回だけ決め、Hardwareへの再送でも変えません。ARとHardwareは受信した瞬間ではなく `effectAt` に開始し、`effectAt` を過ぎてから受け取ったときはすぐに開始します。音PCは警告音を `effectAt` からの経過位置から鳴らします。Participant Webの画面遷移と状態の確定は受信時に行い、`effectAt` を待ちません。時刻の判断は停止波と同じく、Serverの時計に合わせた時刻（2.7）で行います。

### 4.2 INTERFERENCE_SETTINGS_SUBMITTED / RESULT

Participant Webで、wavelengthとsensitivity（感度）の両方を選んだとき、およびどちらかを選び直したときに送ります。片方だけが選ばれている間は送りません。

Participant Web → Server:

```json
{
  "type": "INTERFERENCE_SETTINGS_SUBMITTED",
  "payload": {
    "wavelength": 590,
    "sensitivity": "High"
  }
}
```

Serverは対象teamの現在の値として保存し、両方が正解かを判定してから送信元へ返します。

Server → 送信元Participant Web:

```json
{
  "type": "INTERFERENCE_SETTINGS_SUBMITTED_RESULT",
  "payload": {
    "ok": true,
    "wavelength": 590,
    "sensitivity": "High",
    "interferenceCleared": true
  }
}
```

- `interferenceCleared: true` は両方が正解したことを表します。Participant Webは「信号と一致・干渉を解除中」を表示し、`FINAL_PUZZLE_UNLOCKED` を待ちます。正解の値そのものは返しません。
- 両方が初めて正解したとき、Serverは続けて該当teamのARへ `INTERFERENCE_CLEARED` を送ります。
- 正解後は値を変更できません。正解後の送信、および `phase` が `INTERFERENCE` 以外のときの送信は `INVALID_STATE` で拒否します。
- 保存した値はParticipant Web・Staff Web向け `STATE_SYNC` の `wavelength`・`sensitivity`・`interferenceCleared` に反映されます。

### 4.3 INTERFERENCE_CLEARED

Serverがwavelengthとsensitivity（感度）の両方を正解と判定したとき、該当teamのARへ送ります。ARはノイズ除去演出を開始します。

```json
{
  "type": "INTERFERENCE_CLEARED",
  "payload": {
    "cleared": true
  }
}
```

### 4.4 INTERFERENCE_REMOVAL_PRESENTED / RESULT

ARがノイズ除去後の表示を完了したときに送ります。

AR → Server:

```json
{
  "type": "INTERFERENCE_REMOVAL_PRESENTED",
  "payload": {}
}
```

Server → 送信元AR:

```json
{
  "type": "INTERFERENCE_REMOVAL_PRESENTED_RESULT",
  "payload": {
    "ok": true,
    "finalPuzzleUnlocked": true
  }
}
```

Server → Hardware:

中謎のノイズ除去表示をServerが受理した直後、対象teamの完了を1台の共有Hardwareへ通知します。`teamId` は完了したteamのIDを設定し、Hardwareは成功音を1回鳴らします。4teamならこのeventを合計4回受け取ります。これはteamごとに一度限りのeventで、再接続時の `STATE_SYNC` では再送しません。

```json
{
  "type": "INTERFERENCE_COMPLETED",
  "payload": {
    "completed": true,
    "effectType": "SUCCESS_SOUND"
  }
}
```

Server → Hardware:

session内の全teamの中謎完了をServerが確認したとき、session全体の演出開始を通知します。`teamId` は `null` です。Hardwareは全体LEDを `DIM_LIGHT` に切り替えます。このeventはsessionごとに一度だけ送信し、再接続時の `STATE_SYNC` では再送しません。

`effectAt` は減光を始める共通時刻です。`INTERFERENCE_STARTED` と同じく、Serverが完了を確定した時刻に準備猶予（初期値500ms）を足して決めます。LEDは受信時刻ではなく `effectAt` に減光し、過ぎてから受け取ったときはすぐに減光します。

```json
{
  "type": "INTERFERENCE_ALL_TEAMS_COMPLETED",
  "payload": {
    "completed": true,
    "effectType": "DIM_LIGHT",
    "effectAt": "2026-10-05T09:52:10.500Z"
  }
}
```

### 4.5 FINAL_PUZZLE_UNLOCKED

ノイズ除去表示完了をServerが受理した後、該当teamのParticipant Webへ送ります。Participant Webは大謎画面へ遷移します。

```json
{
  "type": "FINAL_PUZZLE_UNLOCKED",
  "payload": {
    "unlocked": true
  }
}
```

### 4.5 INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED / RESULT

中謎の `wavelength`・`sensitivity` をStaffが代わりに入れます。指定した項目だけを更新し、指定しない項目は変更しません。値は参加者の入力と同じ4択で、範囲外は `INVALID_MESSAGE` になります。更新後はServerが通常の入力と同じ判定を行い、両方が正解になった時点で `INTERFERENCE_CLEARED` 以降の通常の流れに入ります。

Staff Web → Server:

```json
{
  "type": "INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED",
  "payload": {
    "teamId": "A",
    "wavelength": 590,
    "sensitivity": "High"
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A"
  }
}
```

### 4.6 INTERFERENCE_CLEAR_OVERRIDE_REQUESTED / RESULT

代理入力でも中謎を通せないとき、Staffが突破扱いにします。Serverは `interference_cleared` と `final_puzzle_unlocked` を確定します。答えは記録しません。

通常完了はARの `INTERFERENCE_REMOVAL_PRESENTED` を受けてから大謎を解放しますが、この操作はその往復を飛ばして両方を同時に確定します。保存後の配信は次の順です。

1. `INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT` を送信元Staff Webへ。
2. `INTERFERENCE_CLEARED` を対象teamのARへ。ARに残ったノイズを消すために送ります。**ARが接続していなければ送りません。** この操作はAR障害のときに使うため、未接続でも受け付けます。ARは次に繋いだとき `STATE_SYNC` の `interferenceCleared: true` で状態を揃えます。
3. `INTERFERENCE_COMPLETED` をHardwareへ（成功音。teamごとに一度限り）。
4. `FINAL_PUZZLE_UNLOCKED` を対象teamのParticipant Webへ。
5. そのteamでsession内の全teamが中謎完了になったときだけ、`INTERFERENCE_ALL_TEAMS_COMPLETED` をHardwareへ（減光。sessionごとに一度限り）。

この操作のあとにARから `INTERFERENCE_REMOVAL_PRESENTED` が届いても、すでに `final_puzzle_unlocked` なので二重に解放しません。ARへは通常どおり `finalPuzzleUnlocked: true` のresultを返します。

Staff Web → Server:

```json
{
  "type": "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED",
  "payload": {
    "teamId": "A"
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "INTERFERENCE_CLEAR_OVERRIDE_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A"
  }
}
```

### 4.7 INTERFERENCE_DEADLINE_ADJUST_REQUESTED / RESULT

未知信号の警告からの制限時間（`interferenceEndsAt`）を、Staffが手動で延長・短縮します。`deltaSec` は秒単位の増減で、正なら延長、負なら短縮です。1回で±600秒まで、0は送りません。一時停止はありません。

制限時間の正本は Server の `interferenceEndsAt` だけです。Participant Webの残り時間、NOVAの18分タイマー、Serverの時間切れ（`FINAL_TRANSMISSION_STARTED`、`finalTransmissionReason: "TIMEOUT"`）はすべてこの値を読むので、調整はすべてに同時に効きます。

- 受け付けるのは `ACTIVE / INTERFERENCE` で、まだ締切を過ぎていないときだけです。干渉開始前、最終送信以降、ゲームクリア後は `INVALID_STATE` です。
- 短縮で現在時刻より前になる場合は現在時刻に丸め、その場で時間切れとして最終送信へ進めます。
- 数え始め（`interferenceStartedAt`）は動かしません。クリアタイムや残り時間の割合はこの時刻から数えます。
- 同じrequestIdの再送は保存済みの結果を返し、二重に足し引きしません。

保存後、`INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT` を送信元Staff Webへ返し、同じsessionのParticipant WebとStaff Webへ `STATE_SYNC` を送り直します。

Staff Web → Server:

```json
{
  "type": "INTERFERENCE_DEADLINE_ADJUST_REQUESTED",
  "payload": {
    "deltaSec": 60
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "INTERFERENCE_DEADLINE_ADJUST_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "interferenceStartedAt": "2026-11-02T10:00:00.000Z",
    "interferenceEndsAt": "2026-11-02T10:19:00.000Z"
  }
}
```

## 5. 大謎

### 5.1 FINAL_PUZZLE_COMPLETED / RESULT

AR内で3 Stepすべてに成功し、妨害線をすべて消したときに1回だけ送ります。物理フィルターは赤・青・緑・黄色の4種類で、正解順はStep 1が青、Step 2が赤、Step 3が紫（赤＋青）です。各Stepのfilter・角度と途中経過はAR内だけで判定・管理し、Serverへ送りません。

正解角度はStep順に水平（Yaw）90° → 135° → 210°、仰角（Elevation）は全Step45°です。210°はARの計測表示では−150°と同じ向きです。最終入力のRA・DECとは別の角度であり、通信payloadは引き続き空オブジェクトです。角度基準・許容幅は [ゲーム進行](../../../docs/game-flow.md#7-大謎) を参照してください。

AR → Server:

```json
{
  "type": "FINAL_PUZZLE_COMPLETED",
  "payload": {}
}
```

Serverは該当teamの大謎完了と座標表示可能状態を保存し、ARへ `accepted: true` を返します。ARは受理後に初めから保持している固定RA・DECを表示します。座標値は返しません。

Server → 送信元AR:

```json
{
  "type": "FINAL_PUZZLE_COMPLETED_RESULT",
  "payload": {
    "accepted": true
  }
}
```

### 5.2 FINAL_PUZZLE_COMPLETION_CONFIRMED

大謎完了をServerが保存した後、該当teamのParticipant Webと対象sessionのStaff Webへ送ります。途中のStep 1・2では送りません。

```json
{
  "type": "FINAL_PUZZLE_COMPLETION_CONFIRMED",
  "payload": {
    "coordinatesRevealed": true
  }
}
```

### 5.3 FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED / RESULT

アプリ再起動などで途中進行を失ったteamについて、Staffが対象teamの接続中のARへ進捗を戻すために送ります。`targetStep`は完了済みStep数で、1は35%、2は65%、3は100%完了・座標表示です。Step 1指定後はStep 2の謎から再開します。

対象ARが未接続ならServerは `INVALID_STATE` を返し、Staffは接続後に新しいrequestIdで再操作します。同じrequestIdの再送には保存済みresultだけを返し、強制指示をもう一度配信しません。resultの `ok: true` はServer側の受理結果であり、ARの表示完了を保証しません。Staffは表示を確認して、必要なら再接続後に再操作します。

Staff Web → Server:

```json
{
  "type": "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED",
  "payload": {
    "teamId": "A",
    "targetStep": 2
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A",
    "targetStep": 2
  }
}
```

### 5.4 FINAL_PUZZLE_STEP_SET

Staffのrequest処理を永続化した後、Serverから対象teamへ割り当てられた接続中のARへ一度送ります。`overrideRequestId` は元のStaff requestの `requestId` です。ARは同じIDの指示を一度だけ適用し、適用済みIDをsession・teamごとにメモリ内へ保持します。その後に通常進行で進めたStepを、同じ指示の重複受信で巻き戻しません。

`step`は完了済みStep数です。`step: 3` は完了・座標表示解禁を意味し、ARは保持済みの固定RA・DECを表示します。Step 1・2を含め、payloadに座標値は含めません。ServerはStep 3の受理時にParticipant WebとStaff Webへ `FINAL_PUZZLE_COMPLETION_CONFIRMED` も送ります。過去の強制指示は再接続時の `STATE_SYNC` で再配信しません。

```json
{
  "type": "FINAL_PUZZLE_STEP_SET",
  "payload": {
    "overrideRequestId": "123e4567-e89b-42d3-a456-426614174004",
    "step": 3
  }
}
```

### 5.5 COORDINATES_SUBMITTED / RESULT

ARへ表示された座標を参加者がParticipant Webへ入力したときに送ります。

Participant Web → Server:

```json
{
  "type": "COORDINATES_SUBMITTED",
  "payload": {
    "coordinates": {
      "ra": 12,
      "dec": 35
    }
  }
}
```

Server → 送信元Participant Web:

```json
{
  "type": "COORDINATES_SUBMITTED_RESULT",
  "payload": {
    "correct": false,
    "raCorrect": true,
    "decCorrect": false
  }
}
```

座標は整数の度数で、RAは0〜359、DECは−90〜90です。`raCorrect`・`decCorrect` はRA・DECそれぞれの正誤、`correct` は両方が正解のとき `true` です。Participant Webは合っている側の入力を確定表示し、違う側だけを入れ直してもらいます。正解の値そのものは返しません。

### 5.6 TEAM_READY

座標が正解してteamのready状態を確定した後、該当teamのParticipant Webと対象sessionのStaff Webへ送ります。

```json
{
  "type": "TEAM_READY",
  "payload": {
    "ready": true
  }
}
```

### 5.7 COORDINATES_OVERRIDE_REQUESTED / RESULT

座標をStaffが代わりに入れます。判定は通常の `COORDINATES_SUBMITTED` と同じで、結果を `correct` で返します。正解なら `TEAM_READY` まで通常の流れに入ります。

Staff Web → Server:

```json
{
  "type": "COORDINATES_OVERRIDE_REQUESTED",
  "payload": {
    "teamId": "A",
    "coordinates": {
      "ra": 12,
      "dec": 35
    }
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "COORDINATES_OVERRIDE_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A",
    "correct": true
  }
}
```

### 5.8 TEAM_READY_OVERRIDE_REQUESTED / RESULT

代理入力でも座標を通せないとき、Staffが正解扱いにしてREADYまで進めます。Serverは `ready` を確定し、通常と同じ `TEAM_READY` を配信します。座標値は記録しません。

Staff Web → Server:

```json
{
  "type": "TEAM_READY_OVERRIDE_REQUESTED",
  "payload": {
    "teamId": "A"
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "TEAM_READY_OVERRIDE_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A"
  }
}
```

## 6. 最終送信・ゲームクリア

### 6.1 FINAL_TRANSMISSION_REQUESTED / RESULT / STARTED

Staffが対象sessionの全Participant Webを「停止波を送信」ボタンの表示画面へ遷移させるときに送ります。ARはphaseを反映して停止波演出の待機・準備へ移ります。全teamのreadyは画面遷移の必須条件にしません。

受理条件:

- 認証済みStaffが対象sessionの接続から要求し、`sessionStatus=ACTIVE`かつ`phase=INTERFERENCE`であれば受理します。対象teamの進捗・ready・resultは変更しません。
- `ACTIVE / FINAL_TRANSMISSION`への再要求は成功扱いとし、phase・stateVersionを変更せず、開始eventも再配信しません。
- 開始前、`OBSERVATION`・`ANALYSIS`、ゲームクリア確定後（`gameClearedAt`あり）、session終了後は`INVALID_STATE`で拒否します。
- 同じrequestIdの再送は保存済みRESULTを返します。同じrequestIdで異なる操作・呼出元を指定した場合は`CONFLICT`です。
- 保存後に通知を取り逃した端末は`STATE_SYNC_REQUESTED`で現在のphaseを復元します。参加者ボタンの押下はServerの受理条件に含めません。

Staff Web → Server:

```json
{
  "type": "FINAL_TRANSMISSION_REQUESTED",
  "payload": {}
}
```

Server → 送信元Staff Web:

```json
{
  "type": "FINAL_TRANSMISSION_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "phase": "FINAL_TRANSMISSION"
  }
}
```

Server → 対象sessionの全Participant Web / 対象sessionのStaff Web / 対象sessionに割り当て済みの全AR:

```json
{
  "type": "FINAL_TRANSMISSION_STARTED",
  "payload": {
    "phase": "FINAL_TRANSMISSION"
  }
}
```

`FINAL_TRANSMISSION_STARTED` を受け取ったParticipant Webは停止波送信ボタンを表示し、ARはphaseを反映して停止波演出の待機・準備状態へ移ります。この時点では停止波演出を開始しません。共有Hardware（session・team割り当てなし）へはこの信号を送らず、Hardware側も演出を開始しません。

参加者がボタンを押したときの反応はWeb内だけのローカル演出とし、ServerやStaff Webへmessageを送りません。Staffは参加者がボタンを押す時間を取った後、別の `STOP_WAVE_EFFECT_REQUESTED` で全体演出を開始します。実際の停止波演出の同時再生は、後続の `STOP_WAVE_EFFECT_STARTED` の `startedAt` / `endsAt` を対象sessionの全Web・対象sessionに割り当て済みの全AR・共有Hardware共通の基準時刻として行います。ARの再接続時は `STATE_SYNC` の現在の `phase`、`stopWaveEffectStarted`、`stopWaveEffectStartedAt`、`stopWaveEffectEndsAt` に従って状態を復元します。

### 6.2 STOP_WAVE_EFFECT_REQUESTED / RESULT / STARTED

Staffが運営上よいタイミングで全体演出を開始するときに送ります。参加者ボタンの押下状態は開始条件にしません。

認証済みStaffからの`ACTIVE / FINAL_TRANSMISSION`に対する最初の要求で予約します。Serverの初期設定は準備猶予7秒・演出15秒で、実機測定後に変更可能です。準備猶予は、NOVAが押下後に「停止波の送信を開始します。3、2、1……送信！」を喋り、「送信！」を開始時刻に合わせるためです。同じrequestIdは保存済みRESULTを返し、別requestIdでも予約済みなら元のstartedAt／endsAtを返すだけで再配信・再予約しません。演出終了後も予約済み時刻を返せますが、正式終了済みのsessionに対する新規要求は拒否します。

演出終了時はreadyに関係なく全teamをCLEAREDとします。演出・クリア画面・後日談は全team共通です。readyは各teamの座標正解の進捗として保持します。

`STOP_WAVE_EFFECT_STARTED` は、受信した瞬間に演出を即時再生する通知ではなく、少し未来の共通開始時刻 `startedAt` を予約・確定して一斉開始するためのeventです。今回はServer指定の絶対時刻方式を採用します。Serverは配信時点より少し未来の共通絶対開始時刻 `startedAt` と終了時刻 `endsAt` を確定・保存し、`STOP_WAVE_EFFECT_REQUESTED_RESULT` と `STOP_WAVE_EFFECT_STARTED` で同一の `startedAt` / `endsAt` を返します。requestの受信瞬間や各クライアントのイベント受信時刻を開始時刻としません。配信から `startedAt` までの準備猶予時間（ms）や許容誤差の具体値は固定せず、通信遅延、時計差、演出の準備時間を含め、実際の開始時刻差が許容範囲に収まるかをスマートフォン（Web）、iPad（AR）、Hardwareを用いた実機試験で確認して決定します。

各端末は2.7の `TIME_SYNC_REQUEST` でServerとの時計差を測り、Serverの時計に合わせた時刻で `startedAt` / `endsAt` を判断します。OSの自動時刻同期は、最初の測定が返るまでの代わりとして有効にしておきます。測定に残る誤差（往復時間の半分以内）が演出上許容できるかは実機試験で確認します。

Staff Web → Server:

```json
{
  "type": "STOP_WAVE_EFFECT_REQUESTED",
  "payload": {}
}
```

Server → 送信元Staff Web:

```json
{
  "type": "STOP_WAVE_EFFECT_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "started": true,
    "startedAt": "2026-10-05T10:00:00.000Z",
    "endsAt": "2026-10-05T10:00:15.000Z"
  }
}
```

Server → 対象sessionの全Participant Web / 対象sessionのStaff Web / 対象sessionに割り当て済みの全AR、および共有Hardware:

```json
{
  "type": "STOP_WAVE_EFFECT_STARTED",
  "payload": {
    "started": true,
    "startedAt": "2026-10-05T10:00:00.000Z",
    "endsAt": "2026-10-05T10:00:15.000Z"
  }
}
```

`endsAt` は `startedAt` と同じ共通タイムライン上の終了時刻です。遅延受信や再接続を理由に開始・終了時刻をずらしません。Web / AR / HardwareはServerの時計に合わせた時刻（2.7）でServer指定の `startedAt` / `endsAt` を判断して共通タイムラインを扱います。要件はWeb / AR / Hardwareが同じタイミングで再生・出力を開始することであり、厳密なフレーム同期は要求しません。

配信範囲とEnvelope: WebとARは対象sessionに限定して配信し、他sessionのWebやARへは配信しません。共有Hardwareはsession・teamへ割り当てない共通演出端末です。Envelopeの `sessionId` は対象session、`teamId` は `null` とします。

通常接続時、Web / AR / Hardwareは次のように動作します。

- **開始前（端末現在時刻 < startedAt）**: Web、AR、Hardwareは即時再生・出力せず、`startedAt` が訪れるまで待機して同時に一斉開始（または出力・演出モード切替）します。eventの `started: true` だけを見て即時開始しません。
- **開始後（startedAt <= 端末現在時刻）**: 遅延受信時は、受信時点の共通タイムライン（演出中または終了後）に応じて状態や出力を切り替えます。Hardwareにアニメーションの途中位置へのシークを一律に要求しません。

Web / ARの表示・再生は次のルールで扱い、再接続時は既存の `STATE_SYNC` で復元します。

- **開始前（端末現在時刻 < startedAt）**: 即時再生せず、`startedAt` が訪れるまで待機して一斉開始します。
- **開始後かつ終了前（startedAt <= 端末現在時刻 < endsAt）**: 遅延受信時や再接続復元時は、`startedAt` からの経過時間に応じたタイムライン再生位置へシーク・復元して途中合流します。最初から再生し直しません。
- **終了後（端末現在時刻 >= endsAt）**: 演出完了状態へ直接復元し、演出を再生しません。

ARは再接続時に `STATE_SYNC` の既存項目（`phase`、`stopWaveEffectStarted`、`stopWaveEffectStartedAt`、`stopWaveEffectEndsAt`）を使用し、復元した共通開始・終了時刻に上記のWeb/AR向けルールを適用します。`stopWaveEffectStarted: true` だけで即時再生を開始せず、共通開始時刻が未来であれば待機します。

共有Hardwareの `STATE_SYNC.activeEffects` は、警告点灯・減光と時刻付きSTOP_WAVEの完全snapshotです。再接続時にHardwareはsnapshotに合わせ、過去の成功音など一度限りの演出を再実行しません。停止波は元の `startedAt` / `endsAt` を維持して復元し、終了後に再生し直しません。配信元sessionの切替・解除は空snapshotで予約を含めて解除します。

### 6.3 GAME_CLEARED

停止波演出の `endsAt` に到達し、Serverがゲームクリアを確定したときに全Participant WebとStaff Webへ送ります。

```json
{
  "type": "GAME_CLEARED",
  "payload": {
    "clearedAt": "2026-10-05T10:00:15.000Z"
  }
}
```

Participant Webはクリア画面へ遷移します。`GAME_CLEARED`と、参加者入れ替えを表す`SESSION_FINISHED`は別の状態です。

Serverは演出終了時に`gameClearedAt=endsAt`、`phase=FINISHED`を保存し、sessionStatusはACTIVEを維持します。Alarmが遅れて実行されても、clearedAtは元のendsAtから動かしません。全teamのresultをCLEAREDとして同時に保存し、次のSTATE_SYNCから参照できます。正式なsession終了はStaffの次枠切替操作に組み込む後続処理で行います。

## 7. 参加用QR

Participant Webはsession・team固有のQRから参加します（protocol-design 3.2）。Staffの操作でServerがteamのjoin codeを発行し、そのteamに割り当てられたARが参加URLをQRコードにして表示します。参加者がQRを読むとParticipant Webの `/join?code=...` が開き、HTTPの `POST /api/auth/participant/join` でjoin codeをParticipant Cookieへ交換します（WebSocket messageではありません）。

### 7.1 PARTICIPANT_JOIN_QR_REQUESTED / RESULT

Staffが、teamの参加者に参加用QRを読んでもらうときに送ります。teamごとに1回ずつ送ります。

Serverはjoin codeを発行してD1にhashだけを保存し、同じsession・teamの未使用のjoin codeを同じbatchで失効させます。join codeは発行直後から1回だけ使え、未使用でも25分後に失効します。対象teamのARが未接続なら、join codeを発行せず `INVALID_STATE` を返します（表示中の古いQRも失効させません）。D1にsession・teamが登録されていなければ `TEAM_NOT_FOUND`、sessionが終了していれば `INVALID_STATE` です。同じrequestIdの再送には保存済みresultだけを返し、join codeの再発行とARへの再配信は行いません。QRを出し直すときは新しいrequestIdで送ります。

resultの `ok: true` はServerが発行・配信したことを表し、ARの表示完了は保証しません。join code・参加URLはStaffへ返しません。

Staff Web → Server:

```json
{
  "type": "PARTICIPANT_JOIN_QR_REQUESTED",
  "payload": {
    "teamId": "A"
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "PARTICIPANT_JOIN_QR_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A",
    "expiresAt": "2026-10-05T10:25:00.000Z"
  }
}
```

### 7.2 PARTICIPANT_JOIN_QR_SET

`PARTICIPANT_JOIN_QR_REQUESTED` を受理した後、Serverから対象teamに割り当てられた接続中のARへ一度送ります。`issueRequestId` は元のStaff requestの `requestId` です。

ARは `joinUrl` の中身を解釈せず、そのままQRコードにして表示します。新しい `PARTICIPANT_JOIN_QR_SET` を受け取ったら前のQRを置き換えます（前のjoin codeはServerで失効済みです）。`expiresAt` を過ぎたら表示をやめます。Serverは生のjoin codeを保存しないため、ARの再接続時の `STATE_SYNC` ではQRを再配信しません。再接続後に表示が必要ならStaffが新しいrequestIdで発行し直します。

```json
{
  "type": "PARTICIPANT_JOIN_QR_SET",
  "payload": {
    "issueRequestId": "123e4567-e89b-42d3-a456-426614174005",
    "joinUrl": "https://machi26.gdgoc-osaka.jp/join?code=3q2-7wAAAAAAAAAAAAAAAAAA",
    "expiresAt": "2026-10-05T10:25:00.000Z"
  }
}
```

`joinUrl` の origin は、本番は `https://machi26.gdgoc-osaka.jp`、ローカル開発は `http://localhost:3000`（Serverの `DEV_ALLOWED_ORIGINS` があればその先頭）です。

### 7.3 PARTICIPANT_JOINED

join codeを引き換えて新しく発行されたParticipant Accessが、初めてゲーム接続（`STATE_SYNC` 送信まで）したときに、Serverからそのteamの接続中のARへ一度送ります。join codeは1回しか使えないため、表示中のQRはもう使えません。ARは表示中の参加用QRを消します。QRの表示失敗として `FAILED` は報告しません。

同じAccessの再接続や、それより前に発行されたAccess（端末交代前のスマホなど）の接続では送りません。ARが受け取り損ねても、再接続時の `STATE_SYNC` にはQRが含まれないため、QRが再び表示されることはありません。Staffの端末切替進捗では、そのteamの端末を「参加済み」（`JOINED`）として表示します。

```json
{
  "type": "PARTICIPANT_JOINED",
  "payload": {}
}
```

## 8. 進行の復旧

### 8.1 TEAM_RESET_REQUESTED / RESULT / TEAM_RESET

1teamの現在の進捗（TeamStateのフラグと、最後に送ったObservation・座標）を消します。D1の観測履歴は残します。**sessionの `phase` は変えません。** そのteamは現在のphaseから再開します。

公演中に1teamだけ時間を巻き戻すことはできないため、「参加前へ戻す」ではなく「進捗を消す」操作として定義します。回ごとのやり直しはsession全体の切り替えで扱います（[open-decisions 2.4](./open-decisions.md)）。

参加者セッション（Cookie）は失効させません。端末ごと配り直す場合は、QRの再発行で別途行います。

ServerはそのteamのTeamStateと現在の回答を初期化し、保存後に対象teamのParticipant Web・割り当て済みAR・Staff Webへ `TEAM_RESET` を送ります。

`TEAM_RESET` はそれ自体がローカル状態の破棄の指示です。`STATE_SYNC` にObservationは含まれないため、取り直すだけでは各clientが持つ古い観測が消えません。受け取ったclientは次を行います。

- Envelopeの `teamId` の観測を、自分が保持している一覧から破棄する。ほかのteamの共有済み観測は無効になりません。
- 続いて `STATE_SYNC_REQUESTED` を送り、フラグを取り直す。

対象teamはEnvelopeの `teamId` で示します。宛先はいずれもそのteamに関係する接続（そのteamのParticipant Web、割り当て済みAR、Staff Web）なので、受け取る側はこれで判別できます。Staff Webが送る側のとき（`TEAM_RESET_REQUESTED`）だけEnvelopeの `teamId` を `null` にし、対象をpayloadで指定します。この制約はclientからの送信にかかるもので、Serverからのeventには当てはまりません。

新しく接続したclientが過去の観測を復元する方法は、このmessageとは別の未決事項です（[open-decisions 2.1](./open-decisions.md) の「Observation履歴をHTTPとWebSocketのどちらで再取得するか」）。

Staff Web → Server:

```json
{
  "type": "TEAM_RESET_REQUESTED",
  "payload": {
    "teamId": "A"
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "TEAM_RESET_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "teamId": "A"
  }
}
```

Server → 対象teamのParticipant Web / 割り当て済みAR / Staff Web:

```json
{
  "type": "TEAM_RESET",
  "teamId": "A",
  "payload": {
    "reset": true
  }
}
```

### 8.2 PHASE_REWIND_REQUESTED / PHASE_REWIND_REQUESTED_RESULT

Staffの押し間違いを、session全体で1段階だけ戻します。戻せるのは次の2つだけです。

| `fromPhase` | 戻した先 | 受け付ける条件 |
|---|---|---|
| `ANALYSIS` | `OBSERVATION` | `ACTIVE / ANALYSIS` |
| `FINAL_TRANSMISSION` | `INTERFERENCE` | `ACTIVE / FINAL_TRANSMISSION` で、停止波をまだ予約していない（`stopWaveEffectStartedAt` が無い） |

未知信号（`INTERFERENCE`）と停止波の予約は戻せません。警告音・LED・ARの演出がもう動いているためです。その場合はsessionのやり直しで対応します。

`fromPhase` はStaffが画面で見ていた段階です。Serverの段階がこれと一致するときだけ戻すので、古い画面から送ったり二重に押したりしても2段階戻ることはありません。一致しなければ `INVALID_STATE` を返します。同じrequestIdの再送には保存済みRESULTを返します。

teamの進捗（フラグ・回答・READY）は変えません。

`FINAL_TRANSMISSION` から戻すときは、次の3つも同じ更新で行います。

- 制限時間（`interferenceEndsAt`）の残りが1分を切っていれば、戻した時刻の1分後まで延ばします。時間切れで最終送信へ移ったあとに戻しても、すぐまた時間切れにならないようにするためです。さらに延ばすときは `INTERFERENCE_DEADLINE_ADJUST_REQUESTED`（4.7）を使います。
- `finalTransmissionReason` を消します（`STATE_SYNC` では `null`）。
- 戻したあとは、参加チームが全てREADYでも自動では最終送信へ進みません。READYだったチームはREADYのままなので、自動のままだとすぐに進み直してしまうためです。最終送信へはStaffの `FINAL_TRANSMISSION_REQUESTED` か制限時間切れで進みます。

Staff Web → Server:

```json
{
  "type": "PHASE_REWIND_REQUESTED",
  "payload": {
    "fromPhase": "FINAL_TRANSMISSION"
  }
}
```

Server → 送信元Staff Web:

```json
{
  "type": "PHASE_REWIND_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "phase": "INTERFERENCE"
  }
}
```

巻き戻し専用のeventはありません。保存後、Serverは対象sessionのParticipant Web・Staff Web・ARへ完全な `STATE_SYNC` を送り、各clientはその段階の画面へ戻ります。Hardwareには何も送りません。NOVAはStaffの `STATE_SYNC` で段階が戻ったことを知り、戻した段階より先の台詞（解析・送信案内）を未再生に戻します。

## 9. 未確定のため本カタログへ未収録の信号

未収録の信号は [open-decisions.md](./open-decisions.md) で管理します。名前・payload・配信先を確定してから、本カタログとJSON Schemaへ同時に追加します。

## 10. ゲーム開始

### 10.1 GAME_START_REQUESTED / GAME_START_REQUESTED_RESULT

Staff Webが準備中のsessionを開始するときに送ります。sessionは`WAITING / OBSERVATION`である必要があります。開始を受け付ける前にServerが共有HardwareHubの配信元sessionを切り替えます。Hubへの更新に失敗した場合はゲーム状態を開始済みにせず、再試行可能なERRORを返します。

開始には、現在の切替先が対象sessionであること、切替対象の端末の割当が済んでいることに加え、同じteamのParticipant WebとARのゲーム接続が少なくとも1組、現在有効であることが必要です。QRの発行や過去の接続履歴だけでは参加中と扱いません。全teamの参加、全ARのQR表示やREADY数は開始条件にしません。条件を満たさなければ `INVALID_STATE` を返し、接続などを整えて新しいrequestIdで再試行します。同じrequestIdの成功済み再送には保存済みRESULTを返し、Hub切替やstateVersion更新を繰り返しません。

Staff Web → Server:

```json
{
  "type": "GAME_START_REQUESTED",
  "payload": {}
}
```

Server → 送信元Staff Web:

```json
{
  "type": "GAME_START_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "sessionStatus": "ACTIVE",
    "phase": "OBSERVATION"
  }
}
```

保存後、Serverは対象sessionのParticipant Web・Staff Web・ARへ完全な`STATE_SYNC`を送ります。Participant Webは`sessionStatus=ACTIVE`と`phase=OBSERVATION`を受け、待機画面から観測画面へ進みます。Hardwareにはsession用の開始eventを送らず、共有Hub内部の配信元選択と現在出力のsnapshot更新を行います。

### 10.2 ANALYSIS_START_REQUESTED / ANALYSIS_START_REQUESTED_RESULT

Staff Webが観測フェーズから解析フェーズへ進めると判断したときに送ります。Serverが自分で解析へ進めることはありません。送るのはStaff Webで、NOVA操作画面がQ02の再生に合わせて自動で送る場合も含みます。押し間違えたときは `PHASE_REWIND_REQUESTED`（8.2）で観測へ戻せます。Serverは回答値を書き換えず、`ACTIVE / OBSERVATION`から`ACTIVE / ANALYSIS`へphaseを進めます。4チームすべての正解は必須条件にしません。

同じrequestIdの再送には保存済みRESULTを返します。すでに`ANALYSIS`の場合は状態を再更新せず成功扱いにします。それ以外のphaseや`WAITING`では`INVALID_STATE`を返します。

Staff Web → Server:

```json
{
  "type": "ANALYSIS_START_REQUESTED",
  "payload": {}
}
```

Server → 送信元Staff Web:

```json
{
  "type": "ANALYSIS_START_REQUESTED_RESULT",
  "payload": {
    "ok": true,
    "phase": "ANALYSIS"
  }
}
```

phase保存後、Serverは対象sessionのParticipant WebとStaff Webへ`STATE_SYNC`を送ります。解析開始専用のHardware演出やAR操作eventは送らず、次にHardware・ARが動くのは既存の干渉開始signalです。
