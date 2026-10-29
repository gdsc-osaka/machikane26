# game-server

Web・AR・HardwareのWebSocket通信と、session単位のゲーム状態を扱うコードです。公開時はWebと1つの `machikane26` Workerにまとめ、ルートの `wrangler.jsonc` と `cloudflare/worker.ts` を使います。このディレクトリのWrangler設定はServer単独のローカル開発用です。

```text
Participant Web・Staff Web・AR → /ws → sessionごとのGameState DO
Hardware → /ws/hardware（sessionIdなし）→ 会場共通のHardwareHub DO
GameState DO → D1（参加登録・Participant Cookie・Observation・正解設定。端末認証・監査ログは未実装）
```

現在はHELLO・再同期・Schema／権限検証とDOへの初期状態保存、およびParticipant Webとの通信（QR参加登録・Cookie照合・観測・中謎・座標入力・重複接続の整理）まで実装済みです。`/ws/hardware`は会場共通DOでHardwareを認証し、空の出力snapshotを返します。演出の中継・復元は後続段階です。Staff操作とAR通知のゲーム処理は未実装のため `INVALID_STATE` で拒否します。ARへ座標値は送らず、ARが事前保持した固定RA・DECの表示解禁状態を通知します。

このブランチの#19対応コードは再デプロイ待ちです。公開済みの旧版で疎通したことと、新版・実ARの確認を混同しないでください。

## 読む文書

| 担当・目的 | 文書 |
|---|---|
| AR担当: 実WebSocketの最小実装と実機確認 | [AR接続ガイド](./docs/real-ar-integration.md) |
| 全班: 信号の正式なJSON・意味 | [protocol](../../packages/protocol/README.md) |
| Server担当: 起動・回帰試験 | [テスト手順](./docs/testing.md) |
| Server担当: 次のARイベント通信の実装 | [統合Workerでの実装計画](./docs/server-ar-game-events-plan.md) |
| Server担当: 公開・Secret管理 | [運用手順](./docs/cloud-deployment.md) |
| Web BE担当: 認証検証関数とCookieの接続 | [認証境界](./docs/authentication-boundary.md) |
| 後続実装者: 永続化と残作業 | [DB設計](./docs/database-design.md)・[TODO](./docs/implementation-todo.md) |

`src/worker.ts` が接続入口、`src/durable-objects/game-state.ts` がsocket・初期状態、`src/protocol/` が生成型・検証・権限制御を担当します。型の正本はJSON Schemaです。AR接続のために模擬クライアントやテスト専用Workerを起動する必要はありません。
