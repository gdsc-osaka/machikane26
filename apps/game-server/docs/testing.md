# Serverの起動・回帰試験

Server担当向け。AR担当の実装・実機確認は [AR接続ガイド](./real-ar-integration.md) を使います。Nodeの模擬クライアントの成功は、実AR結合の合格ではありません。

以下は依存関係をインストール済みの `apps/game-server` で実行します。

## 通常Server

初回のみ `.dev.vars.example` を `.dev.vars` へコピーし、`npm run dev` で起動します。URLは起動ログで確認してください（標準8787）。`.dev.vars` はGit対象外でローカル専用です。

通常entryはHELLO・再同期と初期状態保存のみ。Webの本番認証は未接続です。テストHTTP操作は通常Serverにありません。

## 単体試験・型・Schema同期

```powershell
npm test
npm run typecheck
```

`npm test` はSchema生成物の同期、認証・role／session／team検証、DOのHELLO・状態同期・期限・保存失敗、座標を送らない契約、文書のJSON例を検証します。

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

- `tests/websocket-integration.mjs`: Participant A/B・Staff・AR・Hardware、HELLOのrequestId、初回同期・再同期、同sessionへの配信・別sessionへの非配信。
- `tests/websocket-errors.mjs`: 不正JSON・Schema・version・role・対象の拒否、状態非更新、サイズ超過・未認証・HELLO期限による切断。
- `tests/support/websocket-client.mjs`: 接続・受信待機と全返信のSchema検証を共通化。

試験専用の `tests/worker-entry.ts` がfixture Cookie認証とtoken付きHTTP操作を受け、`tests/game-state-fixture.ts` が試験状態を更新してイベントを配信します。HTTP操作のtoken不一致・同じ状態への二重開始も検証します。これらはゲーム本番handlerではありません。`src/` からimportせず、`tests/wrangler.jsonc` はデプロイしないでください。

HELLO期限は10秒ですが、ローカルworkerdではCloseフレーム後のTCP終了に時間がかかる場合があります。試験はERRORを15秒、closeイベントを追加35秒まで待ちます。通信期限を延長したわけではありません。

## 公開版・実ARの確認

再公開とSecret管理は [運用手順](./cloud-deployment.md)。新Schemaの公開後、AR実機で接続ガイドの往復を確認し、Server／AR／Schemaのcommit・Version ID・送受信記録を残します。
