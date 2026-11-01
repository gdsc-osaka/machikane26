# サーバー通信とフェーズの対応

Status: Review (2026-10-27 更新)

正本は `packages/protocol/` です。ここには **AR（Unity）側でどう扱うか** だけを書きます。メッセージの JSON 形式は正本を見てください。

- [メッセージカタログ](../../../../packages/protocol/docs/message-catalog.md)
- [通信の横断ルール](../../../../packages/protocol/docs/protocol-design.md)
- [ゲーム進行](../../../../packages/protocol/docs/game-flow.md)
- [JSON Schema](../../../../packages/protocol/schemas/websocket-message.schema.json)
- [セッション切替・参加QR共通仕様（PR #36）](../../../../docs/qr-session-ar-spec.md)

## 1. AR が受け取るメッセージ

### 1.1 ゲーム接続（GameState DO 向け WebSocket）

| type | いつ | GamePhaseManager → GameManagerScript で行うこと |
|---|---|---|
| `CLIENT_HELLO_RESULT` | `CLIENT_HELLO` の応答 | 失敗なら UI にエラー表示。成功なら `STATE_SYNC_REQUESTED` を送る |
| `STATE_SYNC` | 接続直後・再接続後・要求時 | 状態を丸ごと反映（§3） |
| `PARTICIPANT_JOIN_QR_SET` | Staff が参加QRを発行（PR #34） | 受信した `joinUrl` をもとに待機画面上に QR コードを描画。完了後、管理接続経由で `READY` を報告（§6） |
| `INTERFERENCE_STARTED` | Staff が未知信号を開始 | ノイズ表示を開始 |
| `INTERFERENCE_CLEARED` | 中謎が正解（波長: 590nm, 感度: High） | ノイズ除去演出を開始。完了したら `INTERFERENCE_REMOVAL_PRESENTED` を送る |
| `INTERFERENCE_REMOVAL_PRESENTED_RESULT` | 上の応答 | `finalPuzzleUnlocked` を反映し、大謎を開始できる状態にする |
| `FINAL_PUZZLE_COMPLETED_RESULT` | 大謎完了の応答（`accepted: true`） | 初めから保持している固定座標（RA/DEC）と星座演出を表示（Server から座標値は受信しない） |
| `FINAL_PUZZLE_STEP_SET` | Staff が進捗を強制変更（`step: 1|2|3`） | `overrideRequestId` が未適用なら Step を設定。Step 3 の場合は保持している固定座標を表示（§4） |
| `FINAL_TRANSMISSION_STARTED` | Staff が最終送信画面へ遷移 | phase を `FINAL_TRANSMISSION` に更新し、停止波演出の待機・準備状態へ移る（この時点では演出を開始しない） |
| `STOP_WAVE_EFFECT_STARTED` | Staff が全体演出を開始 | Server 指定の共通絶対開始時刻 `startedAt` / `endsAt` に従って演出を同期（§5） |
| `GAME_CLEARED` | 停止波演出の `endsAt` 到達・ゲームクリア確定時 | phase を `FINISHED` に更新し、`clearedAt` を反映してクリア演出・リザルトを表示 |
| `TEAM_RESET` | Staff が自チームを初期化・リセット | `payload.teamId` が自チームと一致する場合、ローカルの進行状態・QR・保留通知・`lastStateVersion` をリセットして `STATE_SYNC_REQUESTED` を送信（§3） |
| `ERROR` | 処理失敗 | `retryable` に応じて再送 or UI 表示 |

### 1.2 管理接続（DeviceManager DO 向け WebSocket: `/ws/device-control`）

| type | いつ | 処理内容 |
|---|---|---|
| `AR_SESSION_ASSIGNMENT_SET` | Staff がセッション切替を実行 | 旧セッションのゲーム接続・旧QRを解除し、指定された `sessionId` / `teamId` で新ゲーム接続を開始（§6） |
| `AR_SESSION_SWITCH_STATUS_RESULT` | `AR_SESSION_SWITCH_STATUS` の応答 | 送信成功の確認。失敗時は再送制御 |

## 2. AR が送るメッセージ

### 2.1 ゲーム接続

| type | いつ | 送信のきっかけ（GameManagerScript のイベント） |
|---|---|---|
| `CLIENT_HELLO` | 接続・再接続の直後に最初に送る | （GamePhaseManager 内部。10秒以内に送信。sessionId・teamId は割当値） |
| `STATE_SYNC_REQUESTED` | 認証成功後・状態の欠落を疑ったとき | （GamePhaseManager 内部） |
| `INTERFERENCE_REMOVAL_PRESENTED` | ノイズ除去の表示が終わったとき | `InterferenceRemovalPresented` |
| `FINAL_PUZZLE_COMPLETED` | 3 Step すべて成功したとき（1 回だけ） | `FinalPuzzleCompleted` |

途中の Step 1・2 はサーバーに送りません（ARアプリ内で完結）。
- **通知の保留と再接続時リコンサイル**:
  - `INTERFERENCE_REMOVAL_PRESENTED` および `FINAL_PUZZLE_COMPLETED` は、通信瞬断等で切断中に呼ばれた場合でも保留フラグ／保留リクエスト（`pendingInterferenceRemovalNotice`, `pendingFinalPuzzleNotice`）に記録される。
  - HELLOだけでは再送せず、再接続後の初回 `STATE_SYNC` でサーバー側の解禁状態（`interferenceCleared`, `finalPuzzleUnlocked`, `coordinatesRevealed`）と照合し、未受理であれば同じ `requestId` で再送する。`TEAM_RESET` やセッション切替時にはこれら保留フラグも確実にリセットされる。

### 2.2 管理接続

| type | いつ | 送信内容（Envelope: `sessionId: null, teamId: null` 必須） |
|---|---|---|
| `CLIENT_HELLO` | 管理接続確立直後 | payload: `role: "AR", clientId, clientVersion, deviceToken` |
| `AR_SESSION_SWITCH_STATUS` (CONNECTED) | 新セッションのゲーム接続が HELLO・初回 `STATE_SYNC` を完了したとき | payload: `switchId, assignmentVersion, status: "CONNECTED", issueRequestId: null` |
| `AR_SESSION_SWITCH_STATUS` (READY) | `PARTICIPANT_JOIN_QR_SET` を受け取り QR を画面に描画したとき | payload: `switchId, assignmentVersion, status: "READY", issueRequestId: "<issueId>"` |
| `AR_SESSION_SWITCH_STATUS` (FAILED) | 切替処理・接続・QR描画にエラーが発生したとき | payload: `switchId, assignmentVersion, status: "FAILED", issueRequestId, errorCode, retryable` |

## 3. STATE_SYNC の反映

AR 向け `STATE_SYNC` の項目と、ローカル状態への反映方法です。

| 項目 | 反映 |
|---|---|
| `assigned: false` | 未割り当て画面。ローカル状態を初期化 |
| `phase` | 現在フェーズ（`OBSERVATION` / `ANALYSIS` / `INTERFERENCE` / `FINAL_TRANSMISSION` / `FINISHED`） |
| `interferenceCleared` | `true` ならノイズ除去済みの表示 |
| `finalPuzzleUnlocked` | `true` なら大謎を開始できる |
| `coordinatesRevealed` | `true` なら大謎完了・保持済みの固定座標を表示（Server から座標値は送られない） |
| `stopWaveEffectStarted` / `stopWaveEffectStartedAt` / `stopWaveEffectEndsAt` | 開始前なら待機、演出中ならシーク途中合流、終了済みなら演出完了状態を表示（§5） |
| `gameClearedAt` | クリア済みの表示 |

ルール:
- `STATE_SYNC` を受け取るまでは、表示上の進行を確定しない。
- 大謎が未完了なら、**メモリ内の途中 Step を維持** する（通信の再接続では Step を戻さない）。
- アプリ終了・再起動時は、未完了の大謎を Step 0 からやり直す。
- 過去の一度きりの演出（警告など）は、再接続だけを理由に再生しない。
- 古い通知で表示を巻き戻さない。サーバーの `stateVersion` が手元より古いメッセージは無視する。
- session・team が変わったら、ローカル状態（途中 Step、適用済み `overrideRequestId` など）を破棄する。
- `TEAM_RESET` を受信した際は、自チーム宛であれば `lastStateVersion = -1`、保留通知、オーバーライドIDを初期化し、初期セッション状態へリセットした上で `STATE_SYNC_REQUESTED` を送信してサーバーと再同期する。

## 4. 大謎の Step の強制変更と座標契約

- **固定RA・DECはARが初めから保持する**:
  - チームやアプリ設定として固定の座標値（RA / DEC）をあらかじめ保持し、Server からは座標値を受信しない（通常完了、Staff の Step 3 指定、`STATE_SYNC` のいずれでも座標値は送られない）。
  - Server が受理済みの完了・表示解禁状態は `coordinatesRevealed: true` から復元し、保持済みの座標を表示する。`coordinatesRevealed` が false または null では表示しない。
  - **度数への統一契約（PR #37）**: 提示する天体座標は度数（RA: 整数 0〜359°、DEC: 符号付き整数 -90〜+90°）に統一される。
- **大謎の 3 Step 進行と正解仕様**:
  - **フィルター操作**: 物理フィルターカードのスキャンは廃止。**画面下部4ノードレール（RED / BLUE / YELLOW / GREEN）の長押し（1.35秒）** でフィルター膜を形成し、赤＋青の2ノード同時長押しで紫（PURPLE）を形成する（詳細は [`adopted-presentation-design.md`](../design/adopted-presentation-design.md)）。
  - **正解順と目標角度**:
    - Step 1: 青 (BLUE) / `Yaw 90° / Elevation 45°`
    - Step 2: 赤 (RED) / `Yaw 135° / Elevation 45°`
    - Step 3: 紫 (PURPLE, 赤＋青同時長押し) / `Yaw 210° / Elevation 45°`
    - 許容範囲: 全Step共通で `Yaw ±15° / Elevation ±12°`（境界値含む）
  - **描画と判定のローカル完結**:
    - アナモルフォーシス投影（`BlackBismuth.shader`）は、アプリ内部で特定角度（Yaw 90°/135°/210°, Elev 45°）からリアルタイム投影されており、サーバーから動的に角度情報を受信して書き換える構成ではない。
    - カメラ姿勢と正解角度の判定（SCANボタン押下時）および途中Stepの管理、剥離演出（Peel）はすべて AR アプリ内でローカルに完結・判定する。
    - 通常は 3 Step すべてが完了した瞬間だけ、Server へ `FINAL_PUZZLE_COMPLETED` を1回のみ通知する。
    - 途中 Step はメモリ内で管理し、通信再接続では維持するが、アプリ終了・再起動時は Step 0 からやり直す。
- **Staff Override (`FINAL_PUZZLE_STEP_SET`)**:
  - `step` は完了済み Step 数（1 = 35%、2 = 65%、3 = 100%・保持座標の表示解禁）。
  - `overrideRequestId` を session・team ごとにメモリ内の集合で保持し、**適用済みなら無視** する。
  - 過去の指示を再接続時に自動適用しない。
  - `step: 3` のときは保持している固定座標を表示する（`FINAL_PUZZLE_COMPLETED` は送らない）。

## 5. 停止波演出の同期仕様（Server 指定絶対時刻方式）

`FINAL_TRANSMISSION_STARTED` を受信した AR は、フェーズを `FINAL_TRANSMISSION` に進め、停止波演出の待機・リソース準備（プリロード）を行います。この時点では演出を開始しません。

`STOP_WAVE_EFFECT_STARTED` は即時再生指示ではなく、少し未来の共通開始時刻 `startedAt` を予約・確定して一斉開始するためのイベントです。AR は各自の端末時計と Server 指定の `startedAt` / `endsAt`（ISO 8601 文字列）を比較して共通タイムラインを扱います。
| `GAME_CLEARED` | 停止波演出の `endsAt` 到達・ゲームクリア確定時 | phase を `FINISHED` に更新し、`clearedAt` を反映してクリア演出・リザルトを表示 |

通常接続時および再接続時（`STATE_SYNC` による復元時）の動作ルール:

- **開始前（端末現在時刻 < startedAt）**:
  - `started: true` だけを見て即時開始しない。
  - `startedAt` が訪れるまで待機し、到達した瞬間に一斉開始する。
- **開始後かつ終了前（startedAt <= 端末現在時刻 < endsAt）**:
  - 遅延受信や再接続復元時は、`startedAt` からの経過時間（`now - startedAt`）に応じたタイムライン再生位置へシーク・復元して途中合流する。最初から再生し直さない。
- **終了後（端末現在時刻 >= endsAt）**:
  - 演出完了状態へ直接復元し、演出を再生しない。

各端末では OS 等の自動時刻同期が有効であり、Server との時計差が十分に小さいことを前提とします（現行プロトコルでは clock offset 推定等は行いません）。

## 6. セッション切替と参加者向けQRコード表示フロー（PR #34, #36）

スタッフ操作による新セッション準備・端末一括切替から、参加者代表スマホによるQR読み取りまでのフローです。

1. **管理接続の維持**:
   - AR 端末は起動時、常時 `/ws/device-control` に接続し、固定端末トークン（`deviceToken`）で認証。
2. **切替指示の受信**:
   - Staff が新セッションを作成し一括切替を実行すると、管理接続に `AR_SESSION_ASSIGNMENT_SET`（`switchId`, `sessionId`, `teamId`, `generation`）が届く。
3. **ゲーム接続の再確立**:
   - AR 端末は旧セッションのゲーム接続・表示・途中状態を破棄し、表示中の参加QRモーダルも即座に閉じて（`qrModal.HideQR()`）、指定された新セッションへゲーム接続を開始。
   - `DeviceControlClient` は `ReceiveLoopAsync` がバックグラウンドスレッドで動作するため、`ConcurrentQueue<Action>` を用いて Unity メインスレッド（`Update`）経由でメッセージ受信・セッション切替処理を安全にディスパッチする。
   - `CLIENT_HELLO`（`sessionId`, `teamId` を含める）および初回の `STATE_SYNC` を完了。
4. **CONNECTED 報告**:
   - ゲーム接続が正常に確立したら、管理接続へ `AR_SESSION_SWITCH_STATUS`（`status: "CONNECTED"`）を報告。
   - ゲームソケットが途中で切断された場合は、サーバー側がセッション状態を失う可能性があるため `reportedConnected = false` にリセットし、QRを閉じる。再接続後の初回 `STATE_SYNC` 受信時に再度 `CONNECTED` を報告する（ar-ios `DeviceControlService.swift` 整合仕様）。
5. **参加QR発行と描画**:
   - Staff 側から QR 発行要求が行われると、ゲーム接続へ `PARTICIPANT_JOIN_QR_SET`（`joinUrl`, `expiresAt`, `issueRequestId`）が届く。
   - `GameServerClient` は `PARTICIPANT_JOIN_QR_SET` の受信時（および `STATE_SYNC` の `participantJoinQR` 存在時）に `ParticipantJoinQrReceived` イベントを発火する。
   - `DeviceControlClient` はこの専用通知を常時購読し、重複描画を防止しつつ AR 画面（`DeviceJoinQRModal`）上に参加用QRコードを描画・表示する（PR #64 コメント[6]対応）。
   - QR コードの生成は、ISO/IEC 18004 完全規格準拠の純粋 C# エンコーダー（`QRCodeGenerator.PureQrEncoder`）により行われる。Reed-Solomon 誤り訂正コード語（ECC Level M）、バージョンごとのブロック分割・インターリーブ、全アライメントパターン、8パターンの最適マスクペナルティ評価、BCH(15,5)フォーマット情報を完全装備し、一般的なスマートフォンカメラや `jsQR` 等の標準デコーダーで 100% 確実に復元可能（PR #64 コメント[7]対応）。
6. **READY 報告**:
   - 画面上に QR が正常に表示されたら、`DeviceJoinQRModal` の描画完了通知を受けて管理接続へ `AR_SESSION_SWITCH_STATUS`（`status: "READY"`, `issueRequestId`）を報告。
   - Server が 4 台の READY を確認し、Staff 画面に「準備完了 4/4」が表示される。
7. **参加者による読み取りと待機**:
   - 参加チームの代表者がスマホで QR を読み取ると、Cookie 認証を経て参加者Webの待機画面へ入る。
   - Staff がゲーム開始操作を行うまで、AR 端末は QR 待機画面を維持する。

## 7. WebSocket 実通信の実装方針

| 項目 | 方針・仕様 |
|---|---|
| 接続先 URL | 管理接続: `wss://.../ws/device-control`<br>ゲーム接続: `wss://.../ws?sessionId={sessionId}&teamId={teamId}`<br>※セッション切替時は `BuildConnectionUrl` により既存URLのクエリ有無に関わらず新しい割当の `sessionId` / `teamId` で構造的に置換更新する |
| transport | 生 WebSocket、UTF-8 JSON。`System.Net.WebSockets.ClientWebSocket` を使用（Android / IL2CPP で動作可能） |
| 接続 header | `Origin`・`Cookie` は付けない。URL に `role=AR` も付けない |
| 認証・初期化 | 共通 `CLIENT_HELLO` / `CLIENT_HELLO_RESULT` 契約を使用。<br>・<b>管理接続</b>: `Start()` 時に自動起動。Envelope の `sessionId: null, teamId: null`、payload に `role: "AR", clientId, clientVersion, deviceToken` を送出し `CLIENT_HELLO_RESULT` (accepted: true) で認証。切断時は指数バックオフで自動再接続。<br>・<b>ゲーム接続</b>: 割当後に Envelope の `sessionId, teamId` を設定し `CLIENT_HELLO` を送出。初回 `STATE_SYNC` 受信で初期同期完了。 |
| スレッド安全 | 受信スレッドから `ConcurrentQueue` に積み、Unity のメインスレッド（`Update`）で安全に `GameManagerScript` へ反映 |
| セキュリティ・設定優先順位 | 端末ID・slot・URL・tokenは手動設定 / PlayerPrefs、`secrets.json`、Inspector既定値の順で利用する。端末IDを自動生成した場合もServerへの登録が必要。`SampleScene.unity`に固定の試験sessionやclient IDを入れない。QRは`expiresAt`を過ぎたら破棄する。 |

起動時は管理接続のみを開始し、ゲーム用の仮sessionを生成しない。保存済みや `secrets.json` 内の旧sessionは自動復元せず、管理接続の `AR_SESSION_ASSIGNMENT_SET` を待つ。初回割当でも管理接続と同じclient ID・device tokenを使ってゲーム接続を開始する。同一versionの矛盾した割当は無視し、固定slotと異なる割当はゲーム接続を破棄して `ASSIGNMENT_MISMATCH` を報告する。

設定画面のSession IDを空欄にすると管理接続の割当待ちへ戻る。独立した試験用に明示入力した場合だけ一時的に直接接続し、そのsessionを次回起動へ保存しない。既存設定の更新時、トークン変更も端末設定の変更として扱う。

## 8. 既存コードのイベント名との対応

既存の `GameManagerScript` / `GamePhaseManager` には、古い仕様のイベント名が残っています。実装時に置き換えてください。

| 既存の名前 | 現在の仕様 |
|---|---|
| `UNKNOWN_SIGNAL_RECEIVED` | `INTERFERENCE_STARTED` |
| `INTERFERENCE_CLEARED` | `INTERFERENCE_CLEARED`（同じ） |
| `FINAL_TRANSMISSION` | `FINAL_TRANSMISSION_STARTED`（phaseを更新し待機・準備へ移行） |
| - | `STOP_WAVE_EFFECT_STARTED`（startedAt に合わせて停止波演出を一斉開始） |
| `GAME_CLEARED` | 停止波演出の `endsAt` 到達・ゲームクリア確定時 | phase を `FINISHED` に更新し、`clearedAt` を反映してクリア演出・リザルトを表示 |
| `SESSION_RESET` | session 切り替え（未決: `SESSION_ASSIGNED` など） |
| `OnSectionCorrect` / `OnSectionIncorrect` | 大謎の Step 判定（AR 内で完結。通信なし） |
| `FILTER_CHANGED` / `STAR_PATTERN_OBSERVED` / `SECTION_OBSERVED` | 送信しない（AR 内で完結） |
| `FINAL_SIGNAL_DECODED` | `FINAL_PUZZLE_COMPLETED` |

## 7. 通信復旧の実装上の境界（2026-10-31）

- `GameServerClient` / `DeviceControlClient` はソケットごとの世代を保持する。切断・再設定で旧世代の処理を無効化し、受信メッセージはUnityのUpdate/Tickで処理する。
- 同じsession/teamへの再接続は進捗・適用フィルター・保留通知を保持する。別のsession/teamおよびTEAM_RESETは保留通知を破棄する。
- 2種類の完了通知は1論理操作につき1つのrequestIdを持つ。送信中の追加SCANや重複STATE_SYNCで同じ通知を多重送信しない。応答が10秒ない場合は同じIDで再試行し、該当する受理応答または同期済みフラグで終了する。
- ゲーム接続の通信断は2〜30秒の指数backoffで復旧する。ユーザー切断、HELLO拒否、認証を拒否するCloseでは自動再接続を抑止する。管理接続のCONNECTED報告はゲーム側STATE_SYNC後に行い、管理再認証時にも再照合する。
- この変更で停止波の端末間時刻同期方式（Issue #59）、Server、共通Protocol、CIは変更しない。

Windowsでのローカル回帰確認（Visual Studio Build Tools / Roslynと同梱Newtonsoft.Jsonを使用）:

```powershell
# リポジトリ直下から実行
& ./apps/ar-android/tests/network/run.ps1
```

コンパイルする対象は実際の通信クライアント・GamePhaseManager・wire DTO・ArGameState。Unity/UI境界だけをスタブ化し、送信先はfixtureで差し替えるため外部Serverへの通信は行わない。通常ビルドには `AR_NETWORK_FIXTURE` を定義しない。fixtureの成功はUnity全体のビルド、端末のpause/resume、実機描画、実Serverでの同期成功を意味しない。

## 8. ローカル演出確認と通常通信の分離（2026-10-31）

Staff Next / Resetはオフライン演出確認へ入り、ゲーム・管理接続を停止し、演出完了通知を送らない。強制進行だけがServerと不整合になる状態を防ぐ。Syncまたは明示接続でモードを解除し、ServerからSTATE_SYNCを取得する。共有sessionの状態は変更しない。停止波HUDには既存のstartedAt / endsAtからelapsedとdurationを渡し、通信仕様・時刻同期方針は変更しない。
