# ar-ios

iPad向けSwift Playgrounds / Swift / ARKitクライアントの配置先です。実装開始時に、必要に応じて `Sources/App`、`Sources/AR`、`Sources/Networking` を作成します。

現時点ではコードがないため、空のソースディレクトリやプロジェクト雛形は作っていません。game-serverとの通信にはWebSocketを使用する予定です。

大謎の3 Stepは、filter・角度の正誤判定、途中Step、妨害線を消す演出をARアプリ内で管理します。通常は3 Step完了時だけServerへ通知し、現在Stepは端末内へ保存して再起動時に復元します。Staffによる復旧操作では、Serverから届く絶対Step指定をローカル状態より優先します。通信形式は [`../../packages/protocol/docs/message-catalog.md`](../../packages/protocol/docs/message-catalog.md) を参照してください。
