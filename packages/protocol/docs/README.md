# Protocol documentation

接続手順、メッセージの流れ、ゲーム状態遷移、バージョニングや互換性の方針を記録します。

実ARの最小接続を実装するときは、まず [AR担当向け接続ガイド](../../../apps/game-server/docs/real-ar-integration.md) を参照してください。公開先、今回Serverが受け付ける信号、JSON例、実機確認手順をまとめています。以下の全体仕様にある信号が、すべてServer実装済みという意味ではありません。

- [ゲーム進行](./game-flow.md)
- [WebSocket通信プロトコル設計](./protocol-design.md)
- [実装用WebSocketメッセージカタログ](./message-catalog.md)
- [未決事項](./open-decisions.md)

ゲーム全体を把握するときはゲーム進行、各班が信号を実装するときはメッセージカタログ、認証・再接続などの横断ルールはプロトコル設計を参照してください。追加判断が必要な項目だけを未決事項に置きます。
