# Protocol documentation

WebSocket接続、個別messageの意味、バージョニングや互換性など、通信契約を記録します。

実ARの最小接続を実装するときは、まず [AR担当向け接続ガイド](../../../apps/game-server/docs/real-ar-integration.md) を参照してください。公開先、今回Serverが受け付ける信号、JSON例、実機確認手順をまとめています。以下の全体仕様にある信号が、すべてServer実装済みという意味ではありません。

- [WebSocket通信プロトコル設計](./protocol-design.md)
- [実装用WebSocketメッセージカタログ](./message-catalog.md)
- [未決事項](./open-decisions.md)

ゲーム全体の進行は[共通仕様](../../../docs/game-flow.md)、セッション・参加QR・AR端末の運用方針は[QR・セッション仕様](../../../docs/qr-session-ar-spec.md)を参照してください。各班が信号を実装するときはメッセージカタログ、認証・再接続などの横断ルールはプロトコル設計を参照してください。追加判断が必要な通信契約の項目は未決事項に置きます。
