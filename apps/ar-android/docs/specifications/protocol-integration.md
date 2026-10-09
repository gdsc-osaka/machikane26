# サーバー通信とフェーズの対応

Status: Draft

正本は `packages/protocol/` です。ここには **AR（Unity）側でどう扱うか** だけを書きます。メッセージの JSON 形式は正本を見てください。

- [メッセージカタログ](../../../../packages/protocol/docs/message-catalog.md)
- [通信の横断ルール](../../../../packages/protocol/docs/protocol-design.md)
- [ゲーム進行](../../../../packages/protocol/docs/game-flow.md)
- [JSON Schema](../../../../packages/protocol/schemas/websocket-message.schema.json)

## 1. AR が受け取るメッセージ

| type | いつ | GamePhaseManager → GameManagerScript で行うこと |
|---|---|---|
| `CLIENT_HELLO_RESULT` | `CLIENT_HELLO` の応答 | 失敗なら UI にエラー表示。成功なら `STATE_SYNC_REQUESTED` を送る |
| `STATE_SYNC` | 接続直後・再接続後・要求時 | 状態を丸ごと反映（§3） |
| `INTERFERENCE_STARTED` | Staff が未知信号を開始 | ノイズ表示を開始 |
| `INTERFERENCE_CLEARED` | 中謎が正解 | ノイズ除去演出を開始。完了したら `INTERFERENCE_REMOVAL_PRESENTED` を送る |
| `INTERFERENCE_REMOVAL_PRESENTED_RESULT` | 上の応答 | `finalPuzzleUnlocked` を反映し、大謎を開始できる状態にする |
| `FINAL_PUZZLE_COMPLETED_RESULT` | 大謎完了の応答 | 座標（RA/DEC）と星座演出を表示 |
| `FINAL_PUZZLE_STEP_SET` | Staff が進捗を強制変更 | `overrideRequestId` が未適用なら Step を設定（§4） |
| `STOP_WAVE_EFFECT_STARTED` | Staff が全体演出を開始 | `startedAt` / `endsAt` に合わせて停止波演出 |
| `ERROR` | 処理失敗 | `retryable` に応じて再送 or UI 表示 |

## 2. AR が送るメッセージ

| type | いつ | 送信のきっかけ（GameManagerScript のイベント） |
|---|---|---|
| `CLIENT_HELLO` | 接続・再接続の直後に最初に送る | （GamePhaseManager 内部） |
| `STATE_SYNC_REQUESTED` | 認証成功後・状態の欠落を疑ったとき | （GamePhaseManager 内部） |
| `INTERFERENCE_REMOVAL_PRESENTED` | ノイズ除去の表示が終わったとき | `InterferenceRemovalPresented` |
| `FINAL_PUZZLE_COMPLETED` | 3 Step すべて成功したとき（1 回だけ） | `FinalPuzzleCompleted` |

途中の Step 1・2 はサーバーに送りません。

## 3. STATE_SYNC の反映

AR 向け `STATE_SYNC` の項目と、ローカル状態への反映方法です。

| 項目 | 反映 |
|---|---|
| `assigned: false` | 未割り当て画面。ローカル状態を初期化 |
| `phase` | 現在フェーズ（`OBSERVATION` / `ANALYSIS` / `INTERFERENCE` / `FINAL_TRANSMISSION` / `FINISHED`） |
| `interferenceCleared` | `true` ならノイズ除去済みの表示 |
| `finalPuzzleUnlocked` | `true` なら大謎を開始できる |
| `coordinatesRevealed` + `revealedCoordinates` | `true` なら大謎完了・座標を表示 |
| `stopWaveEffectStarted` / `StartedAt` / `EndsAt` | 演出中なら途中から再生。終了済みなら終わった状態を表示 |
| `gameClearedAt` | クリア済みの表示 |

ルール:
- `STATE_SYNC` を受け取るまでは、表示上の進行を確定しない。
- 大謎が未完了なら、**メモリ内の途中 Step を維持** する（通信の再接続では Step を戻さない）。
- 過去の一度きりの演出（警告など）は、再接続だけを理由に再生しない。
- 古い通知で表示を巻き戻さない。サーバーの `stateVersion` が手元より古いメッセージは無視する。
- session・team が変わったら、ローカル状態（途中 Step、適用済み `overrideRequestId` など）を破棄する。

## 4. 大謎の Step の強制変更

- `step` は完了済み Step 数（1 = 35%、2 = 65%、3 = 100%・座標表示）。
- `overrideRequestId` を session・team ごとにメモリ内の集合で保持し、**適用済みなら無視** する。
- 適用後に通常の進行で進めた Step は、同じ指示を再び受けても巻き戻さない。
- `step: 3` のときは `coordinates` も入っているので、そのまま座標を表示する（`FINAL_PUZZLE_COMPLETED` は送らない）。

## 5. Unity での実装方針（案）

| 項目 | 方針 |
|---|---|
| WebSocket | `System.Net.WebSockets.ClientWebSocket`（Android / IL2CPP で動作）。必要ならライブラリ（NativeWebSocket など）を検討 |
| スレッド | 受信は別スレッド。`ConcurrentQueue` に積み、`GameManagerScript.Update` などメインスレッドで取り出して処理する（`GamePhaseManager` は MonoBehaviour ではないため、`Tick()` をメインスレッドから呼ぶ） |
| JSON | `JsonUtility` は null 許容・多態に弱いので、Newtonsoft Json（`com.unity.nuget.newtonsoft-json`）を推奨 |
| Envelope | `protocolVersion` / `requestId`（UUID）/ `sessionId` / `teamId` / `timestamp` を共通処理で付ける |
| 再接続 | 指数バックオフ。上限などは未決（正本の open-decisions §5） |
| 秘密情報 | `deviceToken` はログに出さない。ビルドに直接埋め込まない方法を検討（[open-questions.md](../open-questions.md)） |
| 型 | 正本の JSON Schema から C# 型を作る。手書きの型を正本にしない |

## 6. 既存コードのイベント名との対応

既存の `GameManagerScript` / `GamePhaseManager` には、古い仕様のイベント名が残っています。実装時に置き換えてください。

| 既存の名前 | 現在の仕様 |
|---|---|
| `UNKNOWN_SIGNAL_RECEIVED` | `INTERFERENCE_STARTED` |
| `INTERFERENCE_CLEARED` | `INTERFERENCE_CLEARED`（同じ） |
| `FINAL_TRANSMISSION` | `STOP_WAVE_EFFECT_STARTED`（AR は `FINAL_TRANSMISSION_STARTED` を受け取らない） |
| `SESSION_RESET` | session 切り替え（未決: `SESSION_ASSIGNED` など） |
| `OnSectionCorrect` / `OnSectionIncorrect` | 大謎の Step 判定（AR 内で完結。通信なし） |
| `FILTER_CHANGED` / `STAR_PATTERN_OBSERVED` / `SECTION_OBSERVED` | 送信しない（AR 内で完結） |
| `FINAL_SIGNAL_DECODED` | `FINAL_PUZZLE_COMPLETED` |
