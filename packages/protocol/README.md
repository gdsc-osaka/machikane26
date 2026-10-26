# protocol

Web / game-server / Swift / Kotlin / Hardware間で使う、言語非依存な通信仕様の正本です。

- `schemas/`: WebSocketメッセージ等のJSON Schema
- `docs/`: messageの意味、接続手順、互換性ルールなど、schemaだけでは表現しにくい通信仕様
- AR端末の切替指示・CONNECTED／READY／FAILED・受理RESULTも、JSON例・受理条件は[メッセージカタログ](./docs/message-catalog.md)、認証・再送は[プロトコル設計](./docs/protocol-design.md)を使います。管理DO・公開管理入口の実装は後続です。

仕様を変更するときはこのpackageを先に更新し、言語ごとの型はここから派生させます。

ゲーム全体の流れは [共通仕様](../../docs/game-flow.md)、セッション・QR・AR端末の運用方針は [QR・セッション仕様](../../docs/qr-session-ar-spec.md) を参照してください。通信の横断ルールは [docs/protocol-design.md](./docs/protocol-design.md)、実装時に使う確定済み信号は [docs/message-catalog.md](./docs/message-catalog.md)、追加判断が必要な項目は [docs/open-decisions.md](./docs/open-decisions.md) にあります。機械検証の入口は [schemas/websocket-message.schema.json](./schemas/websocket-message.schema.json) です。
