# 認証とWebSocketの接続境界

Web BE・後続Server実装者向け。通信JSONの正本は [protocol](../../../packages/protocol/README.md)。この文書のidentityは認証後に作るServer内部の接続情報で、クライアントが送る認証成功の申告ではありません。

## URL・Cookie

| 用途 | 本番Webとの契約（未接続） | ローカル |
|---|---|---|
| Web | `https://machi26.gdgoc-osaka.jp` | `http://localhost:3000` |
| WebSocket | `wss://machi26.gdgoc-osaka.jp/ws` | `ws://localhost:8787/ws` |
| 認証HTTPの予約prefix | `/api/auth/`（handler未実装） | 同左 |

現在の公開状況は [運用手順](./cloud-deployment.md)、統合先の設定は [統合Workerの手順](../../../cloudflare/README.md) を参照。WebのCookie契約とARのdeviceToken認証は別です。独自ドメインの統合設定はルートのWranglerで定義しますが、公開確認は別途必要です。

設定の正本は `src/config/connection.ts`。`APP_ENV=development` の場合だけlocalhost／127.0.0.1の開発Originを許可し、未指定・未知値は本番Originだけを許可します。本番Cookieはhost-only、`Path=/; HttpOnly; SameSite=Lax; Secure`。ローカルのみSecureなしです。発行側は `WEB_COOKIE_NAMES`・`sessionCookieAttributes()` を使い、期限と削除時のPathを合わせます。

- Staff Cookie: `machikane26_staff_session`。期限10時間。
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

例外も入口で503へ変換し、内部情報は返しません。通常entryは現在 `unavailableWebSessionVerifier` を使うため、正規Origin＋Cookieでも503です。Cookie欠落は401、Origin不一致は403です。

## 処理の経路

1. Webは `/ws?role=PARTICIPANT_WEB`、または `/ws?role=STAFF_WEB&sessionId=...` に接続。Cookieを検証し、Participantのsession・teamはidentityから決定します。両Web roleはHELLOを送りません。
2. AR／HardwareはOrigin・Cookie・role queryなしで接続し、10秒以内の `CLIENT_HELLO` でdeviceTokenを照合します。現在はrole共通tokenとURL指定の暫定割り当てです。
3. `worker.ts` は内部DO bindingへ接続を渡します。公開headerの `x-machikane-web-connection` と生Cookieを消し、Webの場合だけ検証済み情報を付けます。公開headerで認証を迂回しません。
4. `GameState.fetch()` がsocketとattachmentを作成。端末のゲーム状態はHELLO成功後にだけ初期化します。WebSocket確立後のmessageは `GameState.webSocketMessage()` が直接受け、Worker入口を毎回通りません。
5. 受信はサイズ・JSON・Schema・role・対象を検証。送信は `sendJson()` でSchemaとServer→Client方向を検証します。未知typeはUNKNOWN_TYPE、許可済みでも未実装のゲーム操作はINVALID_STATEです。

attachmentはidentity・接続先・HELLO期限を休止後も復元するための情報、DO Storageはsession・teamの初期状態です。D1は設計・migrationのみで、現在の通信処理は読み書きしていません。

Webの期限は受信・配信時に確認します。HELLO期限はDO Alarmで切断します。D1による継続的な失効確認、無通信時のWeb期限切断、重複接続整理、共有Hardware・未割り当てARの本番経路は後続作業です。

## テストと後続実装

実行方法は [Serverテスト](./testing.md)。`tests/worker-entry.ts` はfixture Cookieをidentityへ変換し、D1検証を置き換えます。テスト用HTTP操作は同entryと `tests/game-state-fixture.ts` にだけあります。通常entryからこれらをimportしません。

本番のゲーム処理は、WebSocket → 検証・権限確認 → handler／domain → DO transaction・必要なD1処理 → result・event配信の順に実装します。D1とDO Storageを単一transactionとして扱いません。詳細は [DB設計](./database-design.md) と [TODO](./implementation-todo.md) を参照。
