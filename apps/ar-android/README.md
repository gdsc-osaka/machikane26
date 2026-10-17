# ar-android

Androidフォールバック向けKotlin / ARCoreクライアントの配置先です。

現時点では未実装のため、Androidプロジェクトは生成していません。実装時にはgame-serverとのWebSocket通信を含め、必要な構成だけを追加します。

実通信の実装は [AR接続ガイド](../game-server/docs/real-ar-integration.md) から始めてください。

大謎の3 Stepは、filter・角度の正誤判定、途中Step、妨害線を消す演出をARアプリ内で管理します。通常は3 Step完了時だけServerへ通知します。途中Stepはメモリ内で管理し、通信再接続では維持しますが、アプリ終了・再起動時は未完了の大謎をStep 0からやり直します。固定RA・DECはARが初めから保持します。Serverが受理済みの完了・表示解禁状態はSTATE_SYNCのcoordinatesRevealedから復元し、保持済みの座標を表示します。通常完了・StaffのStep 3指定・STATE_SYNCでは座標値を受信しません。Staffは接続中の対象teamのARへ進捗を戻す指示を送れます。指定値は完了済みStep数（1＝35%、2＝65%、3＝100%）です。同じoverrideRequestIdの指示は一度だけ適用し、適用済みIDはsession・teamごとにメモリ内へ保持します。過去の指示を再接続時に自動適用しません。通信形式は [`../../packages/protocol/docs/message-catalog.md`](../../packages/protocol/docs/message-catalog.md) を参照してください。
