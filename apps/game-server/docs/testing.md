# Serverの起動・回帰試験

Server担当向け。AR担当の実装・実機確認は [AR接続ガイド](./real-ar-integration.md) を使います。Nodeの模擬クライアントの成功は、実AR結合の合格ではありません。

以下は依存関係をインストール済みの `apps/game-server` で実行します。

## 通常Server

初回のみ `.dev.vars.example` を `.dev.vars` へコピーし、`npm run dev` で起動します。URLは起動ログで確認してください（標準8787）。`.dev.vars` はGit対象外でローカル専用です。

通常entryはHELLO・再同期に加え、設定済みの場合だけ `/api/ops/ar-integration/` の限定運営APIを受け付けます。standaloneの `.dev.vars.example` にoperator credentialは含めていません。統合Workerの運営APIとOpenNext経路はリポジトリルートのCloudflare手順を使って検証します。Webの本番認証は未接続です。

## 単体試験・型・Schema同期

```powershell
npm test
npm run typecheck
```

`npm test` はSchema生成物の同期、認証・role／session／team検証、DOのHELLO・状態同期・期限・保存失敗、座標を送らない契約、文書のJSON例を検証します。

停止波については、readyに関係なく全teamがCLEAREDになること、ready自体を変更しないこと、同時要求・再送・設定変更後も同じ時刻を返すこと、保存・Alarm失敗のrollback、HELLO期限との共存、開始前／演出中／終了後のSTATE_SYNC、終了時のphase／status／team結果、GAME_CLEAREDの配信先と二重実行防止を確認します。

Schemaを変更した場合は `npm run protocol:generate` を実行し、`src/protocol/generated/` もcommitします。`npm run protocol:check` は書き込まず同期を検査します。型とvalidatorを手で編集しません。

## 実WebSocketの回帰試験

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
- `tests/support/websocket-client.mjs`: 接続・受信待機と全返信のSchema検証を共通化。

試験専用の `tests/worker-entry.ts` がfixture Cookie認証とtoken付きHTTP操作を受け、`tests/game-state-fixture.ts` が試験状態を更新してイベントを配信します。HTTP操作のtoken不一致・同じ状態への二重開始も検証します。これらはゲーム本番handlerではありません。`src/` からimportせず、`tests/wrangler.jsonc` はデプロイしないでください。

## 統合Workerの運営API・ゲーム進行結合試験

Next.js/OpenNext成果物のビルド後、リポジトリルートのターミナル1で `npm run dev:cloudflare:test`、ターミナル2で `npm run test:cloudflare:integration` を実行します。既存のテストWorker fixtureではなく、`cloudflare/worker.ts` → router → 本番 `GameState` の経路を通します。試験は運営APIの認証・session制限・HTTP method・team検証、prepare/start/clear、AR/Hardware配信、ARのノイズ除去・大謎完了・再同期、および `/_test` が404のままであることを確認します。

ローカル起動ごとに新しい `AR_INTEGRATION_SESSION_ID` を作成し、IDを `.wrangler/unified-tests/ar-integration-session-id` に保存します。試験データは `.wrangler/unified-tests` にだけ残ります。自動結合試験を実行した後に同じWorkerで手動CLI操作を続ける場合は、Workerを停止して再起動し、新しいsession IDを発行してください。実機・公開Workerの試験ではありません。

HELLO期限は10秒ですが、ローカルworkerdではCloseフレーム後のTCP終了に時間がかかる場合があります。試験はERRORを15秒、closeイベントを追加35秒まで待ちます。通信期限を延長したわけではありません。

## 公開版・実ARの確認

再公開とSecret管理は [運用手順](./cloud-deployment.md)。新Schemaの公開後、AR実機で接続ガイドの往復を確認し、Server／AR／Schemaのcommit・Version ID・送受信記録を残します。
