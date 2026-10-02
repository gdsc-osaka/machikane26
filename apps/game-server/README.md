# game-server

ゲーム全体の状態・進行と、Web / AR / HardwareとのWebSocket通信を担うバックエンドの配置先です。

想定技術はTypeScript、Cloudflare Workers、Durable Objects、WebSocket、D1です。現時点ではサーバー実装もCloudflare設定も存在しないため、動作しない雛形は作っていません。

実装開始時は、必要になった責務だけを次のように分けます。

```text
src/
  index.ts            Workerのエントリーポイント
  domain/             ゲーム状態とゲームルール
  application/        ゲーム進行のユースケース
  websocket/          外部クライアントとの通信
  durable-objects/    状態とWebSocket接続の管理
```

`domain` からD1やWebSocketを直接操作しないことを基本とします。`handlers`、`mappers`、`repositories` は、責務や実装量が増えて必要になってから追加します。

永続化の正本、D1 / Durable Object Storageの役割、table・制約・indexは [docs/database-design.md](./docs/database-design.md) を参照してください。
