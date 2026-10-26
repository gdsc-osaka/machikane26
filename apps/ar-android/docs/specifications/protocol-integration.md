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
| `INTERFERENCE_CLEARED` | 中謎が正解（波長: 590nm, 感度: High） | ノイズ除去演出を開始。完了したら `INTERFERENCE_REMOVAL_PRESENTED` を送る |
| `INTERFERENCE_REMOVAL_PRESENTED_RESULT` | 上の応答 | `finalPuzzleUnlocked` を反映し、大謎を開始できる状態にする |
| `FINAL_PUZZLE_COMPLETED_RESULT` | 大謎完了の応答（`accepted: true`） | 初めから保持している固定座標（RA/DEC）と星座演出を表示（Server から座標値は受信しない） |
| `FINAL_PUZZLE_STEP_SET` | Staff が進捗を強制変更（`step: 1|2|3`） | `overrideRequestId` が未適用なら Step を設定。Step 3 の場合は保持している固定座標を表示（§4） |
| `FINAL_TRANSMISSION_STARTED` | Staff が最終送信画面へ遷移 | phase を `FINAL_TRANSMISSION` に更新し、停止波演出の待機・準備状態へ移る（この時点では演出を開始しない） |
| `STOP_WAVE_EFFECT_STARTED` | Staff が全体演出を開始 | Server 指定の共通絶対開始時刻 `startedAt` / `endsAt` に従って演出を同期（§5） |
| `ERROR` | 処理失敗 | `retryable` に応じて再送 or UI 表示 |

## 2. AR が送るメッセージ

| type | いつ | 送信のきっかけ（GameManagerScript のイベント） |
|---|---|---|
| `CLIENT_HELLO` | 接続・再接続の直後に最初に送る | （GamePhaseManager 内部。10秒以内に送信。sessionId・teamId は null） |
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

## 4. 大謎の Step の強制変更と座標契約

- **固定RA・DECはARが初めから保持する**:
  - チームやアプリ設定として固定の座標値（RA / DEC）をあらかじめ保持し、Server からは座標値を受信しない（通常完了、Staff の Step 3 指定、`STATE_SYNC` のいずれでも座標値は送られない）。
  - Server が受理済みの完了・表示解禁状態は `coordinatesRevealed: true` から復元し、保持済みの座標を表示する。`coordinatesRevealed` が false または null では表示しない。
- **大謎の 3 Step 進行と正解仕様**:
  - **フィルター操作**: 物理フィルターカードのスキャンは廃止され、**UI上のボタン長押し（色を混ぜる場合は2つのボタンを同時長押し）** に変更（デザイン詳細待ちのため実装は保留、カードスキャン機能は削除）。
  - **正解順と目標角度**:
    - Step 1: 青 (BLUE) / `Yaw 90° / Elevation 45°`
    - Step 2: 赤 (RED) / `Yaw 135° / Elevation 45°`
    - Step 3: 紫 (PURPLE, 赤＋青ボタン同時長押し) / `Yaw 210° / Elevation 45°`
    - 許容範囲: 全Step共通で `Yaw ±15° / Elevation ±12°`（境界値含む）
  - **描画と判定の分離**: プレビュー（PR31）の投影角度（0°/60°/120°・45°）は仮版であり、本番正解角度（90°/135°/210°・45°）のSCAN判定ロジックと描画パイプラインを分離して設計する（詳細は [`adopted-presentation-design.md`](../design/adopted-presentation-design.md)）。
  - フィルター・角度の正誤判定、途中 Step、妨害線（剥離・光粒子）演出は AR アプリ内で管理する。
  - 通常は 3 Step 完了時だけ Server へ `FINAL_PUZZLE_COMPLETED` を通知する。
  - 途中 Step はメモリ内で管理し、通信再接続では維持するが、アプリ終了・再起動時は Step 0 からやり直す。
- **Staff Override (`FINAL_PUZZLE_STEP_SET`)**:
  - `step` は完了済み Step 数（1 = 35%、2 = 65%、3 = 100%・保持座標の表示解禁）。
  - `overrideRequestId` を session・team ごとにメモリ内の集合で保持し、**適用済みなら無視** する。
  - 過去の指示を再接続時に自動適用しない。
  - `step: 3` のときは保持している固定座標を表示する（`FINAL_PUZZLE_COMPLETED` は送らない）。

## 5. 停止波演出の同期仕様（Server 指定絶対時刻方式）

`FINAL_TRANSMISSION_STARTED` を受信した AR は、フェーズを `FINAL_TRANSMISSION` に進め、停止波演出の待機・リソース準備（プリロード）を行います。この時点では演出を開始しません。

`STOP_WAVE_EFFECT_STARTED` は即時再生指示ではなく、少し未来の共通開始時刻 `startedAt` を予約・確定して一斉開始するためのイベントです。AR は各自の端末時計と Server 指定の `startedAt` / `endsAt`（ISO 8601 文字列）を比較して共通タイムラインを扱います。

通常接続時および再接続時（`STATE_SYNC` による復元時）の動作ルール:

- **開始前（端末現在時刻 < startedAt）**:
  - `started: true` だけを見て即時開始しない。
  - `startedAt` が訪れるまで待機し、到達した瞬間に一斉開始する。
- **開始後かつ終了前（startedAt <= 端末現在時刻 < endsAt）**:
  - 遅延受信や再接続復元時は、`startedAt` からの経過時間（`now - startedAt`）に応じたタイムライン再生位置へシーク・復元して途中合流する。最初から再生し直さない。
- **終了後（端末現在時刻 >= endsAt）**:
  - 演出完了状態へ直接復元し、演出を再生しない。

各端末では OS 等の自動時刻同期が有効であり、Server との時計差が十分に小さいことを前提とします（現行プロトコルでは clock offset 推定等は行いません）。

## 6. WebSocket 実通信の実装方針

[AR接続ガイド（real-ar-integration.md）](../../../game-server/docs/real-ar-integration.md) に準拠して実装します。

| 項目 | 方針・仕様 |
|---|---|
| 接続先 URL | `wss://machikane26-game-server.gdsc-osaka.workers.dev/ws?sessionId=ar-integration-001&teamId=A`（URLパラメータは結合用暫定） |
| transport | 生 WebSocket、UTF-8 JSON。`System.Net.WebSockets.ClientWebSocket` を使用（Android / IL2CPP で動作可能） |
| 接続 header | `Origin`・`Cookie` は付けない。URL に `role=AR` も付けない |
| 認証・初期化 | 接続後 10 秒以内に `CLIENT_HELLO` を送信。**HELLO 本体の `sessionId`・`teamId` は両方 `null`**。`role: "AR"`, `clientId`, `clientVersion: "0.1.0"`, `deviceToken` を含める |
| 受信継続 | 受信ループは 1 件で止めず同じ接続で継続。`CLIENT_HELLO_RESULT`（以後の送信は `assignedSessionId` / `assignedTeamId` を使用）、初回 `STATE_SYNC`、追加 `STATE_SYNC`、`ERROR` を受信 |
| 再同期要求 | AR 操作等から `STATE_SYNC_REQUESTED`（新しい `requestId`、`stateVersion` は送らない）を送信し、追加の `STATE_SYNC` を受領 |
| スレッド安全 | 受信スレッドから `ConcurrentQueue` に積み、Unity のメインスレッド（`Update` / `Tick`）で安全に `GameManagerScript` へ反映 |
| ログ・セキュリティ | `deviceToken` や HELLO の JSON 全体はログ・リポジトリに出さない。type, requestId, sessionId, teamId, stateVersion のみを安全に記録 |

## 7. 既存コードのイベント名との対応

既存の `GameManagerScript` / `GamePhaseManager` には、古い仕様のイベント名が残っています。実装時に置き換えてください。

| 既存の名前 | 現在の仕様 |
|---|---|
| `UNKNOWN_SIGNAL_RECEIVED` | `INTERFERENCE_STARTED` |
| `INTERFERENCE_CLEARED` | `INTERFERENCE_CLEARED`（同じ） |
| `FINAL_TRANSMISSION` | `FINAL_TRANSMISSION_STARTED`（phaseを更新し待機・準備へ移行） |
| - | `STOP_WAVE_EFFECT_STARTED`（startedAt に合わせて停止波演出を一斉開始） |
| `SESSION_RESET` | session 切り替え（未決: `SESSION_ASSIGNED` など） |
| `OnSectionCorrect` / `OnSectionIncorrect` | 大謎の Step 判定（AR 内で完結。通信なし） |
| `FILTER_CHANGED` / `STAR_PATTERN_OBSERVED` / `SECTION_OBSERVED` | 送信しない（AR 内で完結） |
| `FINAL_SIGNAL_DECODED` | `FINAL_PUZZLE_COMPLETED` |
