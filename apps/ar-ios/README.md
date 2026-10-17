# ar-ios

iPad向けSwift Playgrounds / Swift / ARKitクライアントの配置先です。実装開始時に、必要に応じて `Sources/App`、`Sources/AR`、`Sources/Networking` を作成します。

現時点ではコードがないため、空のソースディレクトリやプロジェクト雛形は作っていません。game-serverとの通信にはWebSocketを使用する予定です。

実通信の実装は [AR接続ガイド](../game-server/docs/real-ar-integration.md) から始めてください。このブランチにはARアプリ本体がないため、実装対象のブランチ・端末はAR担当と合わせます。

大謎のfilter・角度判定と途中StepはAR内で管理し、3 Step完了時だけServerへ通知します。固定RA・DECはARに事前保持し、Serverから座標値を受信しません。通常完了の `accepted: true`、Staffの `step: 3`、再同期の `coordinatesRevealed: true` で保持済み座標の表示を解禁します。通信再接続では途中Stepを維持し、アプリ再起動時は未完了のみStep 0へ戻します。Staff指示は `overrideRequestId` ごとに一度だけ適用し、過去の指示を再接続時に再適用しません。通信形式の正本は [メッセージカタログ](../../packages/protocol/docs/message-catalog.md) です。
