# Serverの起動・回帰試験

Server担当向け。AR担当の実装・実機確認は [AR接続ガイド](./real-ar-integration.md) を使います。Nodeの模擬クライアントの成功は、実AR結合の合格ではありません。

以下は依存関係をインストール済みの `apps/game-server` で実行します。

## 通常Server

### ブラウザからNOVAをローカル確認する

手動確認には、故障注入用の継承クラスを使う `tests/wrangler.jsonc` ではなく、通常entryの `wrangler.local.jsonc` を使います。D1とDurable Objectsはローカル専用です。

```powershell
# apps/game-server
npm run db:local
npm run dev:local
```

別ターミナルでリポジトリのルートから次を実行します。

```powershell
$env:NEXT_PUBLIC_GAME_SERVER_WS_URL='ws://localhost:8792/ws'
npm run dev --workspace @machikane26/web -- --port 3010
```

`http://localhost:3010/staff` へパスワード `local-staff-password` でログインし、「次のセッションを準備」→「このセッションへ切り替える」を行います。AR端末が未登録でも切り替え可能です。同じブラウザでNOVA操作・上映画面を開き、上映画面の音声を有効にして再生します。

初回のみ `.dev.vars.example` を `.dev.vars` へコピーし、`npm run dev` で起動します。URLは起動ログで確認してください（標準8787）。`.dev.vars` はGit対象外でローカル専用です。

通常entryはHELLO・再同期に加え、設定済みの場合だけ `/api/ops/ar-integration/` の限定運営APIを受け付けます。standaloneの `.dev.vars.example` にoperator credentialは含めていません。統合Workerの運営APIとOpenNext経路はリポジトリルートのCloudflare手順を使って検証します。Participant Webの参加登録・Cookie照合・観測・中謎・座標入力も扱います。Staffの本番認証は未接続です。

### ローカルでQRの参加コードを発行する

```powershell
npm run dev:join-codes                                   # session "local-session"、チームA〜D
npm run dev:join-codes -- --session s2 --teams A,B --web-origin http://192.168.0.10:3000
```

ローカルD1にmigrationを適用し、回・チーム・正解設定（Mockの小謎210°／590 nm／High／RA 12・DEC 35）・観測地点（`A-1`〜`D-1`）を登録して、チームごとの `/join?code=...` を表示します。発行し直すと、そのチームの未使用のcodeは失効します。常に `--local` で動き、本番D1へは書きません。

Participant Webから試すときは `apps/web/.env.local` に `NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://localhost:8787/ws` を書いて `next dev` を起動し、表示されたURLを開きます。

## 単体試験・型・Schema同期

```powershell
npm test
npm run typecheck
```

`npm test` はSchema生成物の同期、認証・role／session／team検証、DOのHELLO・状態同期・期限・保存失敗、座標を送らない契約、文書のJSON例を検証します。

停止波については、readyに関係なく全teamがCLEAREDになること、ready自体を変更しないこと、同時要求・再送・設定変更後も同じ時刻を返すこと、保存・Alarm失敗のrollback、HELLO期限との共存、開始前／演出中／終了後のSTATE_SYNC、終了時のphase／status／team結果、GAME_CLEAREDの配信先と二重実行防止を確認します。

D1を使う単体試験は、`node:sqlite` にmigrationをすべて適用したものをD1の代わりにします（`tests/support/fake-d1.cjs`）。`tests/participant-access.test.cjs` は同じQRの同時交換（同じミリ秒）、`tests/participant-requests.test.cjs` は参加者の回答のユースケース（終了後の拒否、D1の保存済みの入力との照合、再送とCONFLICT、正解後のロック、監査ログに入力・正解を書かないこと、最後の送信の保存）を検証します。

Schemaを変更した場合は `npm run protocol:generate` を実行し、`src/protocol/generated/` もcommitします。`npm run protocol:check` は書き込まず同期を検査します。型とvalidatorを手で編集しません。

## 実WebSocketの回帰試験

PR #37の負のDECを**参加者Webのブラウザ入力から**送る追加試験は、[Web班向け座標結合テスト手順](../../web/docs/coordinate-integration-test.md)を参照。`test:websocket`とは別の`test:coordinates`で実行する。

ターミナル1:

```powershell
npm run dev:test
```

ターミナル2:

```powershell
npm run test:websocket
```

固定のローカル接続先は `http://127.0.0.1:8788`。状態は `.wrangler/integration-tests` に保存し、各実行は別の試験sessionを使います。本番URLを渡す設定はありません。試験終了後はターミナル1をCtrl+Cで停止します。

- `tests/websocket-integration.mjs`: Participant A/B・Staff・AR・Hardware、HELLOのrequestId、初回同期・再同期、同sessionへの配信・別sessionへの非配信。最終送信→停止波の予約・再送→通信しない状態でのworkerd Alarm終了→保存済み結果のSTATE_SYNCも確認する。初期設定では停止波の開始猶予2秒＋演出15秒を待つ。
- `tests/websocket-errors.mjs`: 不正JSON・Schema・version・role・対象の拒否、状態非更新、サイズ超過・未認証・HELLO期限による切断。
- `tests/participant-integration.mjs`: ローカルD1を使うParticipant Webの通信。QR参加登録（Origin・未知・使用済み）、観測の保存と全チームへの共有、中謎の不正解・正解・正解後の拒否とARへの `INTERFERENCE_CLEARED`、座標の未公開時の拒否・片側だけ正解・正解で `TEAM_READY`、同じrequestIdの再送・`CONFLICT`、同じCookieの重複接続（4000）、QRの再登録で旧Accessの接続が閉じて再接続が401になること、Staffの `PARTICIPANT_JOIN_QR_REQUESTED` でteamのARだけに参加URLが届き、そのcodeで参加登録できること（新しいQRで古いQRが失効、AR未接続のteamは `INVALID_STATE`）、引き換えたAccessの初回接続だけでARへ `PARTICIPANT_JOINED` が届き再接続では届かないこと、別sessionでも共通正解が使われること。
- `tests/staff-login-integration.mjs`: Staffログイン（誤入力401）、`GET /api/auth/staff/session` の未ログイン401・有効時の `expiresAt`・`no-store`、そのCookieでのStaff WebSocket接続、ログアウト後のsession 401、開いていたWebSocketの1008切断と再接続の401。
- `tests/device-switch-integration.mjs`: セッション準備・AR切替（[session-switch.md](./session-switch.md)）。Staffログイン、session準備の冪等・CONFLICT、AR 4台の登録と管理接続、切替指示、登録端末のゲーム接続（別teamは拒否）、CONNECTED前のQR拒否、CONNECTED → #34のQR → READY で 4/4、そのQRで参加した参加者Webの初回接続でteamのARだけに `PARTICIPANT_JOINED` が届き、端末が `JOINED`（参加済み）になって後からのQR失敗報告でも失敗表示に戻らないこと、QRの出し直しで古いREADYが戻らないこと、切断で数から外れること、次の切替で旧ゲーム接続が4001で閉じ旧報告を拒否すること、管理接続の再接続で最新割当が届くこと。Staffのパスワードは `local-staff-password`（`tests/wrangler.jsonc`）。
- `tests/start-connected-team-integration.mjs`: 実workerdと独立したローカルD1を使い、ARのみ・異なるチームのWebとARでは開始を拒否し、同じチームのWebとARが接続したとき4台中1台のREADYで開始し、参加WebがACTIVEのSTATE_SYNCを受けることを検証する。下記の専用ポートと新しい保存先で実行する。
- `tests/step-override-integration.mjs`: Staff WSと実CLIによるStep指定、保存済み拒否・成功の再送、payload変更CONFLICT、完了後の巻き戻し拒否、対象限定配信・再接続。
- `tests/staff-rescue-integration.mjs`: AR未接続の中謎強制突破、Web解放、接続ARの同期、実CLI、遅いAR表示完了の重複排除、最後のteamのHardware減光。
- `tests/staff-login-integration.mjs`: D1のStaff Cookieでログインし、接続済みWebSocketの失効と再接続拒否を確認。
- `tests/support/websocket-client.mjs`: 接続・受信待機と全返信のSchema検証を共通化。
- `tests/hardware-stop-wave-integration.mjs`: 専用ポート8792のWorkerで音PC・LEDの2接続へ同じ停止波時刻を配信し、開始前・演出中・終了後の再接続、要求再送、出力解除とゲームクリアを確認する。[実行手順](./hardware-stop-wave.md)。
- `apps/web/e2e/staff-hardware.spec.mjs`: 実Staff認証とHardwareHubを使い、音PC・LEDの認証済み接続／切断、監視対象IDの保存、取得失敗時の未確認表示と回復、スマートフォン幅を確認する。[実行手順](./hardware-connection-status.md)。

試験専用の `tests/worker-entry.ts` がfixture Cookie認証（fixtureでなければローカルD1のCookie）とtoken付きHTTP操作を受け、`tests/game-state-fixture.ts` が試験状態を更新します。`POST /_test/sessions/:id/interference/start` は未知信号を開始してイベントを配信し、`POST /_test/sessions/:id/state` はStaff操作・AR通知の代わりにstatus・phase・teamの状態を直接書き換えます（イベントは送りません）。HTTP操作のtoken不一致・同じ状態への二重開始も検証します。これらはゲーム本番handlerではありません。`src/` からimportせず、`tests/wrangler.jsonc` はデプロイしないでください。

## 統合Workerの運営API・ゲーム進行結合試験

Next.js/OpenNext成果物のビルド後、リポジトリルートのターミナル1で `npm run dev:cloudflare:test`、ターミナル2で `npm run test:cloudflare:integration` を実行します。既存のテストWorker fixtureではなく、`cloudflare/worker.ts` → router → 本番 `GameState` の経路を通します。試験は運営APIの認証・session制限・HTTP method・team検証、prepare/start/clear、AR/Hardware配信、ARのノイズ除去・大謎完了・再同期、および `/_test` が404のままであることを確認します。

ローカル起動ごとに新しい `AR_INTEGRATION_SESSION_ID` を作成し、IDを `.wrangler/unified-tests/ar-integration-session-id` に保存します。試験データは `.wrangler/unified-tests` にだけ残ります。自動結合試験を実行した後に同じWorkerで手動CLI操作を続ける場合は、Workerを停止して再起動し、新しいsession IDを発行してください。実機・公開Workerの試験ではありません。

HELLO期限は10秒ですが、ローカルworkerdではCloseフレーム後のTCP終了に時間がかかる場合があります。試験はERRORを15秒、closeイベントを追加35秒まで待ちます。通信期限を延長したわけではありません。

### 接続済みチームでの開始を実通信で確認

`apps/game-server` で毎回新しいローカル保存先を選び、先にmigrationを適用する。**`--local`を省略しない。** 既存の integration-tests や本番DBは使用しない。次の2コマンドでは同じ保存先を指定する。

```powershell
npx wrangler d1 migrations apply game-server-db --local --config tests/wrangler.jsonc --persist-to .wrangler/start-team-test-new
npx wrangler dev --local --config tests/wrangler.jsonc --port 8795 --local-upstream localhost:8795 --upstream-protocol http --persist-to .wrangler/start-team-test-new
```

別のターミナルで同じディレクトリから `node tests/start-connected-team-integration.mjs` を実行する。完了または失敗後は起動したローカル Worker を停止する。試験用DBは自動削除せず保存先に残るため、次の実行では新しい保存先を指定する。

## 公開版・実ARの確認

再公開とSecret管理は [運用手順](./cloud-deployment.md)。新Schemaの公開後、AR実機で接続ガイドの往復を確認し、Server／AR／Schemaのcommit・Version ID・送受信記録を残します。
