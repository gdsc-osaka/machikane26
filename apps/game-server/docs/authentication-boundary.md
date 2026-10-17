# 認証・WebSocket接続仕様

更新日: 2026-10-17

対象: 後続のWeb BE・通信実装。wireの正本は `packages/protocol`。本書のidentityはサーバー内部専用。ログイン・QR交換・credential発行は未実装。

## 1. 公開URLとCookie

| 用途 | 本番 | ローカル |
|---|---|---|
| Web | `https://machi26.gdgoc-osaka.jp` | `http://localhost:3000` |
| 認証HTTP APIの予約prefix | `/api/auth/` | 同左。handlerは未実装 |
| WebSocket | `wss://machi26.gdgoc-osaka.jp/ws` | `ws://localhost:8787/ws` |
| 許可するWebのOrigin | `https://machi26.gdgoc-osaka.jp` のみ | `http://localhost:3000`、`http://127.0.0.1:3000` |

設定の正本: `src/config/connection.ts`。`APP_ENV=development` の場合のみ開発Originを許可する。未指定・未知値は本番設定。ローカルのWeb／WebSocketは同じホスト名を使用する。本番DNS・Routeは未設定。WebのWorkers／Pages配置を確認してから `/ws` をGame Serverへ振り分ける。

| Cookie | 名前 |
|---|---|
| Staff | `machikane26_staff_session` |
| Participant | `machikane26_participant_access` |

Cookie発行側は `WEB_COOKIE_NAMES`、`sessionCookieAttributes()` を使用する。共通属性: `Path=/; HttpOnly; SameSite=Lax`。本番のみ `Secure`、`Domain` 省略。期限に応じた `Max-Age`／`Expires` を追加し、削除時も名前・Pathを合わせる。

Cookie値は推測困難なtoken、D1には照合用hashのみ保存。Staff期限は10時間、Participant期限はprotocol／DB設計に従う。認証HTTP APIのOrigin／CSRF対策はWeb BE側の責務。

## 2. 認証済みidentity

型の正本: `src/auth/identity.ts` の `AuthenticatedIdentity`。

| role | 確認済み識別子・割り当て |
|---|---|
| `PARTICIPANT_WEB` | participantAccessId、sessionId、teamId、expiresAt |
| `STAFF_WEB` | staffSessionId、expiresAt。操作対象sessionは接続時に選択 |
| `AR` | clientId、assignment（sessionIdとteamIdの組、またはnull） |
| `HARDWARE` | clientId。session・teamの割り当てを持たない |

端末の `expiresAt` はmanaged_devices設計に合わせてnull。Webの `expiresAt` は認証記録のRFC 3339日時、期限ちょうどから無効。

`ConnectionAttachment.sessionId` は接続先セッションDOの識別子。Hardwareのidentityへsessionを追加しない。現行テストのURLによるDO選択は暫定実装。未割り当てAR・共有Hardwareの本番接続経路はA-3で実装する。

## 3. Web BEから通信処理への受け渡し

`WebSessionVerifier` の契約:

```ts
type WebSessionVerifier = (credential: {
  role: "PARTICIPANT_WEB" | "STAFF_WEB";
  token: string;
}) => Promise<AuthenticationResult<WebIdentity>>;
```

戻り値: 成功 `{ ok: true, identity }`、失敗 `{ ok: false, reason }`。

| reason | 意味 | 接続開始時のHTTP status |
|---|---|---|
| `UNAUTHENTICATED` | 不明・不正なtokenなど | 401 |
| `EXPIRED` | 期限切れ | 401 |
| `REVOKED` | ログアウト・再発行などで失効済み | 401 |
| `FORBIDDEN` | 必要なrole・対象への権限なし | 403 |
| `UNAVAILABLE` | 検証処理が未実装、DB障害など | 503 |

実装側はD1のStaffSession／ParticipantAccess、expiresAt、revokedAtを確認する。identityへSQL行全体・生tokenを含めない。例外は入口で503へ変換し、内部情報を返さない。

接続箇所: `src/index.ts` の `createWorker(verifyWebSession)`。通常entryは現在 `unavailableWebSessionVerifier` を使用し、正規Origin＋Cookieでも503、Cookie欠落401、Origin不一致403となる。

同一Game Server内の関数呼び出しを基本とする。別Workerに分離する場合はservice binding等でこの契約を実装する。公開headerやqueryから認証成功を受け入れない。

## 4. 接続手順とDO境界

WebのURL契約:

- Participant: `/ws?role=PARTICIPANT_WEB`。session・teamは検証済みidentityから確定。指定されたqueryとの不一致は403。
- Staff: `/ws?role=STAFF_WEB&sessionId=session-001`。session選択必須。
- `role` はCookie選択用。検証結果のrole一致が必須。両Web roleともHELLOを送らない。

現行の呼出経路（`src/` 相対）:

| 入力 | 経路 |
|---|---|
| Web接続 | `index.ts` → `worker.ts:createWorker().fetch()` → `auth/web-session.ts:authenticateWebConnection()` → 注入した `WebSessionVerifier` → `websocket/connection.ts:requestForDurableObject()` → `GAME_STATE.getByName(sessionId).fetch()` → `durable-objects/game-state.ts:GameState.fetch()` → `readWebConnection()` → `acceptWebSocket()`・`serializeAttachment()` → `sendStateSync()` |
| AR／Hardware接続 | `index.ts` → `worker.ts:fetch()` → `requestForDurableObject()` → session DOの `GameState.fetch()` → 未認証attachmentで `acceptWebSocket()` |
| AR／HardwareのHELLO | Cloudflare → `GameState.webSocketMessage()` → `protocol/transport.ts:parseMessage()` → `protocol/permissions.ts:authorizeMessage()` → `handleClientHello()` → 環境変数token照合 → `serializeAttachment()` → `initialize()`／`initializeTeam()` → `CLIENT_HELLO_RESULT`・`sendStateSync()` |
| 再同期request | Cloudflare → `GameState.webSocketMessage()` → identity期限確認 → `sendStateSync()` → `sendJson()` → `socket.send()` |
| テスト信号開始 | HTTP `POST /_test/sessions/:id/interference/start` → `worker.ts:fetch()` → flag・token確認 → DO内部fetch → `GameState.fetch()` → `triggerInterferenceTest()` → `storage.put()` → `receivesSessionEvent()` → `sendJson()` |

WebSocket確立後のmessageはDOの `webSocketMessage()` が受ける。通常の `worker.ts:fetch()` をmessageごとに再通過しない。外向きeventはDOが保持するsocketへ `socket.send()` する。

全受信はサイズ・JSON・Schema・role・対象照合を通してから処理する。全送信は `protocol/transport.ts:sendJson()` でSchemaとServer→Client方向を検証する。未知typeは `UNKNOWN_TYPE`、既知だが未実装のゲーム操作は `INVALID_STATE`。不正なrequestIdはERRORへ転載しない。STATE_SYNCはrequestIdを持たない。

運用値: `src/config/transport.ts`（64 KiB、HELLO 10秒、再接続1〜30秒）。HELLO期限はattachmentへ保存し、DO Alarmで切断する。無通信監視の方式は未確定。将来ゲーム用Alarmを追加するときはHELLO期限と同一schedulerに統合する。

内部headerは `x-machikane-web-connection`。`requestForDurableObject()` は外部値と生Cookieを削除し、検証済みcontextだけを書き込む。署名付きtokenではないため、privateなDO binding外で再利用しない。DO内部pathを外部へ公開する汎用proxyを追加しない。

保存先の区別:

- attachment: 接続のidentityと経路。`getAttachment()` で休止後に再取得する。
- DO Storage: 現在は `storage.get/put` によるsession・team・処理済みrequestの最小保存。
- D1: schemaのみ。現行の接続・信号処理では読み書きしていない。

Web期限はmessage受信時に確認し、期限切れはERROR＋close。配信選別でも期限切れを除外する。接続中のD1再照合による失効反映、無通信時の期限切れ切断、同一Cookieの重複接続整理は未実装。

## 5. テスト用identityと確認方法

単体試験: `npm test`、`npm run typecheck`。

Schema変更時: `npm run protocol:generate`。`src/protocol/generated/` は生成物としてcommitする。`npm run protocol:check` は差分を書き込まず同期を検査し、`npm test` でも実行する。型生成はtype条件を展開し、実行時検証は元のDraft 2020-12 Schema全体を使用する。Worker内で `eval`／`new Function` は使用しない。

AR／HardwareのWebSocket往復のみ: 通常Worker（8787）を起動して `npm run test:connection`。HELLO／RESULT、初回STATE_SYNC、WebSocketによるSTATE_SYNC_REQUESTED／STATE_SYNCを確認し、テスト用HTTP操作APIは呼ばない。`TEST_SIGNAL_ENABLED`・`TEST_SIGNAL_TOKEN` は不要。実端末の代わりにNodeの模擬クライアントを使用する。

疎通試験: `npm run dev:a1-test`（8788）を起動し、別processで `npm run test:a1-signal`。

A-2異常系試験: 同じWorkerに `npm run test:a2-signal`。Schema・バージョン・権限・対象の拒否、状態非更新、サイズ超過と未認証／HELLOタイムアウトの切断を確認する。

テストentry: `tests/worker-entry.ts` → `createWorker(verifyFixtureSession)`。設定: `tests/wrangler.jsonc`、状態: `.wrangler/a1-test`。fixture Cookieをidentityへ変換し、D1照合を置換する。通常entryからテストentryをimportしない。テストentryをデプロイしない。

検証範囲: Participant A/B・Staff・AR・Hardware接続、再同期request、同session配信・別session非配信、Cookie・Origin・権限境界。実Web BE・D1認証・実機演出の検証とは別。

## 6. 本番への未実装差分

| 項目 | 現行 | 後続実装 |
|---|---|---|
| Web認証 | 通常entryは503、テストentryはfixture認証 | ログイン／QR交換によるCookie発行、D1検証関数の接続 |
| AR／Hardware認証 | role共通の環境変数token、URLによる接続先DO・ARのteam指定 | D1の端末別credential・割り当て、未割り当てAR・共有Hardwareの接続経路（A-3／A-5） |
| message処理 | 全Schema検証・role／対象照合、HELLOと再同期。許可済み・未実装の操作は `INVALID_STATE` | 各ゲームhandler・phase条件（A-7／B）、接続監視方式の確定 |
| 中謎開始 | テストHTTPから `triggerInterferenceTest()` | Staffの `INTERFERENCE_START_REQUESTED` から状態更新・result・event配信（B） |
| 保存 | DOのkey/value。処理済みrequest補助関数はゲーム処理に未統合 | DO SQL transaction・二重処理防止、D1設定・入力・監査ログ（A-4／A-5） |
| 状態同期 | 停止波・座標・activeEffects等に固定値あり | 保存状態からの完全なrole別snapshot（A-6） |
| 本番公開 | URL方針のみ | Workers／Pages・DNS／Route・Cookieを実環境で結合 |

本番のゲームrequestは既存WebSocket → `webSocketMessage()` → 検証・権限確認 → application/domain（未実装）→ DO transaction／必要なD1処理 → result・event配信、の順に実装する。D1とDO Storageを単一transactionとして扱わない。
