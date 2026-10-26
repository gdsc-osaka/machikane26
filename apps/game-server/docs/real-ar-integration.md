# AR担当向け: 最小WebSocket接続ガイド

更新日: 2026-10-24

この文書をAR実装の入口とする。Game ServerにはHELLO・状態同期に加え、干渉開始から大謎完了までのゲーム要求処理が実装済み。**統合Workerの公開更新と、実ARでの一連の結合確認は未実施**。接続前にServer担当へ公開版の対応状況を確認する。

## 1. 今回実装する範囲

- 送信: `CLIENT_HELLO`、`STATE_SYNC_REQUESTED`、`INTERFERENCE_REMOVAL_PRESENTED`、`FINAL_PUZZLE_COMPLETED`
- 受信: `CLIENT_HELLO_RESULT`、`STATE_SYNC`、`INTERFERENCE_STARTED`、`INTERFERENCE_CLEARED`、`FINAL_PUZZLE_UNLOCKED`、`INTERFERENCE_REMOVAL_PRESENTED_RESULT`、`FINAL_PUZZLE_COMPLETED_RESULT`、`ERROR`
- 受信内容・切断・接続失敗を安全なログで確認できること

イベントをAR画面の演出や状態へ適用する処理、完全なsnapshot適用、自動再接続はARアプリ側の実装が必要。Schemaに存在する信号が、すべてServer実装済みという意味ではない。

AR内のMockやDebug Menuではなく、実WebSocketを使う。AR端末から公開先へ直接接続するため、PC上でServerや `test-*.mjs` を起動する必要はない。D1・DO・Wranglerの設定もAR担当には不要。

## 2. 接続設定と仕様の版

以下は旧Server単独Workerの接続先です。Webとの統合先は `wss://machi26.gdgoc-osaka.jp/ws?sessionId=ar-integration-001&teamId=A` ですが、まだ公開確認前です。URLを直書きせず設定で切り替えられるようにし、実機試験時にServer担当から使用先を確認してください。通信JSONと認証手順は統合でも変更しません。

```text
wss://machikane26-game-server.gdsc-osaka.workers.dev/ws?sessionId=ar-integration-001&teamId=A
```

| 設定 | 値・扱い |
|---|---|
| transport | 生WebSocket、UTF-8 JSON。Socket.IOではない |
| sessionId / teamId | 今回は `ar-integration-001` / `A`。URL指定は結合用の暫定方式 |
| clientId | 例: `ar-ios-001`。端末ごとに識別できるIDにする |
| clientVersion | 例: `0.1.0`。空でない32文字以内の文字列 |
| deviceToken | Server担当から個別共有。HELLOのpayloadに入れる。URL・Git・PR・ログには入れない |
| protocolVersion | 文字列 `"0.1"` |
| 接続header | `Origin`・`Cookie`は付けない。URLに `role=AR` も付けない。roleはHELLOで送る |

端末からインターネットへ到達できればよく、Server担当との同一Wi-Fi接続は不要。ブラウザの開発者コンソールはOriginが付くため、このAR用入口の確認には使わない。ライブラリがOriginやCookieを自動付与する場合はServer担当へ相談する。

通信形式の正本:

- [connection.schema.json](../../../packages/protocol/schemas/connection.schema.json): 今回の5種類のmessageとAR用payload
- [common.schema.json](../../../packages/protocol/schemas/common.schema.json): ID・日時・phaseなどの共通定義
- [Schema入口](../../../packages/protocol/schemas/websocket-message.schema.json): message全体の検証
- [メッセージカタログ](../../../packages/protocol/docs/message-catalog.md): 全信号の意味・将来の演出連携

**座標契約:** 固定RA・DECはARに事前保持する。Serverから座標値は送らず、通常完了は `accepted: true`、Staff救済は `step: 3`、再同期は `coordinatesRevealed: true` で表示を解禁する。falseまたは未割り当てのnullでは表示しない。完了・Staff救済の実処理は後続実装であり、今回はHELLO・再同期だけを確認する。

このガイドのJSON例は#19対応後のSchemaに合わせている。最後に確認した公開版は旧Schemaのため、Server担当が再デプロイし、同じSchemaでの疎通を確認してから接続する。`protocolVersion: "0.1"` が同じでも作業中のSchema差分が一致する保証にはならない。

Server担当とAR担当で、実装開始前に使用するSchemaのcommitを記録する。現在の公開版情報は [Server運用手順](./cloud-deployment.md#公開状況) を参照。

## 3. 接続から状態同期まで

```text
AR                              Server
 |--- WSS接続 -------------------->|
 |--- CLIENT_HELLO --------------->|  接続後10秒以内
 |<-- CLIENT_HELLO_RESULT ---------|  HELLOと同じrequestId
 |<-- STATE_SYNC ------------------|  初回、requestIdなし
 |--- STATE_SYNC_REQUESTED ------->|  新しいrequestId
 |<-- STATE_SYNC ------------------|  追加、requestIdなし
```

受信処理を開始してからHELLOを送り、1件の受信で終了せず同じ接続で受信を続ける。受信JSONの `type` で処理を分ける。未対応の通知が届いても、受信ループ全体を止めない。

以下は形式確認用の例。送信時はtimestampを現在日時、requestIdを新しいUUIDにし、deviceTokenは個別共有の値に置き換える。1messageを1つのJSONオブジェクトとして送る。未知fieldや独自のラッパーは追加しない。

### 3.1 AR → Server: CLIENT_HELLO

```json
{
  "protocolVersion": "0.1",
  "type": "CLIENT_HELLO",
  "requestId": "b9bfc855-1c2f-4abe-a736-bb5b7d086062",
  "sessionId": null,
  "teamId": null,
  "timestamp": "2026-10-17T03:00:00.000Z",
  "payload": {
    "role": "AR",
    "clientId": "ar-ios-001",
    "clientVersion": "0.1.0",
    "deviceToken": "REPLACE_WITH_PRIVATELY_SHARED_TOKEN"
  }
}
```

URLにはsession・teamを指定するが、**HELLO本体のsessionId・teamIdは両方null**。HELLOを送る前に他の信号は送らない。

### 3.2 Server → AR: CLIENT_HELLO_RESULT

```json
{
  "protocolVersion": "0.1",
  "type": "CLIENT_HELLO_RESULT",
  "requestId": "b9bfc855-1c2f-4abe-a736-bb5b7d086062",
  "sessionId": "ar-integration-001",
  "teamId": "A",
  "timestamp": "2026-10-17T03:00:00.100Z",
  "payload": {
    "accepted": true,
    "role": "AR",
    "clientId": "ar-ios-001",
    "assignedSessionId": "ar-integration-001",
    "assignedTeamId": "A"
  }
}
```

HELLOとrequestIdが一致し、acceptedがtrue、role・clientIdが送信値と一致することを確認する。以後の送信先には `assignedSessionId`・`assignedTeamId` を使用する。今回のURLならそれぞれ `ar-integration-001`・`A` になる。

認証失敗時は `accepted: false` のRESULTではなく、`ERROR` と切断になる。

### 3.3 Server → AR: STATE_SYNC（初回・再同期共通）

```json
{
  "protocolVersion": "0.1",
  "type": "STATE_SYNC",
  "sessionId": "ar-integration-001",
  "teamId": "A",
  "timestamp": "2026-10-17T03:00:00.200Z",
  "stateVersion": 0,
  "payload": {
    "role": "AR",
    "assigned": true,
    "phase": "OBSERVATION",
    "interferenceCleared": false,
    "finalPuzzleUnlocked": false,
    "coordinatesRevealed": false,
    "stopWaveEffectStarted": false,
    "stopWaveEffectStartedAt": null,
    "stopWaveEffectEndsAt": null,
    "gameClearedAt": null
  }
}
```

初期状態の例であり、値を固定して判定しない。`requestId` はなく、`stateVersion` がある。再同期だけでは状態を変更しないため、同じstateVersionでも正常。今回は受信ログで確認できればよく、ゲーム状態・座標・演出の本番実装が完成したことを意味しない。

### 3.4 AR → Server: STATE_SYNC_REQUESTED

初回STATE_SYNCの受信後、AR側のボタン操作などで1回送る。

```json
{
  "protocolVersion": "0.1",
  "type": "STATE_SYNC_REQUESTED",
  "requestId": "cc5f0c30-8427-43da-b458-ddb376129fe2",
  "sessionId": "ar-integration-001",
  "teamId": "A",
  "timestamp": "2026-10-17T03:00:01.000Z",
  "payload": {}
}
```

新しいrequestIdを付け、stateVersionは送らない。追加のSTATE_SYNCが届くことを確認する。STATE_SYNCにはrequestIdがないため、今回は同時に複数の同期要求を送らず、初回と追加の受信を区別する。

### 3.5 Server → AR: ERROR

```json
{
  "protocolVersion": "0.1",
  "type": "ERROR",
  "requestId": "cc5f0c30-8427-43da-b458-ddb376129fe2",
  "sessionId": "ar-integration-001",
  "teamId": "A",
  "timestamp": "2026-10-17T03:00:01.100Z",
  "payload": {
    "code": "INVALID_MESSAGE",
    "message": "The message does not match the protocol schema.",
    "retryable": false
  }
}
```

message文言は固定しない。requestIdは省略される場合もあるためoptionalとして受け取る。ERRORはSTATE_SYNCと別のmessageとして処理し、code・retryableと切断を確認する。

## 4. 実装・実機確認チェックリスト

### R-0: 実装開始前に担当間で合わせる

- [ ] ARのOS・端末・対象ブランチ／commit・アプリの起動方法
- [ ] 使用するSchemaのcommitと、公開ServerのVersion ID
- [ ] URL・clientId・AR tokenの個別共有（token値自体は文書に記録しない）

### R-1: Server側

- [x] 通常entryでWSS・HELLO認証・Schema／role／対象検証を実装
- [x] HELLO_RESULT・初回STATE_SYNC・再同期のSTATE_SYNCを実装
- [ ] このブランチをCloudflareへ再公開し、新Schemaで上記往復を予備確認する（旧公開版の成功記録で代用しない）
- [ ] 実機で問題が出た場合、ARログとServerログを突き合わせて切り分ける

### R-2: AR側

- [ ] Mockと切り替えて実WebSocket transportを使用する
- [ ] 設定からURL・clientId・clientVersion・tokenを渡す（リポジトリに秘密値を直書きしない）
- [ ] 接続後10秒以内にHELLOを送り、RESULT・初回STATE_SYNCを継続受信する
- [ ] ARの操作でSTATE_SYNC_REQUESTEDを送り、追加STATE_SYNCを受け取る
- [ ] ERROR・接続失敗・切断を確認できるようにする

iOSの既存構成なら `GameServerClient` を実装する実通信クライアントを用意し、`MockGameServerClient` と差し替える。実装対象ブランチで既に実通信があれば、その構成を優先する。

### R-3: 両担当で実機確認

- [ ] 実ARから送ったHELLOのrequestIdと、受信したRESULTのrequestIdが一致する
- [ ] RESULT後に、割り当てが一致する初回STATE_SYNCを受け取る
- [ ] 同じ接続で再同期要求を送り、追加STATE_SYNCを受け取る
- [ ] 下記の結果を記録し、両担当で合格を確認する

HTTP Upgradeの101だけ、アプリ内Mock、擬似イベント、NodeのPASSでは実機結合の合格にしない。Server側の `INTERFERENCE_STARTED` を含むイベント処理と運営CLIは実装済みだが、公開Workerへはまだ反映していない。公開後の操作は [統合Worker手順](../../../cloudflare/README.md) を使う。

```text
確認日時（タイムゾーン付き）:
端末 / OS:
AR commit:
Schema commit:
Server commit / Cloudflare Version ID:
接続URL / clientId（tokenは書かない）:
HELLO送信requestId / RESULT受信requestId:
初回STATE_SYNC: sessionId / teamId / stateVersion
再同期送信requestId / 追加STATE_SYNCのstateVersion:
結果: 未実施 / 失敗 / 合格
エラー・切断時: code / retryable / close code（分かる範囲）
```

ログにはtype・requestId・sessionId・teamId・stateVersionを残す。deviceTokenやHELLOのJSON全体は残さない。

## 5. 接続できない場合

| 症状 | 確認箇所 |
|---|---|
| Upgrade前に400 | 不要なOrigin・Cookie・role query、sessionId・teamIdの指定 |
| `/ws` をブラウザで開くと426 | 通常HTTPではなくWebSocketクライアントから接続する |
| 接続後にUNAUTHENTICATED・1008切断 | tokenの一致、HELLOを10秒以内に送ったか、HELLO前に別信号を送っていないか |
| INVALID_JSON / INVALID_MESSAGE | JSON形式、必須field、UUID、日時、nullと省略の違い、未知field |
| UNSUPPORTED_VERSION | protocolVersionが文字列 `"0.1"` か |
| FORBIDDEN | RESULTの割り当てと再同期要求のsessionId・teamIdが一致するか |
| INVALID_STATE | 今回の範囲外のゲーム信号を送っていないか |
| 1009切断 | 1messageのUTF-8サイズが64 KiBを超えていないか（プロジェクトの暫定上限） |
| RESULTだけで同期が見えない | 受信処理が1回で終了していないか、requestIdなしのSTATE_SYNCを捨てていないか |

Server担当は [運用手順](./cloud-deployment.md) で公開状況・ログを確認する。AR担当にデプロイやtokenの再生成を依頼しない。
