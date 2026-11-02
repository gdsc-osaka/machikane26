# Schemas

WebSocketメッセージ等の言語非依存なJSON Schemaを置きます。

## このSchemaの使い方

このディレクトリのSchemaは、Serverと各クライアントがWebSocketで送受信するJSON形式の正本です。

- 送る側は、送信する `type` に対応するSchemaどおりのJSONを作って送る。
- 受け取る側は、受信したJSONを [`websocket-message.schema.json`](./websocket-message.schema.json) で検証してから使う。
- field名、型、必須・任意、`null`の可否、enum、数値範囲について班ごとに別の形式を作らない。
- 仕様を変更するときは、各班の実装を先に個別変更せず、このSchemaと関連ドキュメントを先に更新する。
- Observation・Interference・Final Puzzle・Final Transmissionのゲーム進行messageでは、`sessionId`に非nullのIDを必須とする。Connection系はtypeに応じてnullを許可し、Device Control系はEnvelopeのsessionId・teamIdをnullに固定する。

たとえばARが大謎の3 Stepを完了したときは、`FINAL_PUZZLE_COMPLETED`として [`final-puzzle.schema.json`](./final-puzzle.schema.json) に定義された形式でServerへ送ります。Serverも同じファイルにある `FINAL_PUZZLE_COMPLETED_RESULT` の形式で完了受理（`accepted: true`）を返します。ARは初めから保持している固定RA・DECの表示を解禁し、Serverは座標値を返しません。StaffのStep 3指定と `STATE_SYNC` も完了・表示解禁状態だけを通知します。途中のスキャンはAR内で完結するため、このSchemaでは扱いません。

Schemaが決めるのは、実際に通信へ流すJSONの形です。確定済み信号の「いつ送るか」「誰へ配信するか」「受信後に何が起きるか」は [`../docs/message-catalog.md`](../docs/message-catalog.md)、ゲーム全体の流れは [`../../../docs/game-flow.md`](../../../docs/game-flow.md)、追加判断が必要な項目は [`../docs/open-decisions.md`](../docs/open-decisions.md)、通信の横断ルールは [`../docs/protocol-design.md`](../docs/protocol-design.md) を参照してください。

### 信号と使用するSchema

| この信号を送受信するとき | 使用するSchema |
|---|---|
| `CLIENT_HELLO`、`CLIENT_HELLO_RESULT`、`ERROR` | [`connection.schema.json`](./connection.schema.json) |
| `STATE_SYNC_REQUESTED`、`STATE_SYNC` | [`connection.schema.json`](./connection.schema.json) |
| `AR_SESSION_ASSIGNMENT_SET`、`AR_SESSION_SWITCH_STATUS`、そのRESULT | [`device-control.schema.json`](./device-control.schema.json) |
| `OBSERVATION_SUBMITTED`、そのRESULT | [`observation.schema.json`](./observation.schema.json) |
| `OBSERVATION_OVERRIDE_REQUESTED`、そのRESULT | [`observation.schema.json`](./observation.schema.json) |
| `INTERFERENCE_START_REQUESTED`、そのRESULT・開始通知 | [`interference.schema.json`](./interference.schema.json) |
| `INTERFERENCE_SETTINGS_SUBMITTED`、そのRESULT | [`interference.schema.json`](./interference.schema.json) |
| `INTERFERENCE_CLEARED` | [`interference.schema.json`](./interference.schema.json) |
| `INTERFERENCE_REMOVAL_PRESENTED`、そのRESULT | [`interference.schema.json`](./interference.schema.json) |
| `INTERFERENCE_COMPLETED`、`INTERFERENCE_ALL_TEAMS_COMPLETED` | [`interference.schema.json`](./interference.schema.json) |
| `FINAL_PUZZLE_UNLOCKED` | [`interference.schema.json`](./interference.schema.json) |
| `INTERFERENCE_SETTINGS_OVERRIDE_REQUESTED`、`INTERFERENCE_CLEAR_OVERRIDE_REQUESTED`、それぞれのRESULT | [`interference.schema.json`](./interference.schema.json) |
| `FINAL_PUZZLE_COMPLETED`、そのRESULT・完了通知 | [`final-puzzle.schema.json`](./final-puzzle.schema.json) |
| `FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED`、そのRESULT・ARへのStep指定 | [`final-puzzle.schema.json`](./final-puzzle.schema.json) |
| `COORDINATES_SUBMITTED`、そのRESULT、`TEAM_READY` | [`final-puzzle.schema.json`](./final-puzzle.schema.json) |
| `COORDINATES_OVERRIDE_REQUESTED`、`TEAM_READY_OVERRIDE_REQUESTED`、それぞれのRESULT | [`final-puzzle.schema.json`](./final-puzzle.schema.json) |
| `FINAL_TRANSMISSION_REQUESTED`、そのRESULT・停止波ボタン画面への遷移通知 | [`final-transmission.schema.json`](./final-transmission.schema.json) |
| `STOP_WAVE_EFFECT_REQUESTED`、そのRESULT・開始通知 | [`final-transmission.schema.json`](./final-transmission.schema.json) |
| `GAME_CLEARED` | [`final-transmission.schema.json`](./final-transmission.schema.json) |
| `PARTICIPANT_JOIN_QR_REQUESTED`、そのRESULT・ARへのQR表示指示 | [`participant-join.schema.json`](./participant-join.schema.json) |
| `ANALYSIS_START_REQUESTED`、そのRESULT | [`session.schema.json`](./session.schema.json) |
| `PHASE_REWIND_REQUESTED`、そのRESULT | [`session.schema.json`](./session.schema.json) |
| `TEAM_RESET_REQUESTED`、そのRESULT、`TEAM_RESET` | [`session.schema.json`](./session.schema.json) |

[`common.schema.json`](./common.schema.json) は単独で送信する信号ではありません。各messageから共通利用するID、日時、座標などの部品を定義しています。たとえば `coordinates` はParticipant Webの `COORDINATES_SUBMITTED` で使う、`ra`・`dec`を持つ座標の共通型です。

## 現在のたたき台

- [`websocket-message.schema.json`](./websocket-message.schema.json): 全messageを束ねる検証入口
- [`common.schema.json`](./common.schema.json): ID、日時、座標、enumなどの共通定義
- [`connection.schema.json`](./connection.schema.json): 接続、共通ERROR、STATE_SYNC
- [`device-control.schema.json`](./device-control.schema.json): AR管理接続の割当指示、CONNECTED／READY／FAILED、受理RESULT
- [`observation.schema.json`](./observation.schema.json): 観測結果の送信・判定、Staffの代理入力
- [`interference.schema.json`](./interference.schema.json): 中謎の完了、ノイズ除去、大謎の解放
- [`final-puzzle.schema.json`](./final-puzzle.schema.json): 大謎3 Step、座標入力、TEAM_READY
- [`final-transmission.schema.json`](./final-transmission.schema.json): 停止波、全体演出、GAME_CLEARED
- [`participant-join.schema.json`](./participant-join.schema.json): Staffの操作による参加用QRの発行と、ARへのQR表示
- [`session.schema.json`](./session.schema.json): ゲーム開始・解析開始、段階の巻き戻し、teamのリセット

Draft 2020-12を使用し、messageの `type` に応じてpayloadを検証します。TypeScript型とvalidatorはgame-serverと`packages/ts-contracts`の生成スクリプトで作成します。

現在checkoutの型・validatorはgame-serverの`protocol:generate`で生成する。`x-client-message-types`は送信方向、`x-transport: device-control`は管理経路を示す生成用metadata。管理RESULTはrequestIdを持つがstateVersionを持たないため、requestIdの有無だけでclient messageと判定しない。JSON例・受理条件は[メッセージカタログ](../docs/message-catalog.md)、認証・再送条件は[プロトコル設計](../docs/protocol-design.md)を参照。

## 分割方針

SchemaはAR・Web・Serverなどの通信相手の組み合わせではなく、ゲーム機能単位で分けます。同じeventを複数roleへ配信する場合に定義が重複せず、ゲームの流れに沿って探せるためです。

`websocket-message.schema.json` は各機能Schemaを `oneOf` で束ねるだけです。受信message全体の検証にはこの入口を使い、特定機能だけを確認したい場合は対応するSchemaを直接参照します。

## Schemaへ含めたもの

- `CLIENT_HELLO`、`STATE_SYNC`、共通 `ERROR`
- AR管理接続の割当指示、切替状況、受理RESULT
- Observationの送信・判定（他teamへは共有しない）
- 中謎のwavelength・sensitivityの送信と判定
- 中謎終了から大謎解放まで
- AR内で進行する3 Step大謎の完了通知とStaff強制遷移
- 座標入力とTEAM_READY
- Staffによる停止波全体演出、GAME_CLEARED
- Staffによる参加用QR（join code）の発行と、対象teamのARへのQR表示
- Staffによる代理入力（小謎・中謎・座標）、強制遷移（中謎突破・READY）、teamのリセット

## 未確定のため未収録または暫定型のもの

未収録・暫定型の一覧は [open-decisions.md](../docs/open-decisions.md) だけで管理します。未確定値はSchema作業を止めない範囲で説明付きの暫定型とし、値が確定したら型を狭めてJSON例を追加します。
