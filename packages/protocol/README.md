# protocol

Web / game-server / Swift / Kotlin / Hardware間で使う、言語非依存な通信仕様の正本です。

- `schemas/`: WebSocketメッセージ等のJSON Schema
- `docs/`: 状態遷移、接続手順、互換性ルールなど、schemaだけでは表現しにくい仕様

仕様を変更するときはこのpackageを先に更新し、言語ごとの型はここから派生させます。

ゲーム全体の流れは [docs/game-flow.md](./docs/game-flow.md)、通信の横断ルールは [docs/protocol-design.md](./docs/protocol-design.md)、実装時に使う確定済み信号は [docs/message-catalog.md](./docs/message-catalog.md)、追加判断が必要な項目は [docs/open-decisions.md](./docs/open-decisions.md) を参照してください。機械検証の入口は [schemas/websocket-message.schema.json](./schemas/websocket-message.schema.json) です。
