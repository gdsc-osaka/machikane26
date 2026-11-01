# セッション準備・AR切替（Server 実装）

[共通仕様](../../../docs/qr-session-ar-spec.md)の7段階のうち、Server 側（[Web BE 手順書](../../../docs/session-preparation-web-be-guide.md) 1〜8）の実装メモです。Staff Web 担当が呼ぶ HTTP と、AR 班が使う管理接続の入口・照合の決まりをここに書きます。message の形は [message-catalog](../../../packages/protocol/docs/message-catalog.md) 2.4〜2.6・7 が正本です。

## 1. 構成

| 置き場所 | 役割 |
|---|---|
| `src/http/staff-login.ts` | Staff ログイン・ログアウト（共通パスワード → D1 `staff_sessions`） |
| `src/http/admin.ts` | Staff 用 HTTP（session 準備・端末登録・切替・進捗） |
| `src/storage/sessions.ts` | session 準備の D1 記録（`session_preparations` で requestId ごとに冪等） |
| `src/storage/devices.ts` | AR 端末の登録・credential 照合・D1 割当（接続許可の正本） |
| `src/domain/device-switch.ts` | 切替の判定（登録済み0〜4台の対象決定、CONNECTED / READY、古い報告の拒否） |
| `src/application/session-switch.ts` / `src/domain/game-state.ts` | 旧sessionを`FINISHED`にする冪等な状態遷移（`gameClearedAt`は設定しない） |
| `src/durable-objects/device-manager.ts` | 会場に1つの `DeviceManager` DO。管理 WebSocket `/ws/device-control`、切替操作と進捗 |
| `src/durable-objects/game-state.ts` | session終了RPC、登録端末の認証、接続通知、#34 QR発行前の`DeviceManager`照合 |

## 2. Staff 用 HTTP

すべて Staff Cookie（`machikane26_staff_session`）が必要です。POST は許可 Origin も必要です。応答は `Cache-Control: no-store`。join code・参加 URL・端末 credential（登録時の1回を除く）は返しません。

### 2.1 ログイン

```http
POST /api/auth/staff/login     { "password": "..." }
→ 200 { "expiresAt": "..." } + Set-Cookie: machikane26_staff_session=...（10時間）
→ 401 UNAUTHENTICATED / 400 INVALID_REQUEST / 403 FORBIDDEN（Origin） / 429 RATE_LIMITED（Retry-After: 60） / 503 UNAVAILABLE（hash 未設定・D1 障害）

POST /api/auth/staff/logout    → 204 + Set-Cookie（Max-Age=0。session を失効し Cookie を消す）
                               → 503 UNAVAILABLE（D1 で失効できない。Cookie は消さないので再試行できる）

GET  /api/auth/staff/session   → 200 { "expiresAt": "..." } / 401 UNAUTHENTICATED（Cookie なし・失効・期限切れ） / 503 UNAVAILABLE（D1 障害）
```

`GET /api/auth/staff/session` は Web のスタッフ画面が表示前と定期的（最大60秒）に呼び、期限切れや別端末での失効を検出する。権限の正本は Server の Cookie 検証で、画面の認証状態ではない。

このログインで Staff 用 WebSocket（`/ws?role=STAFF_WEB&sessionId=...`）にも入れます（`d1WebSessionVerifier` が D1 で照合）。

### 2.2 session の準備

```http
POST /api/admin/sessions
{ "requestId": "<uuid>" }
→ 200 { "requestId", "sessionId", "status": "PREPARED", "created": true|false }
→ 409 PUZZLE_CONFIG_MISSING（共通正解未登録） / 400 INVALID_REQUEST
```

- 共通正解は `game_puzzle_configs` の1行を事前登録する。作成APIは正解を受け取らず、この行が無ければ準備を拒否する。
- Server が sessionId を発行し、D1 に session・A〜Dを登録 → その sessionId の GameState DO を `WAITING / OBSERVATION` で初期化 → `PREPARED`。
- 同じ requestId の再送は同じ session を返す（途中で失敗していても同じ session で続きから）。二重押しでも session は増えない。
- 観測地点は open-decisions 2.1 が決まるまで `<team>-1` を仮に登録する（値は `UNSET`）。

### 2.3 AR 端末の登録

```http
POST /api/admin/devices                   { "clientId": "ipad-ar-a", "teamSlot": "A" }
→ 200 { "clientId", "teamSlot", "credential": "...", "revokedClientIds": [...] }
GET  /api/admin/devices                   → 200 { "devices": [...] }（credential なし）
POST /api/admin/devices/{clientId}/revoke → 200 { "clientId", "revoked": true }
```

- `credential` はこの応答で1回だけ返す。AR は管理接続・ゲーム接続の `CLIENT_HELLO` の `deviceToken` に入れる。
- 同じ clientId で登録し直すと credential が新しくなる（旧 credential は使えない）。同じ slot に別の端末を登録すると、前の端末は失効する（端末交換）。

### 2.4 切替

```http
POST /api/admin/device-switches
{ "requestId": "<uuid>", "targetSessionId": "...", "replaceIncomplete"?: false }
→ 202 { "requestId", "replayed", "deviceSwitch": {...} }   受付。完了ではない
→ 404 SESSION_NOT_PREPARED
→ 409 DEVICES_NOT_READY { missingTeams }（同一チーム枠の登録重複） / SWITCH_IN_PROGRESS { switchId } / CONFLICT

GET /api/admin/device-switches/current
GET /api/admin/device-switches/{switchId}
→ 200 { "deviceSwitch": { switchId, targetSessionId, current, completedAt, replacedAt, readyCount, deviceCount, devices: [...] } }
```

- 順序: 切替記録をDOに永続化 → 割当中の全旧sessionを`FINISHED`に更新してSTATE_SYNCを送信 → D1の割当（session・version・switchId）を更新 → 旧sessionのARゲーム接続をclose code `4001`で閉じる → 各端末へ`AR_SESSION_ASSIGNMENT_SET`。
- クリア前のsessionも切替時に終了する。`status`を`FINISHED`にするが、`gameClearedAt`は設定しないため、参加者Webは成功クリアと区別できる。
- 同じrequestIdの再送は同じ切替を続行する。旧session終了後に失敗しても再度終了処理を安全に実行し、D1更新・指示を再開する（sessionのstateVersionや端末assignmentVersionを重複して増やさない）。
- 切替受付時に登録済みのARだけ（0〜4台）を対象にする。未登録のチーム枠は待たず、同一チーム枠の重複登録だけを拒否する。対象は切替操作ごとに固定し、後から登録した端末を自動追加しない。
- 対象が0台なら、旧sessionの終了・接続整理が成功した後に切替完了となる。ただしゲーム開始には、同じteamのParticipant WebとARのゲーム接続が少なくとも1組必要。旧session終了に失敗した場合は未完了のまま保存し、同じ要求で再開する。
- 対象が1台以上なら、対象端末すべての接続・QR表示READYを確認して完了とする。対象端末の準備がまだ完了していない切替があるときは `SWITCH_IN_PROGRESS`。置き換えるときだけ `replaceIncomplete: true`。

`devices[]` の項目:

| 項目 | 意味 |
|---|---|
| `status` | `PENDING` / `CONNECTED` / `READY` / `FAILED`（いまの状態。履歴ではない） |
| `managementOnline` | 管理接続がつながっているか |
| `gameConnected` / `connectionVerified` | Server が新ゲーム接続を確認したか / それに加えて AR の CONNECTED も届いたか |
| `qrIssueAllowed` | #34 の `PARTICIPANT_JOIN_QR_REQUESTED` を送ってよいか |
| `latestIssue` | 最新の発行ID・期限・期限切れか（URL・code は含めない） |
| `readyIssueRequestId` / `failure` | READY を受けた発行ID / FAILED の内容 |

`deviceCount`は切替受付時の対象台数（0〜4）。`readyCount` は「いま READY の対象端末数」で、切断・期限切れ・QR の出し直しで減る。`completedAt` は初めて対象端末すべてがREADYになった時刻（履歴）。0台の場合は旧session終了などの切替処理が成功した時刻となる。ゲーム開始では現在の切替と対象sessionの一致、対象端末の割当完了、同じteamの参加者WebとARの現在のゲーム接続を確認する。全対象のREADYや `completedAt` は待たない。

## 3. 照合の決まり

- **CONNECTED**: AR の報告と、Server 自身が見たゲーム接続（D1 割当どおりの HELLO が通り、初回 STATE_SYNC を送った）の両方が、同じ switch・version でそろったとき。届く順番は問わない。
- **QR**: #34 の発行前に、対象チームの AR が登録端末なら `DeviceManager` に確認する（CONNECTED 済みの、その接続だけ）。発行したら発行ID・期限を `DeviceManager` に記録してから、その接続にだけ `PARTICIPANT_JOIN_QR_SET` を送る。共通 token の未登録端末（結合試験・運用 API）は従来どおり。
- **QRの重複発行防止**: GameStateがQR要求を直列化し、登録ARに期限内のQRがありQR失敗報告もなければ、新しいrequestIdの要求を`INVALID_STATE`で拒否する。同じrequestIdは保存済みRESULTを返す。新規発行できるのは未発行・期限切れ・ARからのQR失敗報告がある場合。別Staff画面からの同時自動発行でも、有効なQRを失効させない。
- **READY**: 現在の switch・version、検証済みの接続、最新の発行ID、Server 時刻で期限内、の全部がそろったときだけ受ける。古い発行ID・旧 version・旧 switch の報告は `INVALID_STATE`。接続確認待ちのときだけ `retryable: true`。
- **再送**: 同じ requestId・同じ中身なら保存済み RESULT を返す（いまの割当と合うときだけ。副作用は繰り返さない）。中身が違えば `CONFLICT`。拒否した報告は保存しない。
- **切断・再接続**: ゲーム接続が切れたら、その端末は CONNECTED・READY から外れる。再接続したら AR がもう一度報告する（前の READY を自動で戻さない）。
- 登録端末は自分の credential でしか入れない（共通 token では入れない）。ゲーム接続は D1 の割当と同じ session・team だけ。管理接続・ゲーム接続とも、同じ端末の新しい接続が来たら古い方を `4000` で閉じる。

## 4. 本番に入れるとき

1. D1 の migration を本番に適用する（Worker のデプロイでは自動で適用されない）。
   `npx wrangler d1 migrations apply game-server-db --remote --config ../../wrangler.jsonc`
2. Staff の共通パスワードの hash を Secret に入れる。
   [統合 Worker の運用手順](../../../cloudflare/README.md)にある非表示入力から `npm run staff:hash-password -- --stdin` へ渡し、生成した hash を `STAFF_PASSWORD_HASH` Secret に登録する。平文をコマンド引数へ渡さない。
3. デプロイ（`DeviceManager` の DO migration `v2` はデプロイ時に入る）。
4. 使用するARを `POST /api/admin/devices` で登録し、各端末に credential を入れる。ARなしで確認する場合は登録不要。

D1 に繋がらないときや migration が未適用のとき、ゲーム接続の HELLO は共通 token の経路だけ動く（登録端末は入れない）。

## 5. 残っていること

| 項目 | 担当 |
|---|---|
| Staff Web の画面（ログイン、準備・切替ボタン、CONNECTED 後の QR 自動要求、進捗・再試行表示） | Staff Web |
| AR の管理接続・切替・QR 描画・報告 | AR 班 |
| ログイン試行の回数制限 | 未定 |
| 本番の問題設定（観測地点・RA/DEC） | open-decisions 2.5 |
