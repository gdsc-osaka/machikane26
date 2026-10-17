# 通信差分表（ローカルMock／型 と 共通protocol）

**正本は全体repoの最新 [`packages/protocol`](../../../packages/protocol/docs/message-catalog.md)** です（このドキュメントからは `../../../packages/protocol/docs/message-catalog.md`）。ここに書くローカルの型・Envelope・Mockは、**wireの正式版ではありません**。前回参照SHAは`5a1ae38131c7b5d381db4ed77f0d423e9536e13c`、2026-10-11の棚卸し時の全体repo mainは`4ef8ef100220c07e266c086a00c4a0b165ac1961`（`message-catalog`を読んで`CLIENT_HELLO`/`STATE_SYNC`/停止波/`GAME_CLEARED`の契約を確認した記録）。常に最新とは扱わず、結合の作業時に`packages/protocol`を読み直してください。

> [!IMPORTANT]
> 以下の「ローカル」列は[`GameProtocol.swift`](../MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift)・[`GameServerClient.swift`](../MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift)の読み取り結果、「正本との差」列は`AR班_TODO.md`と棚卸し記録に基づく**要確認の残タスク**です。以下の座標契約更新を除き、このファイルでmessage-catalogの本文は再検証していません。実Serverとの通し動作は未実施で、Mock合格は実通信合格ではありません。

2026-10-16の座標契約更新: 正式wireはARへRA・DECを送らず、ARに事前保持した固定値の表示解禁だけを通知します。通常完了は `accepted: true`、Staff救済は `step: 3`、再接続は `coordinatesRevealed: true` で解禁します。以下の座標受信を前提とするローカルMock・型・検証は未追従です。この文書変更で実装済みとは扱いません。

## 1. Mockとwireの違い

| 項目 | ローカル（現状） | 正本・目標 |
|---|---|---|
| トランスポート | なし。`MockGameServerClient`がプロセス内で同期的に`eventHandler`を呼ぶ | WebSocket（`WebSocketGameServerClient`を`GameServerClient`として実装）。**未実装** |
| メッセージ形式 | Swift enum（`ClientEvent`/`ServerEvent`）。JSONへのエンコード・デコードなし（`CelestialCoordinates`だけ`Decodable`で範囲検証） | 現行wire Envelope。**未実装** |
| Envelope | ローカルの`ServerEventEnvelope(sessionId, teamId, event)`。`GameState`が不一致を無視 | 正本のEnvelope仕様に合わせる。ローカル型をwireと呼ばない |
| 型名 | `STATE_SYNC_REQUESTED`等のmessageTypeは**ローカル定義**（`ClientEvent.messageType`） | 正本の名前・必須項目と照合が必要 |
| 認証・接続 | `CLIENT_HELLO`・認証なし。`start(sessionId:teamId:)`だけ | `CLIENT_HELLO`と認証。**未実装** |
| payload | `INTERFERENCE_REMOVAL_PRESENTED`/`FINAL_PUZZLE_COMPLETED`は空に相当（payloadSummaryは`{}`固定のログ） | 正本のschemaを再確認 |

## 2. 差分・残タスク

| 論点 | ローカルの挙動 | 残タスク（未実装） |
|---|---|---|
| `CLIENT_HELLO`・認証 | なし | 接続時に送信。認証方式・項目は正本に従う |
| `STATE_SYNC` | 型`ServerEvent.stateSync`はあるが`GameState`は**何もしない**（`break`）。`ClientEvent.stateSyncRequested`も送られない | 接続・再接続直後の状態復元（phase、干渉解除、Final puzzle解禁、座標表示解禁、停止波、クリア時刻）を適用 |
| 再接続 | なし | reconnect/backoff、切断・復帰の挙動 |
| セッション | `GameState.setSessionId`/`setTeamId`が**全進行をResetしてMockを再開始**（Stepは0へ） | セッション変更の正しい扱い。Staff重複排除の履歴は`keepAppliedOverrides: true`で保持 |
| `endsAt`・停止波 | `STOP_WAVE_EFFECT_STARTED`の`endsAt`を解析し、残り時間でローカル完了タイマー（過去は0秒、不正は拒否）。Mockは`now + 15秒`を生成 | 実サーバー時刻とのずれ、復帰・再接続時の途中参加を含む時刻同期・復元 |
| `GAME_CLEARED` | MockはARへ`GAME_CLEARED`を送る。`GameState`は`isGameCleared`と`FINISHED`へ移す | **実配信契約では現行protocolでWeb向け**。ARは`endsAt`と`STATE_SYNC`で終了を扱う設計の再確認が必要。MockのAR向け`GAME_CLEARED`は実契約と同一ではない |
| Staff救済 | `FINAL_PUZZLE_STEP_SET`をローカルで検証・重複排除・単調適用（[ANDROID_PORTING.md](ANDROID_PORTING.md) §2.6） | 実サーバーの`overrideRequestId`・再配信の挙動との整合 |
| 完了通知 | Step 3到達時に`FINAL_PUZZLE_COMPLETED`を一度だけ送信（再送ラッチ） | 通信断中の再送・サーバー受理済みの判定 |

## 3. Staff救済の進捗値と重複

- Staffが設定した完了数は、**1=35%、2=65%、3=100%**（ローカルの`progressPercentage`。Step 1/2は表示用slipで最大3ポイント低下しうる）。
- `overrideRequestId`が重複した場合は同じIDを一度しか処理しない（`sessionId:teamId`単位。2回目は`duplicateIgnored`）。通常のStep 3完了通知（`FINAL_PUZZLE_COMPLETED`）も別に一度だけ送る。巻き戻しは`staleStepIgnored`。
- 現行ローカルMockではStep 3のStaff指示に座標が必須（ra 0〜23、dec 0〜90）。Step 1/2は座標なし。正式wireでは全Stepで座標値を送らないため、この受信・検証処理の追従は別途必要。

## 4. 通信設計の目標と現状

受入先の既存READMEの設計意図を引き継ぎます。**これは目標であり、Mockの現状と区別して読んでください。**

| 目標設計（受入先README） | 現状 |
|---|---|
| 通常は3 Stepを完了した時**だけ**サーバーへ通知する | 実装済み（一度だけ`FINAL_PUZZLE_COMPLETED`）。ただしMockのみ |
| 途中Stepは**メモリ内**で保持し、通信再接続時も維持する | メモリ内のみ（`FinalPuzzleStateMachine`）。再接続処理自体が未実装。ただし`setSessionId`/`setTeamId`でResetする |
| 未完了のままアプリ再起動すると**Step 0**から | 永続化がないため、再起動でStep 0（`init`時の初期値）。テストでの確認なし |
| サーバー受理済みの完了・表示解禁は`STATE_SYNC`の`coordinatesRevealed`で復元し、AR内の固定座標を表示 | **未実装**（`STATE_SYNC`は無処理） |
| Staffの過去指示は`STATE_SYNC`で再配信**しない** | 該当する通信自体が未実装。ローカルの重複排除は同一セッション・チーム内のみ |

目標のうち再起動・再接続・復元は、実サーバーとの結合試験（切断・復帰・重複イベント・Staff救済）で確認が必要で、**未検証**です。

## 5. 参考

- ローカルのprotocol型は、`GameProtocol.swift`の冒頭コメントで`packages/protocol/schemas/...`に準拠すると述べていますが、本資料では正本との一致を再検証していません。
- 通信とAR認識・描画は`GameServerClient`で分離されており、実通信の実装は`GameState`・AR側を変えずに差し替えられる構成です。
