# game-server

AR担当は [最小WebSocket接続ガイド](./docs/real-ar-integration.md) から始めてください。公開先URL、今回実装する信号、送受信JSON例、実機確認チェックリストをまとめています。Serverは公開済みですが、実ARとの結合確認は未実施です。

Server担当のマージ・公開版の確認・再デプロイ・Secret管理は [公開・運用手順](./docs/cloud-deployment.md) を参照してください。Workerは `machikane26-game-server` の1つに統一します。AR担当がWranglerや模擬クライアントを起動する必要はありません。

ゲーム全体の状態・進行と、Web / AR / HardwareとのWebSocket通信を担うバックエンドの配置先です。

使用技術はTypeScript、Cloudflare Workers、Durable Objects、WebSocket、D1です。現在はWrangler設定、D1の初期migration、DO Storageへの最小保存処理、AR／Hardwareの模擬クライアントによる信号テストがあります。本番の通信・永続化・ゲーム進行は実装途中です。

完成までの通信・永続化、Web BEとの分担、AR／Hardwareの後続作業は [実装TODO](./docs/implementation-todo.md) を参照してください。Server担当の模擬クライアントによる回帰試験は [ローカル信号テスト](./docs/local-signal-test.md) にまとめています。模擬クライアントの成功を実AR結合の合格にはしません。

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
