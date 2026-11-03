# game-server DB設計

対象: Cloudflare Durable Objects SQLite Storage / Cloudflare D1

更新日: 2026-10-28。正解設定は全session・全team共通の `game_puzzle_configs` をD1へ一度登録し、各判定時に直接参照する。session・team別の正解登録とDO Storageへの正解コピーは行わない。旧tableからの移行は7.1節を参照。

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
| D1 | GamePuzzleConfig（全session・全team共通）、ObservationPointConfig |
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

1つのDurable Objectが1つのsessionだけを担当するため、DO内の記録では原則として `session_id` を複合主キーへ含めない。Objectの割り当てと保存済み `session_id` が一致することを初期化時に検証する。

**保存方式**: SQLite-backed Durable ObjectのKey-Value API（`ctx.storage.get` / `put` / `transaction`）を正式に採用する。DO内でSQLテーブル（`ctx.storage.sql`）へ移行することは要求しない。以下の表は各keyに保存するオブジェクトの項目定義であり、SQLのcolumnではない（TypeScriptでは `camelCase`）。D1は引き続きSQLテーブルで、migrationで管理する。

| key | 内容 | 定義 |
|---|---|---|
| `game_session_state` | sessionの実行時状態（1つ） | 3.1・`src/domain/game-state.ts` |
| `team_state:<A〜D>` | teamの実行時状態 | 3.2・`src/domain/game-state.ts` |
| `participant_progress:<A〜D>` | Participant Webが最後に送った観測・座標と正誤（再読み込み時の復元用。Participant向け `STATE_SYNC` だけに使う） | 3.4・`src/storage/participant-requests.ts` |
| `processed_request:<requestId>` | 処理済みrequest | 3.3・`src/storage/processed-requests.ts` |

- 複数のkeyを一緒に変える更新（state・team・処理済みrequest）は `ctx.storage.transaction` の中で行う。transactionの中で外部I/O（D1・fetch）を待たない。D1の読み書きはtransactionの前に済ませ、transactionの中で受付条件を確認し直してから保存する。
- 保存に成功してからresult・eventを送る。

### 3.1 game_session_state

1sessionの実行時状態。常に1行だけ保持する。

| column | type | constraint / meaning |
|---|---|---|
| `singleton_id` | INTEGER | PK、常に1 |
| `session_id` | TEXT | UNIQUE / NOT NULL |
| `status` | TEXT | `WAITING` / `ACTIVE` / `FINISHED` |
| `phase` | TEXT | NOT NULL。`OBSERVATION` / `ANALYSIS` / `INTERFERENCE` / `FINAL_TRANSMISSION` / `FINISHED` |
| `state_version` | INTEGER | NOT NULL / 0以上 |
| `stop_wave_effect_started` | INTEGER | Boolean / default 0 |
| `stop_wave_effect_started_at` | TEXT | NULL可。Server時刻 |
| `stop_wave_effect_ends_at` | TEXT | NULL可。Server時刻 |
| `interference_ends_at` | TEXT | NULL可。未知信号の警告からの制限時間の締切。干渉開始時に1回だけ確定し、再送・2回目の開始では変えない（`src/config/game.ts`、18分）。締切に達すると、Serverが `INTERFERENCE` のsessionを `FINAL_TRANSMISSION` に進める（DO Alarm、`src/storage/game-deadlines.ts`） |
| `game_cleared_at` | TEXT | NULL可。Server時刻 |
| `started_at` | TEXT | NULL可 |
| `finished_at` | TEXT | NULL可 |
| `updated_at` | TEXT | NOT NULL |

`state_version` は状態更新と同じtransactionで増やす。WebSocket送信は永続化成功後に行う。

現在の実装はkey-value保存で、`game_session_state`キーのGameSessionStateに`stopWaveEffectStartedAt`・`stopWaveEffectEndsAt`・`gameClearedAt`を保持する。開始フラグはstartedAtの有無から導出する。本節のcolumn名は保存項目の対応を表し、停止波のためにDOへSQLテーブルを追加しない。

`finalTransmissionReason` には最終送信への移行理由（`STAFF` / `TIMEOUT` / `ALL_READY`）を移行と同じ更新で保存する。`ALL_READY` は参加チームが全て座標を入力し終えたときのServerの自動遷移。未遷移・旧保存データには存在しない。時間切れで参加者画面を切り替えた際、NOVAも大謎の完了を待たずQ05へ進めるために使う。後から届くスタッフの同一操作では上書きしない。DOの既存key内の項目追加なので、D1 migrationは不要。Staffが最終送信から干渉中へ戻したとき（`PHASE_REWIND_REQUESTED`）は、`finalTransmissionReason` を消して `finalTransmissionRewoundAt` に戻した時刻を保存する。これがある間は、参加チームが全てREADYでも自動で最終送信へ進めない（READYのチームはREADYのままなので、すぐ進み直さないように）。これも既存key内の項目追加。

```sql
CHECK (phase IN (
  'OBSERVATION',
  'ANALYSIS',
  'INTERFERENCE',
  'FINAL_TRANSMISSION',
  'FINISHED'
))
```

### 3.2 team_states

session内の各teamの実行時状態。

| column | type | constraint / meaning |
|---|---|---|
| `team_id` | TEXT | PK / NOT NULL |
| `wavelength` | INTEGER | NULL可。450 / 420 / 590 / 640 nm |
| `sensitivity` | TEXT | NULL可。感度（`Low` / `Mid` / `High` / `Max`） |
| `interference_cleared` | INTEGER | Boolean / default 0 |
| `final_puzzle_unlocked` | INTEGER | Boolean / default 0 |
| `coordinates_revealed` | INTEGER | Boolean / default 0 |
| `ready` | INTEGER | Boolean / default 0 |
| `result` | TEXT | `CLEARED` / `NOT_CLEARED` / NULL |
| `updated_at` | TEXT | NOT NULL |

通常進行の大謎3 StepはARのメモリ内で管理し、DO Storageへ保存しない。Staffの強制遷移も現在状態として保存せず、処理済みrequestと監査ログに記録する。過去の指定StepをAR再接続時に返さない。正解設定はTeamStateやsession共通のDO Storageへコピーせず、D1のGamePuzzleConfigを各判定時に参照する。ARは表示用の固定RA・DECを初めから保持し、Serverは `coordinates_revealed` に対応する完了・表示解禁状態だけを通知する。D1の正解座標はParticipant Webからの入力判定に使用し、ARへ送らない。

`team_id` は `A`〜`D` に限定する。

```sql
CHECK (team_id IN ('A', 'B', 'C', 'D'))
```

### 3.3 processed_requests

WebSocket再接続時の再送を二重処理しないために使用する。ARのゲーム操作とParticipantの回答で、key・共通項目・照合規則を共通にする（`ProcessedRequestBase`）。

| 項目 | constraint / meaning |
|---|---|
| `requestId` | keyと同じ |
| `requestType` | ゲーム操作の種類、またはParticipantのmessage type |
| `fingerprint` | SHA-256。type・対象（session・team）・正規化payload・操作主体（AR端末、Participant Access等）から計算 |
| `stateVersion` | resultに付けたstateVersion |
| `processedAt` | Server時刻 |
| `response` | ゲーム操作の結果（ゲーム操作のみ） |
| `result` | 送ったRESULTのtypeとpayload（Participantの回答のみ） |

- 同じrequestId・同じrequestType・同じfingerprintなら、保存済みresultを返す（状態は変えず、eventも送り直さない）。
- 同じrequestIdで、requestTypeまたはfingerprintが違えば `CONFLICT` を返す。ゲーム操作とParticipantの回答の間で同じrequestIdを使い回した場合も同じ。
- 観測（D1が記録の正本）は、D1への保存後にDOの記録が失われた再送でも、D1の保存済みの入力と照合し、違えば `CONFLICT` にする（6.2）。
- session終了までは削除しない。

### 3.4 participant_progress

Participant Webの再読み込み・別タブで、このteamが最後に送った値を戻すための記録。Participant向け `STATE_SYNC` の `observation`・`coordinatesSubmission` になる。他teamの値や履歴の一覧は持たない。Staff・ARのsnapshotには含めない。

| 項目 | constraint / meaning |
|---|---|
| `observation` | `{ yaw, correct }` または null。最後に送った小謎の観測と正誤 |
| `coordinatesSubmission` | `{ coordinates: { ra, dec }, raCorrect, decCorrect }` または null。正解の値は持たない |

回答の処理済みrequestと同じtransactionで更新する。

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
| `created_at` | TEXT | NOT NULL |

- PK: `(session_id, team_id)`
- FK: `session_id -> game_sessions.session_id`
- CHECK: `team_id IN ('A', 'B', 'C', 'D')`

Observation、ParticipantJoinCode、ParticipantAccessはこの複合キーを参照する。共通正解のGamePuzzleConfigはsession・teamへ紐付けない。

### 4.3 observation_point_configs

観測孔ごとのAR表示・小謎用設定。

| column | type | constraint / meaning |
|---|---|---|
| `point_id` | TEXT | PK / NOT NULL |
| `material_color` | TEXT | NOT NULL |
| `correct_filter` | TEXT | NOT NULL |
| `pattern` | TEXT | NOT NULL |

このtableはARの表示切り替え用であり、ゲーム進行の最終正誤判定の正本ではない。

### 4.4 game_puzzle_configs

Serverだけが参照する全session・全team共通の正解設定。`id = 1` の1行を初期設定時に登録し、以降の小謎・中謎・座標入力の判定で同じ行を読む。sessionやteamを作成するたびに正解を登録・コピーする処理は設けない。

`correct_ra`・`correct_dec` はParticipant Webからの入力判定に使用し、ARに事前保持する表示用固定RA・DECと一致させる。座標値はARへ送信しない。RAは整数の度数0〜359°、DECは符号付き整数の度数−90〜90°とし、[#37の座標契約](https://github.com/gdsc-osaka/machikane26/pull/37)へ合わせる。旧tableの時単位RA・符号なしDECを推測変換しない。

| column | type | constraint / meaning |
|---|---|---|
| `id` | INTEGER | PK / NOT NULL / 常に1。最大1行 |
| `correct_observation_yaw` | INTEGER | NOT NULL / 0〜360°。小謎で物質が最も強く輝く正解水平角。正解Yawを中心に角度の最短距離（0°と360°を同一視）で±10°（境界含む）を許容して判定 |
| `correct_wavelength` | INTEGER | NOT NULL。450 / 420 / 590 / 640 nm |
| `correct_sensitivity` | TEXT | NOT NULL。Low / Mid / High / Max |
| `correct_ra` | INTEGER | NOT NULL / 0〜359° |
| `correct_dec` | INTEGER | NOT NULL / −90〜90° |

このtableは `STRICT` とし、角度や波長へ小数・不正な文字列を保存できないようにする。`session_id`・`team_id`・それらへの外部キーは持たない。

この共通tableは初めから度数形式の正解だけを登録するため、旧table用の`coordinate_format`列は持たない。旧座標形式の保護と移行経緯は7.1節で扱う。

旧 `team_puzzle_configs`（migration 0004 で `coordinate_format` を持つ）は判定では読まない。session作成時の書き込みを外したあと、別のmigrationで削除する。

`correct_wavelength` は中謎の4択の正解を表し、値は次の波長（単位: nm）のいずれかです。

| value | 色の目安 |
|---:|---|
| `450` | 青 |
| `420` | 紫〜青 |
| `590` | 黄〜橙 |
| `640` | 赤 |

`correct_sensitivity` は中謎の「感度」の4択の正解を表し、値は `Low`、`Mid`、`High`、`Max` のいずれかです。

現在の正解設定は全session・全team共通で `correct_observation_yaw = 210`、`correct_wavelength = 590`、`correct_sensitivity = 'High'` とする。問題設定を登録するときはこの組み合わせを使用する。選択肢のenum・CHECK制約は4択のままとし、正解1種類には狭めない。本番の `correct_ra`・`correct_dec` は別途確定し、Mock値や旧tableの値を本番正解として自動登録しない。RA・DEC確定後に全項目を含む1行をseedする。

制約:

```sql
CHECK (id = 1)
CHECK (correct_observation_yaw BETWEEN 0 AND 360)
CHECK (correct_wavelength IN (450, 420, 590, 640))
CHECK (correct_sensitivity IN ('Low', 'Mid', 'High', 'Max'))
CHECK (correct_ra BETWEEN 0 AND 359)
CHECK (correct_dec BETWEEN -90 AND 90)
```

- 取得は `SELECT ... FROM game_puzzle_configs WHERE id = 1` とし、session・teamを検索条件へ渡さない。
- 共通設定の未登録・D1参照失敗は設定エラーとして扱い、正解を捏造したり旧table・クライアント値で判定したりしない。
- 公演中は正解を変更しない。更新すると、進行中のsessionも次回の新しい要求から変更後の正解で判定する。処理済み要求の再送は保存済みRESULTを返し、再判定しない。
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
| `yaw` | INTEGER | 0〜360。入力された水平角（migration `0002` で追加。正誤に関係なく保存する） |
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
- `INTERFERENCE_STARTED`、`INTERFERENCE_CLEARED`、`INTERFERENCE_COMPLETED`、`INTERFERENCE_ALL_TEAMS_COMPLETED`、`FINAL_PUZZLE_UNLOCKED`、`FINAL_PUZZLE_COMPLETION_CONFIRMED`、`FINAL_PUZZLE_STEP_SET`、`TEAM_READY`、`STOP_WAVE_EFFECT_STARTED`、`GAME_CLEARED`など重要な確定event。

保存しないもの:

- resultを表す独立行
- `STATE_SYNC`
- ping/pong
- 単なる接続・再接続
- credential、Cookie、join code、正解座標、正解設定

GameEventへの書き込み失敗で、Durable Object Storageへ確定済みのゲーム進行を巻き戻さない。失敗はWorkersの構造化ログへ記録する。

現在の書き込み（`src/storage/audit-log.ts`）: Participantの回答（観測・中謎・座標）の結果を `REQUEST`（`APPLIED` / `INCORRECT` / `REJECTED`）として、`TEAM_READY`・`INTERFERENCE_CLEARED` を `EVENT` として記録する。payloadは `{ correct }` などの要約だけで、入力値（正解と同じ値になりうる）や正解は書かない。Staffの干渉開始・Step指定・中謎強制突破・READY強制指定と、operatorの同等の救済操作は`application/game-action-audit.ts`でREQUEST / EVENTを組み立て、同じ保存関数を使う。Staffの再送もREQUESTのNOOPとして記録し、eventは再配信しない。ARのゲーム操作の監査追加は後続範囲。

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
| `redeemed_access_id` | TEXT | NULL可。交換に成功した要求が発行したAccessのID（migration `0005`）。同じミリ秒の同時交換でも、このIDを書いた要求だけが旧Accessの失効と新Accessの発行を行う |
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
- migration 0003 で次を追加した（[セッション切替](./session-switch.md)）。
  - `team_slot`: ARの固定担当A〜D。session切替では変えない。失効していないARで一意。
  - `assignment_version`: 割当世代。新しい割当でだけ1増える（切替の再開では増やさない）。
  - `assignment_switch_id`: その割当を書いた切替の `switchId`。

### 4.9.1 session_preparations

Staffの `POST /api/admin/sessions` の進み具合（migration 0003）。D1とGameState DOは1つのtransactionにならないため、同じrequestIdの再送で同じsessionを続きから準備する。

| column | type | constraint / meaning |
|---|---|---|
| `request_id` | TEXT | PK / NOT NULL。Staffの要求ID |
| `request_hash` | TEXT | NOT NULL。同じrequestIdで中身が違えばCONFLICT |
| `session_id` | TEXT | UNIQUE / FK / NOT NULL |
| `status` | TEXT | `CREATING`（D1登録済み）/ `PREPARED`（DO初期化済み） |
| `created_at` / `updated_at` | TEXT | NOT NULL |

### 4.10 staff_sessions

Staff WebへログインしたブラウザごとのServer側セッション。

| column | type | constraint / meaning |
|---|---|---|
| `staff_session_id` | TEXT | PK / NOT NULL |
| `session_token_hash` | TEXT | UNIQUE / NOT NULL |
| `issued_at` | TEXT | NOT NULL |
| `expires_at` | TEXT | NOT NULL。発行10時間後 |
| `revoked_at` | TEXT | NULL可 |

Staff共通credentialのpassword hashはCloudflare Secretに置き、D1へ保存しない。形式は `pbkdf2-sha256$<iterations>$<salt base64url>$<hash base64url>` とし、`npm run staff:hash-password` で生成する。credentialの緊急交換時はSecretを更新し、既存のStaffSessionをすべてrevokeする。

## 5. 主な関係

```text
game_sessions 1 ── N session_teams
session_teams 1 ── N observations
session_teams 1 ── N participant_join_codes
session_teams 1 ── N participant_accesses
game_sessions 1 ── N game_events
observation_point_configs 1 ── N observations

game_puzzle_configs：全session・全teamが参照する1行。session_teamsとのFKなし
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

小謎の正誤判定には `game_puzzle_configs.correct_observation_yaw` を使用し、角度の最短距離（0°と360°を同一視）で±10°（境界含む）を許容して判定する。中謎・座標入力も同じ共通行の波長・感度・RA・DECをそれぞれ読む。domainへはrepositoryで取得した正解設定を渡し、domainからD1を直接呼ばない。D1の読込中にphase・team状態が変わり得るため、読込後にも現在の受付条件を確認する。

### 6.3 大謎完了とStaff強制遷移

通常の3 StepはAR内で正誤判定・進行し、各スキャンをServerへ送信しない。ARはStep 3の演出準備ができた時点で `FINAL_PUZZLE_COMPLETED` を1回送る。

1. ServerはDO Storageの `final_puzzle_unlocked` を確認する。
2. `coordinates_revealed`をtrueにし、stateVersion、processed requestと同じDO Storage transactionで更新する。同じrequestIdの再送では二重更新しない。
3. 永続化成功後、`FINAL_PUZZLE_COMPLETED_RESULT` の `accepted: true` を送信元ARへ返す。ARは保持済みの固定RA・DECを表示する。座標値は返さない。
4. 該当teamのParticipant WebとStaff Webへ `FINAL_PUZZLE_COMPLETION_CONFIRMED` を送る。

Staffが `FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED` を送った場合は、対象teamに割り当てられたARが認証済み・接続中であることを確認する。未接続なら `INVALID_STATE` を返し、座標公開などのゲーム状態を変更しない。接続後にStaffが新しいrequestIdで再操作する。

指定値は完了済みStep数で、1 / 2 / 3は35% / 65% / 100%を意味する。処理済みrequestを永続化した後に、元requestIdを `overrideRequestId` として付けた `FINAL_PUZZLE_STEP_SET` を対象ARへ一度送る。強制指示をTeamStateや `STATE_SYNC` へ保存しない。同じrequestIdの再送は保存済みresultだけを返し、ARへの指示を再送しない。

Step 3を指定した場合は、同じtransactionで `coordinates_revealed` もtrueにする。永続化成功後にARへ `FINAL_PUZZLE_STEP_SET` の `step: 3` を送り、保持済みの固定座標の表示を解禁する。座標値は送らず、Participant WebとStaff Webへ `FINAL_PUZZLE_COMPLETION_CONFIRMED` を送る。`coordinates_revealed` がすでにtrueなら完了状態を巻き戻す強制遷移は許可しない。

Staff向けresultはServerが指示を送る処理を受理した結果であり、ARの表示完了を保証しない。接続確認後の切断で指示を取り逃した場合は、再接続後にStaffが表示を確認して再操作する。Step 3の完了をServerが受理済みなら、ARは再接続時の `STATE_SYNC` の `coordinatesRevealed` から完了・表示解禁状態を復元し、AR内の固定座標を表示する。

大謎3 Stepのfilter・角度の正解設定、通常の途中Step、全team・全session共通の星座演出データはARアプリ側に置き、D1・DO Storageには保存しない。

### 6.4 最終送信

- `FINAL_TRANSMISSION_REQUESTED` ではDOのphaseだけを `FINAL_TRANSMISSION` へ変更し、Participant Webを停止波ボタン表示画面へ遷移させる。AR・Hardwareの全体演出はまだ開始しない。
- Participant Webの停止波ボタン押下はWeb内だけの演出とし、Server・DO Storage・D1へ送信または保存しない。
- `STOP_WAVE_EFFECT_REQUESTED` ではParticipant Webの押下状態を条件にせず、session全体の `stop_wave_effect_started`、`stop_wave_effect_started_at`、`stop_wave_effect_ends_at` を同時に保存する。
- `stop_wave_effect_started` の保存後、保存済みの `stop_wave_effect_ends_at` を時刻にしてDurable Object Alarmを予約する。DOが休止してもAlarmからクリア確定処理を再開できるようにする。
- 実装では開始時刻・終了時刻・処理済みrequest・Alarm予約を同一transactionで保存する。既存HELLO Alarmが早い場合はそちらを維持し、その実行後に保存済み停止波期限を再予約する。
- Alarm予約が失敗・中断しても復旧できるよう、`stop_wave_effect_started == true` かつ `game_cleared_at == null` の状態を検出した場合は、単純なno-opにしない。
- 保存済みの `stop_wave_effect_ends_at` が未来なら同じ時刻でAlarmを再予約し、すでに過ぎていればその場でクリア確定処理を実行する。再予約時も `stop_wave_effect_started_at` と `stop_wave_effect_ends_at` は変更しない。
- 同じrequestの再送時やDOが次に処理を受けたときにも、この復旧確認を行う。ただし `STOP_WAVE_EFFECT_STARTED` の再送や、AR・Hardwareの開始演出の再実行は行わない。
- WebSocket eventはDO Storageへの永続化成功後に送る。
- Alarmでは保存済みの終了時刻と `game_cleared_at` を再確認し、未確定の場合だけ `game_cleared_at` を保存して `GAME_CLEARED` を送る。各Webから完了通知は集めず、Alarmが複数回実行されても二重確定しない。
- readyに関係なく全teamをCLEAREDとして終了時に同時保存する。readyは各teamの座標正解の進捗として維持し、結果によるクリア画面・後日談の区別は行わない。game_cleared_atは元のendsAt、phaseはFINISHEDにし、statusはACTIVEを維持する。正式session終了は次枠切替時の別処理とする。

### 6.5 session終了

- DOのGameSessionState.statusを `FINISHED` にする。通常のゲームクリアではphaseだけが先にFINISHEDになっている。
- 未確定teamの `result` を必要に応じて `NOT_CLEARED` にする。
- Participant Accessは削除せず、後日談期限まで読み取りに使用する。
- processed requestはsession終了までは保持する。削除時期は運用開始前に決める。

### 6.6 session作成と共通正解

- session作成APIはsession・A〜Dのteamと初期進行状態を作る。A〜Dの正解値をrequestへ含めない。
- 共通正解はsession初期化時にDO Storageへコピーせず、新しい入力を採点するときにD1を参照する。
- session準備を完了とする前に共通設定が登録済みであることを確認し、未設定のまま運用を開始しない。
- session削除・チームリセットで共通正解を削除・初期化しない。

## 7. migrationとseed

- D1のschema変更は番号付きmigration SQLで管理する。
- SessionTeam、ObservationPointConfig、GamePuzzleConfigなどの初期値は再実行可能なseedにする。GamePuzzleConfigのseedはsession非依存で初期設定時に行い、同じ `id = 1` の行を対象にする。再実行で運用中の値を意図せず上書きしない。
- 問題の正解設定を本番ログへ出さない。
- productionとdevelopmentで別のD1 databaseとCloudflare Secretを使用する。
- Durable Object SQLite schemaの初期化はD1 migrationと分けて管理する。

### 7.1 共通正解テーブルへの移行

今回の追加migrationは [0006_create_shared_game_puzzle_configs.sql](../migrations/0006_create_shared_game_puzzle_configs.sql)。関連PRで使用中の0001〜0005と採番が重ならないようにする。既存の `0000_create_initial_schema.sql` や適用済みmigrationは書き換えない。

旧`team_puzzle_configs`にはmigration `0004`で`coordinate_format`（`degrees` / `legacy`）が追加され、既存座標は`legacy`として自動変換せず保持される。旧tableを読んでいた間は`legacy`の座標を度数として判定しなかった。旧tableの`correct_observation_yaw`はNULL可だが、新しい共通tableでは全正解項目を必須とする。旧tableの度数形式への移行経緯は[0004時点の座標形式の移行](../../../docs/coordinate-degrees-transition.md)を参照し、共通正解への切替後のsession作成は6.6節に従う。

1. migrationで `game_puzzle_configs` を作成する。session・team別に異なる値や旧座標形式が残り得るため、旧 `team_puzzle_configs` から正解を自動選択・コピーしない。本番値が未確定のため、このmigrationに正解seedは含めない。
2. 初期設定時に本番正解を1行登録し、ARの事前保持座標と一致することを確認する。
3. #26由来の判定repositoryを共通行の取得へ切り替える（#41）。#34由来のsession作成APIのチーム別正解入力・INSERTは、その統合後に別PRで削除する。生成されるsessionやDOに正解を複製しない。座標のvalidatorは度数契約を維持する。
4. 新旧コードの互換性のため、このmigrationでは旧tableと既存データを残す。参照切替後は新tableだけを正本とし、旧tableとの二重書込・判定時のfallbackは実装しない。旧tableの削除は全参照の切替確認後に別の追加migrationで行う。

切替の状況:

- 参加者の判定（小謎・中謎・座標。`src/storage/puzzle.ts` の `findGamePuzzleConfig`）は `game_puzzle_configs WHERE id = 1` だけを読む。旧tableへのfallbackはしない。共通行が未登録なら設定エラー（`INTERNAL_ERROR`、再送しても通らない）。開発用の登録（`npm run dev:join-codes`）も共通行を登録する。
- session作成API（#34 由来）からのA〜Dの正解入力と、旧tableへのINSERTの削除は、#34 側の作業として残る。
- 本番D1へのmigration適用と、本番の正解1行の登録は行っていない。

## 8. DB実装前に残る項目

以下はprotocol確定後に型とCHECK制約へ反映する。

- `color`、`pattern`のenum
- session/team/point等のID形式と最大長
- 停止波演出の具体的な長さ。`stop_wave_effect_ends_at` は開始時にこの値から計算する
- processed requestとGameEventの削除・保持期間
- Staff Sessionを一括revokeする具体的な運用コマンド

これらが未確定でもtable分割、主キー、外部キー、RA・DEC、認証情報、DO StorageとD1の責務分担は実装準備を進められる。migration SQLの存在と、各環境への適用・本番正解のseed完了は区別する。
