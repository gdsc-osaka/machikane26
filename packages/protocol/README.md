# protocol

Web / game-server / Swift / Kotlin / Hardware間で使う、言語非依存な通信仕様の正本です。

- `schemas/`: WebSocketメッセージ等のJSON Schema
- `docs/`: 状態遷移、接続手順、互換性ルールなど、schemaだけでは表現しにくい仕様

仕様を変更するときはこのpackageを先に更新し、言語ごとの型はここから派生させます。

ゲーム全体の流れは [docs/game-flow.md](./docs/game-flow.md)、通信の横断ルールは [docs/protocol-design.md](./docs/protocol-design.md)、実装時に使う確定済み信号は [docs/message-catalog.md](./docs/message-catalog.md)、追加判断が必要な項目は [docs/open-decisions.md](./docs/open-decisions.md) を参照してください。機械検証の入口は [schemas/websocket-message.schema.json](./schemas/websocket-message.schema.json) です。

2026-10-27時点の関連PRを含むAR–Server間通信の棚卸しは、[残実装計画](../../docs/ar-server-remaining-implementation-plan.md)と[要検討事項](../../docs/ar-server-open-decisions.md)を参照してください。契約がある未実装処理と、契約の補足・運用判断が必要な処理を分けています。
