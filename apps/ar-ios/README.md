# ar-ios

iPad向けSwift Playgrounds / Swift / ARKitクライアントの配置先です。実装開始時に、必要に応じて `Sources/App`、`Sources/AR`、`Sources/Networking` を作成します。

現時点ではコードがないため、空のソースディレクトリやプロジェクト雛形は作っていません。game-serverとの通信にはWebSocketを使用する予定です。

大謎の3 Stepは、filter・角度の正誤判定、途中Step、妨害線を消す演出をARアプリ内で管理します。通常は3 Step完了時だけServerへ通知します。途中Stepはメモリ内で管理し、通信再接続では維持しますが、アプリ終了・再起動時は未完了の大謎をStep 0からやり直します。Serverが受理済みの完了状態と座標はSTATE_SYNCから復元します。Staffは接続中の対象teamのARへ進捗を戻す指示を送れます。指定値は完了済みStep数（1＝35%、2＝65%、3＝100%）です。同じoverrideRequestIdの指示は一度だけ適用し、適用済みIDはsession・teamごとにメモリ内へ保持します。過去の指示を再接続時に自動適用しません。通信形式は [`../../packages/protocol/docs/message-catalog.md`](../../packages/protocol/docs/message-catalog.md) を参照してください。
