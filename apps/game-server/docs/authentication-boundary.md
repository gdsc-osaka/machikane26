# 認証とWebSocketの接続境界

Web BE・後続Server実装者向け。通信JSONの正本は [protocol](../../../packages/protocol/README.md)。この文書のidentityは認証後に作るServer内部の接続情報で、クライアントが送る認証成功の申告ではありません。

## URL・Cookie

| 用途 | 本番Webとの契約 | ローカル |
|---|---|---|
| Web | `https://machi26.gdgoc-osaka.jp` | `http://localhost:3000` |
| WebSocket | `wss://machi26.gdgoc-osaka.jp/ws` | `ws://localhost:8787/ws` |
| 認証HTTPの予約prefix | `/api/auth/`。実装済みは参加登録 `POST /api/auth/participant/join`（再登録QRの発行はStaff用 `POST /api/admin/sessions/{sessionId}/teams/{teamId}/participant-rescue`）と Staff ログイン `POST /api/auth/staff/login`・`/logout`・状態確認 `GET /api/auth/staff/session` | 同左（`next dev` は `/api/auth/participant/*`・`/api/auth/staff/*`・`/api/admin/*` を中継） |
| AR 管理接続 | `wss://machi26.gdgoc-osaka.jp/ws/device-control` | `ws://localhost:8787/ws/device-control` |

現在の公開状況は [運用手順](./cloud-deployment.md)、統合先の設定は [統合Workerの手順](../../../cloudflare/README.md) を参照。WebのCookie契約とARのdeviceToken認証は別です。独自ドメインの統合設定はルートのWranglerで定義しますが、公開確認は別途必要です。

設定の正本は `src/config/connection.ts`。`APP_ENV=development` の場合だけlocalhost／127.0.0.1の開発Originを許可し、未指定・未知値は本番Originだけを許可します。本番Cookieはhost-only、`Path=/; HttpOnly; SameSite=Lax; Secure`。ローカルのみSecureなしです。発行側は `WEB_COOKIE_NAMES`・`sessionCookieAttributes()` を使い、期限と削除時のPathを合わせます。

- Staff Cookie: `machikane26_staff_session`。期限10時間。共通パスワードを Secret `STAFF_PASSWORD_HASH`（PBKDF2）で照合し、D1 `staff_sessions` に hash を保存（[session-switch.md](./session-switch.md) 2.1）。
- Participant Cookie: `machikane26_participant_access`。期限はprotocol／DB設計に従う。
- Cookieは推測困難なtoken、D1には照合用hashを保存。発行・失効・Origin／CSRF対策はWeb BEの責務。

## identityと検証関数

`src/auth/identity.ts` の `AuthenticatedIdentity` が共通型です。

| role | 確認済み情報 |
|---|---|
| PARTICIPANT_WEB | participantAccessId、sessionId、teamId、expiresAt |
| STAFF_WEB | staffSessionId、expiresAt。対象sessionは接続時に選択 |
| AR | clientId、assignment（sessionId・teamIdの組、またはnull）、expiresAtはnull |
| HARDWARE | clientId、expiresAtはnull。session・team割り当ては持たない |

Web BEは `WebSessionVerifier` を実装し、`src/index.ts` の `createWorker(verifyWebSession)` に渡します。

```ts
type WebSessionVerifier = (credential: { role: WebRole; token: string })
  => Promise<AuthenticationResult<WebIdentity>>;
```

成功は `{ ok: true, identity }`、失敗は `{ ok: false, reason }`。D1のStaffSession／ParticipantAccessでhash・期限・失効を検証し、生tokenやSQL行全体をidentityに入れません。

| reason | 接続開始時のHTTP status |
|---|---|
| UNAUTHENTICATED / EXPIRED / REVOKED | 401 |
| FORBIDDEN | 403 |
| UNAVAILABLE（未接続・DB障害） | 503 |

例外も入口で503へ変換し、内部情報は返しません。通常entryは `d1WebSessionVerifier`（`src/auth/d1-web-session.ts`）を使います。Participant CookieはD1の `participant_accesses`、Staff CookieはD1の `staff_sessions` でhash・期限・失効を照合します。Cookie欠落は401、Origin不一致は403です。

## 参加登録（QR join code → Participant Cookie）

`src/http/participant-join.ts`。統合Workerでは `cloudflare/router.ts` がこのパスだけをGame Serverへ回します（`/api/auth/` のほかのパスはNext.jsへ行きます）。

```http
POST /api/auth/participant/join
Content-Type: application/json

{ "joinCode": "..." }
```

| 応答 | 意味 |
|---|---|
| `200 { sessionId, teamId }` ＋ `Set-Cookie: machikane26_participant_access=...` | 交換できた。Cookieの期限は `game_sessions.after_story_available_until` |
| `401 { error: "UNAUTHENTICATED" | "REVOKED" | "EXPIRED" }` | 存在しない・失効済み・発行から25分を過ぎたcode |
| `409 { error: "ALREADY_REDEEMED" }` | 使用済みのcode |
| `400 INVALID_REQUEST` / `403 FORBIDDEN` / `503 UNAVAILABLE` | body不正 / 許可外のOrigin / D1障害 |

- join codeの使用済み化、同じteamの旧Accessの失効、新Accessの発行を1つのD1 batch（transaction）で行います。1つのsession・teamで有効なAccessは常に1つです。
- 交換に成功したら、Workerはsessionのdurable objectのRPC `closeRevokedParticipantSockets` を呼び、旧Accessでつながっている接続をclose code `4001` で閉じます。旧端末は再接続しても401になります。
- 生のjoin code・Cookie tokenは保存せず、ログにも出しません。D1にはSHA-256 hashだけを置きます。
- join codeは、Staff Webの `PARTICIPANT_JOIN_QR_REQUESTED`（message-catalog 7）でServerが発行し、そのteamのARへ参加URL（`<webOrigin>/join?code=...`）を `PARTICIPANT_JOIN_QR_SET` で送ります（`src/storage/participant-access.ts` の `issueJoinCode`）。同じteamの未使用のcodeは同じbatchで失効させます。対象teamのARが未接続なら発行しません。`webOrigin` は本番 `https://machi26.gdgoc-osaka.jp`、開発は `http://localhost:3000`（`DEV_ALLOWED_ORIGINS` があればその先頭）です。Staff Webのボタンは未実装のため、ローカルでは `npm run dev:join-codes` でも発行できます（[Serverテスト](./testing.md)）。

## 参加者端末の再登録（救済QR）

`src/http/admin.ts` の `issueParticipantRescue`。参加者Cookieを失った参加者（シークレットモードのウィンドウを閉じた・端末を替えたなど）のために、Staffが同じteamの参加登録をやり直させる。ARのQRは1回しか使えず、ゲーム開始後は発行し直せないので、その代わりになる。

```http
POST /api/admin/sessions/{sessionId}/teams/{teamId}/participant-rescue   (Staff Cookie・許可Origin)
```

| 応答 | 意味 |
|---|---|
| `200 { sessionId, teamId, joinUrl, expiresAt }` | 発行できた。Staff Webが `joinUrl` をQRにして画面に出す |
| `404 { error: "SESSION_NOT_FOUND" }` | 準備されていないsession |
| `409 { error: "SESSION_FINISHED" }` | 終了したsession |
| `409 { error: "TEAM_NOT_JOINED" }` | このsessionで一度も参加登録していないteam。最初の登録はARのQRで行う |
| `400` / `401` / `403` / `503` | パス不正 / Staff Cookieなし・失効 / Origin不一致・Staff以外 / 障害 |

- join codeは通常のQRと同じ `issueJoinCode` で発行する（teamの未使用codeは同じbatchで失効）。期限は5分（`RESCUE_JOIN_CODE_LIFETIME_MS`）。交換は通常の `POST /api/auth/participant/join` で、旧Accessの失効と旧端末の `4001` での切断も同じ。
- **生のjoin URLをStaffへ返すのはこのAPIだけ**。ARには送らない（プレイ中のAR画面を25分間ふさがないため）。生のcodeはServerに保存せず、ログ・監査にも出さない。押すたびに新しいcodeを発行する。
- D1 `game_events` に `PARTICIPANT_RESCUE_QR_ISSUED`（teamIdと期限だけ）を残す。

## 参加登録の確認

`src/http/participant-session.ts`。ブラウザはWebSocketの401を読めないため、Participant Webはつながらないときにこれで「この端末の参加登録が無い・失効した」のかを確かめる。統合Workerでは `cloudflare/router.ts` がGame Serverへ回す。

```http
GET /api/auth/participant/session   (Participant Cookie)
```

| 応答 | 意味 |
|---|---|
| `200 { sessionId, teamId }` | 登録は有効 |
| `401 { error: "UNAUTHENTICATED" | "REVOKED" | "EXPIRED" }` | Cookieが無い・失効・期限切れ |
| `503 { error: "UNAVAILABLE" }` | D1障害 |

Cookieの持ち主が知っている値だけを返す読み取り専用のHTTPで、CORSを付けないため他サイトからは読めない。

## 後日談（認証の対象外）

後日談（`/after-story` 以下）は参加者Cookieで守らない公開ページで、URLを知っている人なら誰でも閲覧期限（2026年12月31日末）まで読める。統合Worker（`cloudflare/router.ts`）は期限だけを見て、期限後は `410` を返す。Game Serverに後日談専用の認証HTTPはない（旧 `GET /api/auth/participant/after-story` は廃止）。Participant Cookieの期限（`game_sessions.after_story_available_until`）は残るが、後日談の閲覧可否には使わない。詳細は [Webの後日談の閲覧条件](../../web/docs/after-story-access.md)。

## 重複接続

同じParticipant Cookie（同じ `participantAccessId`）で新しいWebSocketが接続したとき、またはQRの再登録で同じteamのAccessが発行し直されたときは、古い接続を閉じます（protocol-design 3.2）。同じCookieの新しい接続に置き換えたときは `4000`、QRの再登録で旧Accessを失効させたときは `4001` です。Participant Webはどちらでも自動で再接続せず、`4000` では「この画面で続ける」を選んだときだけ、`4001` ではスタッフへの声かけ（再登録QR）を案内します。

## 開発用Origin

`APP_ENV=development` のときだけ、`DEV_ALLOWED_ORIGINS`（カンマ区切り。例: `http://192.168.0.10:3000`）を許可Originに追加します。スマホ実機から試すときに `.dev.vars` へ書きます。本番では無視します。

## 処理の経路

1. Webは `/ws?role=PARTICIPANT_WEB`、または `/ws?role=STAFF_WEB&sessionId=...` に接続。Cookieを検証し、Participantのsession・teamはidentityから決定します。両Web roleはHELLOを送りません。
2. AR／HardwareはOrigin・Cookie・role queryなしで接続し、10秒以内の `CLIENT_HELLO` でdeviceTokenを照合します。現在はrole共通tokenとURL指定の暫定割り当てです。
3. `worker.ts` は内部DO bindingへ接続を渡します。公開headerの `x-machikane-web-connection` と生Cookieを消し、Webの場合だけ検証済み情報を付けます。公開headerで認証を迂回しません。
4. `GameState.fetch()` がsocketとattachmentを作成。端末のゲーム状態はHELLO成功後にだけ初期化します。WebSocket確立後のmessageは `GameState.webSocketMessage()` が直接受け、Worker入口を毎回通りません。
5. 受信はサイズ・JSON・Schema・role・対象を検証。送信は `sendJson()` でSchemaとServer→Client方向を検証します。未知typeはUNKNOWN_TYPE、許可済みでも未実装のゲーム操作（Staff操作・AR通知）はINVALID_STATEです。

attachmentはidentity・接続先・HELLO期限を休止後も復元するための情報、DO Storageはsession・teamの初期状態です。D1は参加登録・Participant Cookieの照合・Observationの保存・中謎と座標の正解設定の参照に使います。

Webの期限は受信・配信時に確認します。HELLO期限はDO Alarmで切断します。接続後のD1による継続的な失効確認、無通信時のWeb期限切断、共有Hardware・未割り当てARの本番経路は後続作業です。

## テストと後続実装

実行方法は [Serverテスト](./testing.md)。`tests/worker-entry.ts` はfixture Cookieをidentityへ変換し、D1検証を置き換えます。テスト用HTTP操作は同entryと `tests/game-state-fixture.ts` にだけあります。通常entryからこれらをimportしません。

本番のゲーム処理は、WebSocket → 検証・権限確認 → handler／domain → DO transaction・必要なD1処理 → result・event配信の順に実装します。D1とDO Storageを単一transactionとして扱いません。詳細は [DB設計](./database-design.md) と [TODO](./implementation-todo.md) を参照。
