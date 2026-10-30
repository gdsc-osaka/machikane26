# 共通ドキュメント

複数のアプリや担当班にまたがる、ゲーム進行・セッション運用などの仕様を置きます。個別パッケージの実装手順や通信JSONの定義は、それぞれの担当ディレクトリを正本にします。

## 共通仕様

- [本番完成までの実装・統合・環境準備計画](./project-completion-plan.md): 最新PR・ローカル第3/4段階を踏まえた優先順位、担当分担、本番設定、実機試験、最低優先の動画自動進行。
- [共有Hardware連携: Server実装計画](./hardware-server-integration-plan.md): 音PC・LEDはsessionを管理せず信号を実行。会場共通DOとServer内部の配信元選択、再接続時の出力復元、停止波・次枠との結合。
- [ゲーム進行](./game-flow.md): 参加からクリアまでの全体フローと各クライアントの役割。通信JSONの詳細は扱いません。
- [QR・ゲームセッション・AR端末管理仕様](./qr-session-ar-spec.md): 採用済みの7段階、保存先、通信契約案、CONNECTED／READYと再試行の条件。
- [セッション準備・AR端末切替・参加QR表示: 共通の進め方](./session-preparation-and-ar-switch-guide.md): 人向けの全体概要、担当境界、既存PRの再利用、結合順と完了条件。
- [Web BE班の実装手順書](./session-preparation-web-be-guide.md): 本番session作成、端末管理・認証・切替指示、QR発行との連携、Staff UI接続。
- [AR班の実装手順書](./session-preparation-ar-guide.md): 既存transportの再利用、管理接続、旧状態解除、新接続、QR描画・完了通知。
- [メッセージカタログ](../packages/protocol/docs/message-catalog.md)と[プロトコル設計](../packages/protocol/docs/protocol-design.md): AR管理を含む確定済み通信のJSON例・受理条件・認証・再送ルール。

セッション準備・切替に着手する人は、まず共通の進め方の冒頭で全体と担当を確認し、班別手順書へ進んでください。各文書の冒頭には、人向けに実装範囲・大まかな内容・順番をまとめています。追加の通信契約や完了判定の詳細はQR・ゲームセッション・AR端末管理仕様を参照します。

## ドキュメントの置き場所

- ゲーム全体の流れ、複数アプリにまたがる運用・システム仕様: この `docs/`
- WebSocketのmessage、JSON Schema、認証・再接続など通信契約: [`packages/protocol`](../packages/protocol/README.md)
- 特定アプリ・パッケージの実装、テスト、デプロイ手順: 各 `apps/*/docs/` またはパッケージ内のドキュメント

共通仕様と通信契約の内容が食い違う場合は、通信messageの形式・必須条件は `packages/protocol`、ゲームや運用の意図は該当する共通仕様を確認し、両方を合わせて更新してください。
