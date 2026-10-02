# game-server DB設計

対象: Cloudflare Durable Objects SQLite Storage / Cloudflare D1

この文書は、game-server実装者向けの永続化設計です。端末間通信の正本は [`packages/protocol/docs/protocol-design.md`](../../../packages/protocol/docs/protocol-design.md) を参照してください。

## 1. 基本方針

- 1つのGameSessionにつき1つのDurable Objectを使用する。
- 進行中の状態はDurable Object Storageを正本にする。
- D1は静的設定、認証・端末管理、入力履歴、調査用ログを保存する。
- 同じ進行状態をD1とDurable Object Storageの両方で正本にしない。
- GameEventから状態を復元するevent sourcingは行わない。
- domainからD1、Durable Object Storage、WebSocketを直接操作しない。

### 1.1 保存先一覧

| 保存先 | データ |
|---|---|
| Durable Object Storage | GameSessionState、TeamState、処理済みrequest |
| Durable Objectのメモリ / WebSocket API | 接続中のWebSocket |
| D1 | GameSessionの静的情報、SessionTeam |
| D1 | TeamPuzzleConfig、ObservationPointConfig |
| D1 | Observation、GameEvent |
| D1 | ParticipantJoinCode、ParticipantAccess |
| D1 | ManagedDevice、StaffSession |
| Cloudflare Secret | Staff共通credentialのpassword hash |

## 2. 共通ルール

### 2.1 名前

- SQLのtable名・column名は `snake_case` とする。
- protocolとdomainのTypeScriptでは既存方針どおり `camelCase` を使用する。
- storage層で明示的に相互変換し、domainへSQL rowをそのまま持ち込まない。

### 2.2 ID

- IDは推測困難なTEXTとする。
- requestIdはprotocolの方針に従いUUID v7を推奨する。
- 生のjoin code、Participant Access token、device credentialは保存せず、照合用hashだけを保存する。

### 2.3 日時

- 日時はUTC・RFC 3339・ミリ秒付きのTEXTとして保存する。
- 日時はclient値を信用せずServerが発行する。
- 後日談期限は `2027-01-01T00:00:00+09:00` を境界とする。DBへ保存するときもタイムゾーンを省略しない。

### 2.4 Boolean

SQLiteではBooleanを次の形式で保存する。

```sql
INTEGER NOT NULL DEFAULT 0 CHECK (value IN (0, 1))
```

### 2.5 JSON

- JSONはTEXTとして保存する。
- JSON columnには `CHECK (column IS NULL OR json_valid(column))` を付ける。
- credential、Cookie、join code、正解座標、問題の正解設定をログpayloadへ入れない。

## 3. Durable Object Storage

1つのDurable Objectが1つのsessionだけを担当するため、DO内tableでは原則として `session_id` を複合主キーへ含めない。Objectの割り当てと保存済み `session_id` が一致することを初期化時に検証する。

### 3.1 game_session_state

1sessionの実行時状態。常に1行だけ保持する。

| column | type | constraint / meaning |
|---|---|---|
| `singleton_id` | INTEGER | PK、常に1 |
| `session_id` | TEXT | UNIQUE / NOT NULL |
| `status` | TEXT | `WAITING` / `ACTIVE` / `FINISHED` |
| `phase` | TEXT | NOT NULL。enum確定後CHECK追加 |
| `state_version` | INTEGER | NOT NULL / 0以上 |
| `started_at` | TEXT | NULL可 |
| `finished_at` | TEXT | NULL可 |
| `updated_at` | TEXT | NOT NULL |

`state_version` は状態更新と同じtransactionで増やす。WebSocket送信は永続化成功後に行う。

### 3.2 team_states

session内の各teamの実行時状態。

| column | type | constraint / meaning |
|---|---|---|
| `team_id` | TEXT | PK / NOT NULL |
| `difficulty` | TEXT | NULL可。SessionTeamから初期化 |
| `stage` | TEXT | NULL可。enum確定後CHECK追加 |
| `wavelength` | TEXT | NULL可。型確定後見直す |
| `sync` | TEXT | NULL可。型確定後見直す |
| `current_filter` | TEXT | NULL可 |
| `interference_cleared` | INTEGER | Boolean / default 0 |
| `star_pattern_observed` | INTEGER | Boolean / default 0 |
| `final_puzzle_unlocked` | INTEGER | Boolean / default 0 |
| `coordinates_revealed` | INTEGER | Boolean / default 0 |
| `ready` | INTEGER | Boolean / default 0 |
| `result` | TEXT | `CLEARED` / `NOT_CLEARED` / NULL |
| `updated_at` | TEXT | NOT NULL |

正解のRA・DECはTeamStateへ保存しない。`coordinates_revealed` がtrueの場合にARへ再送できる座標は、D1のTeamPuzzleConfigから取得する。

`team_id` は `A`〜`D` に限定する。

```sql
CHECK (team_id IN ('A', 'B', 'C', 'D'))
```

### 3.3 processed_requests

WebSocket再接続時の再送を二重処理しないために使用する。

| column | type | constraint / meaning |
|---|---|---|
| `request_id` | TEXT | PK / NOT NULL |
| `request_type` | TEXT | NOT NULL |
| `request_hash` | TEXT | NOT NULL。typeと正規化payload等から計算 |
| `result_type` | TEXT | NOT NULL |
| `result_payload` | TEXT | NOT NULL / valid JSON |
| `state_version` | INTEGER | NOT NULL |
| `processed_at` | TEXT | NOT NULL |

- 同じrequestId・同じrequestHashなら、保存済みresultを返す。
- 同じrequestId・異なるrequestHashなら `CONFLICT` を返す。
- session終了までは削除しない。

## 4. D1のtable

### 4.1 game_sessions

sessionの静的な開催情報。現在のphaseやTeamStateは保存しない。

| column | type | constraint / meaning |
|---|---|---|
| `session_id` | TEXT | PK / NOT NULL |
| `scheduled_starts_at` | TEXT | NULL可 |
| `scheduled_ends_at` | TEXT | NULL可 |
| `after_story_available_until` | TEXT | NOT NULL |
| `created_at` | TEXT | NOT NULL |
| `updated_at` | TEXT | NOT NULL |

実際の開始・終了時刻、status、phase、stateVersionはDurable Object Storageの `game_session_state` を正本とする。

### 4.2 session_teams

sessionとA〜Dのteamの静的な対応表。進行状態ではない。現在はすべてのsessionにA〜Dを作成する。

| column | type | constraint / meaning |
|---|---|---|
| `session_id` | TEXT | PK / FK / NOT NULL |
| `team_id` | TEXT | PK / FK / NOT NULL |
| `difficulty` | TEXT | NULL可 |
| `created_at` | TEXT | NOT NULL |

- PK: `(session_id, team_id)`
- FK: `session_id -> game_sessions.session_id`
- CHECK: `team_id IN ('A', 'B', 'C', 'D')`

Observation、TeamPuzzleConfig、ParticipantJoinCode、ParticipantAccessはこの複合キーを参照する。

### 4.3 observation_point_configs

観測孔ごとのAR表示・小謎用設定。

| column | type | constraint / meaning |
|---|---|---|
| `point_id` | TEXT | PK / NOT NULL |
| `material_color` | TEXT | NOT NULL |
| `correct_filter` | TEXT | NOT NULL |
| `pattern` | TEXT | NOT NULL |

このtableはARの表示切り替え用であり、ゲーム進行の最終正誤判定の正本ではない。

### 4.4 team_puzzle_configs

Serverだけが参照するsession・teamごとの正解設定。

| column | type | constraint / meaning |
|---|---|---|
| `session_id` | TEXT | PK / FK / NOT NULL |
| `team_id` | TEXT | PK / FK / NOT NULL |
| `reobservation_point_id` | TEXT | FK / NOT NULL |
| `correct_wavelength` | TEXT | NOT NULL |
| `correct_sync` | TEXT | NOT NULL |
| `star_pattern_id` | TEXT | NOT NULL |
| `correct_filter` | TEXT | NOT NULL |
| `correct_section` | TEXT | NOT NULL |
| `correct_ra` | INTEGER | NOT NULL / 0〜23 |
| `correct_dec` | INTEGER | NOT NULL / 0〜90 |
| `poster_id` | TEXT | NOT NULL |

制約:

```sql
CHECK (correct_ra BETWEEN 0 AND 23)
CHECK (correct_dec BETWEEN 0 AND 90)
```

- FK: `(session_id, team_id) -> session_teams(session_id, team_id)`
- FK: `reobservation_point_id -> observation_point_configs.point_id`
- 正解設定を通常ログ、client message、Participant向けSTATE_SYNCへ含めない。

### 4.5 observations

Participant Webから送られた観測結果を上書きせず全件保存する。

| column | type | constraint / meaning |
|---|---|---|
| `observation_id` | TEXT | PK / NOT NULL |
| `request_id` | TEXT | NOT NULL |
| `session_id` | TEXT | FK / NOT NULL |
| `team_id` | TEXT | FK / NOT NULL |
| `point_id` | TEXT | FK / NOT NULL |
| `color` | TEXT | NOT NULL |
| `pattern` | TEXT | NOT NULL |
| `submitted_at` | TEXT | NOT NULL。Server時刻 |

- UNIQUE: `(session_id, request_id)`
- FK: `(session_id, team_id) -> session_teams(session_id, team_id)`
- FK: `point_id -> observation_point_configs.point_id`
- 訂正時もUPDATEせず、新しいobservationをINSERTする。
- 現在値は `submitted_at` が最新の行とする。

推奨index:

```sql
CREATE INDEX idx_observations_latest
ON observations(session_id, team_id, point_id, submitted_at DESC);
```

### 4.6 game_events

トラブル調査用の監査ログ。状態復元には使用しない。

| column | type | constraint / meaning |
|---|---|---|
| `event_id` | TEXT | PK / NOT NULL |
| `session_id` | TEXT | FK / NOT NULL |
| `team_id` | TEXT | NULL可 |
| `kind` | TEXT | `REQUEST` / `EVENT` |
| `type` | TEXT | NOT NULL |
| `request_id` | TEXT | requestの場合に設定 |
| `state_version` | INTEGER | NULL可 |
| `outcome` | TEXT | `APPLIED` / `REJECTED` / `INCORRECT` / `NOOP` / NULL |
| `error_code` | TEXT | NULL可 |
| `payload` | TEXT | NULL可 / sanitised JSON |
| `occurred_at` | TEXT | NOT NULL |

保存するもの:

- 処理を完了したrequestの要約。拒否・不正解・no-opも含む。
- `INTERFERENCE_CLEARED`、`FINAL_PUZZLE_UNLOCKED`、`TEAM_READY`など重要な確定event。

保存しないもの:

- resultを表す独立行
- `STATE_SYNC`
- ping/pong
- 単なる接続・再接続
- credential、Cookie、join code、正解座標、正解設定

GameEventへの書き込み失敗で、Durable Object Storageへ確定済みのゲーム進行を巻き戻さない。失敗はWorkersの構造化ログへ記録する。

推奨index:

```sql
CREATE INDEX idx_game_events_session_time
ON game_events(session_id, occurred_at);

CREATE INDEX idx_game_events_team_time
ON game_events(session_id, team_id, occurred_at);

CREATE INDEX idx_game_events_request
ON game_events(request_id);
```

### 4.7 participant_join_codes

QRコードへ埋め込むjoin codeのServer側記録。

| column | type | constraint / meaning |
|---|---|---|
| `join_code_hash` | TEXT | PK / NOT NULL |
| `session_id` | TEXT | FK / NOT NULL |
| `team_id` | TEXT | FK / NOT NULL |
| `issued_at` | TEXT | NOT NULL |
| `expires_at` | TEXT | NOT NULL。発行25分後 |
| `redeemed_at` | TEXT | NULL可 |
| `revoked_at` | TEXT | NULL可 |

- FK: `(session_id, team_id) -> session_teams(session_id, team_id)`
- 生のjoin codeは保存しない。
- redeemは1回だけ成功するtransactionにする。
- 再発行前に既存の未使用codeをrevokeする。

### 4.8 participant_accesses

Participant WebのCookieに紐づくServer側セッション。

| column | type | constraint / meaning |
|---|---|---|
| `participant_access_id` | TEXT | PK / NOT NULL |
| `access_token_hash` | TEXT | UNIQUE / NOT NULL |
| `session_id` | TEXT | FK / NOT NULL |
| `team_id` | TEXT | FK / NOT NULL |
| `issued_at` | TEXT | NOT NULL |
| `expires_at` | TEXT | NOT NULL |
| `revoked_at` | TEXT | NULL可 |

- FK: `(session_id, team_id) -> session_teams(session_id, team_id)`
- 通常の期限は `2027-01-01T00:00:00+09:00` とする。
- session終了後は読み取りだけを許可する。
- 1session・teamにつき有効なAccessを1つにする。再発行transactionで旧Accessをrevokeしてから新規発行する。

### 4.9 managed_devices

AR / Hardware端末のidentityと現在の割り当て。

| column | type | constraint / meaning |
|---|---|---|
| `client_id` | TEXT | PK / NOT NULL |
| `role` | TEXT | `AR` / `HARDWARE` |
| `credential_hash` | TEXT | UNIQUE / NOT NULL |
| `assigned_session_id` | TEXT | NULL可 |
| `assigned_team_id` | TEXT | NULL可 |
| `issued_at` | TEXT | NOT NULL |
| `revoked_at` | TEXT | NULL可 |

- ARは未割り当てなら両方null、割り当て時は両方non-nullとする。
- Hardwareはsession・team非依存なので両方nullとする。
- 割り当てがある場合は `(assigned_session_id, assigned_team_id)` からSessionTeamへの複合FKを設定する。
- 生のdevice credentialは保存しない。

### 4.10 staff_sessions

Staff WebへログインしたブラウザごとのServer側セッション。

| column | type | constraint / meaning |
|---|---|---|
| `staff_session_id` | TEXT | PK / NOT NULL |
| `session_token_hash` | TEXT | UNIQUE / NOT NULL |
| `issued_at` | TEXT | NOT NULL |
| `expires_at` | TEXT | NOT NULL。発行10時間後 |
| `revoked_at` | TEXT | NULL可 |

Staff共通credentialのpassword hashはCloudflare Secretに置き、D1へ保存しない。credentialの緊急交換時はSecretを更新し、既存のStaffSessionをすべてrevokeする。

## 5. 主な関係

```text
game_sessions 1 ── N session_teams
session_teams 1 ── 1 team_puzzle_configs
session_teams 1 ── N observations
session_teams 1 ── N participant_join_codes
session_teams 1 ── N participant_accesses
game_sessions 1 ── N game_events
observation_point_configs 1 ── N observations
observation_point_configs 1 ── N team_puzzle_configs
```

Durable Object StorageのTeamStateは、D1のSessionTeamと同じteam集合からsession開始時に初期化する。ただし、実行中の進行状態はDO側だけを正本とする。

## 6. 更新処理の境界

### 6.1 通常のゲームrequest

1. WebSocket routerがschema、認証、session・teamを検証する。
2. GameSession Durable ObjectがrequestIdの重複を確認する。
3. applicationがdomain ruleを呼び出す。
4. DO StorageのGameSessionState・TeamState・processed requestを同一transactionで更新する。
5. 永続化成功後にresultとeventを送る。
6. D1へrequest要約と確定eventを記録する。

GameEventは監査ログなので、D1へのログ書き込み失敗だけを理由に確定済みの進行状態を巻き戻さない。

### 6.2 OBSERVATION_SUBMITTED

Observationそのものはゲーム入力データなので、D1へのINSERT成功をrequest成功の条件とする。同じrequestIdの再送はUNIQUE制約とServer側の重複排除により二重追加しない。

### 6.3 session終了

- DOのGameSessionStateを `FINISHED` にする。
- 未確定teamの `result` を必要に応じて `NOT_CLEARED` にする。
- Participant Accessは削除せず、後日談期限まで読み取りに使用する。
- processed requestはsession終了までは保持する。削除時期は運用開始前に決める。

## 7. migrationとseed

- D1のschema変更は番号付きmigration SQLで管理する。
- SessionTeam、ObservationPointConfigなどの初期値は再実行可能なseedにする。
- 問題の正解設定を本番ログへ出さない。
- productionとdevelopmentで別のD1 databaseとCloudflare Secretを使用する。
- Durable Object SQLite schemaの初期化はD1 migrationと分けて管理する。

## 8. DB実装前に残る項目

以下はprotocol確定後に型とCHECK制約へ反映する。

- `phase`、`stage`、`difficulty`、`filter`、`wavelength`、`sync`、`color`、`pattern`のenum
- session/team/point/poster等のID形式と最大長
- processed requestとGameEventの削除・保持期間
- Staff Sessionを一括revokeする具体的な運用コマンド

これらが未確定でもtable分割、主キー、外部キー、RA・DEC、認証情報の保存方針は実装準備を進められる。
