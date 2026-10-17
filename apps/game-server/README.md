# game-server

現在の最優先は [実ARとの最小WebSocket結合](./docs/real-ar-integration.md) です。実ARのHELLO・再同期で双方向通信を確認し、全信号・D1本実装・Hardware結合はその合格の前提にしません。`test-a1-signal.mjs` 等は模擬クライアントによる回帰試験で、実ARを接続するために実行するものではありません。

ゲーム全体の状態・進行と、Web / AR / HardwareとのWebSocket通信を担うバックエンドの配置先です。

使用技術はTypeScript、Cloudflare Workers、Durable Objects、WebSocket、D1です。現在はWrangler設定、D1の初期migration、DO Storageへの最小保存処理、AR／Hardwareの模擬クライアントによる信号テストがあります。本番の通信・永続化・ゲーム進行は実装途中です。

完成までの作業、今回先に実装する通信・永続化、Web BEとの分担、AR／Hardwareとの結合時に進める作業は [実装TODO](./docs/implementation-todo.md) を参照してください。疎通確認の実行方法は [ローカル信号テスト](./docs/local-signal-test.md) を参照してください。

A-1の認証済みidentity、Cookie・Origin・公開URL、Web BE向け検証関数の契約、テスト用identityの差し替えは [認証とWebSocketの接続境界](./docs/authentication-boundary.md) にまとめています。通常entryではWeb認証が未接続のためWeb接続を拒否します。Webを含む疎通確認は `npm run dev:a1-test` と `npm run test:a1-signal` のローカル専用Workerで行います。

現在の実装と今後の配置先:

```text
src/
  index.ts            通常Workerのentry、DO classのexport
  worker.ts           HTTP/WebSocket入口と検証関数の受け渡し
  auth/               サーバー内部identityとWeb接続認証の契約
  config/             Cookie・Origin・接続URL
  protocol/           Schema生成型・validator、送受信検証・role権限
  domain/             共通ID。ゲーム状態・ルールは今後分離
  websocket/          接続情報・DOへの受け渡し・配信先選別
  durable-objects/    現在の状態保存とWebSocket接続の管理
```

`domain` からD1やWebSocketを直接操作しないことを基本とします。`handlers`、`mappers`、`repositories` は、責務や実装量が増えて必要になってから追加します。

永続化の正本、D1 / Durable Object Storageの役割、table・制約・indexは [docs/database-design.md](./docs/database-design.md) を参照してください。
