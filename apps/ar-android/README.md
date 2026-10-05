# ar-android

Androidフォールバック向けKotlin / ARCoreクライアントの配置先です。

現時点では未実装のため、Androidプロジェクトは生成していません。実装時にはgame-serverとのWebSocket通信を含め、必要な構成だけを追加します。

大謎の3 Stepは、filter・角度の正誤判定、途中Step、妨害線を消す演出をARアプリ内で管理します。通常は3 Step完了時だけServerへ通知し、現在Stepは端末内へ保存して再起動時に復元します。Staffによる復旧操作では、Serverから届く絶対Step指定をローカル状態より優先します。通信形式は [`../../packages/protocol/docs/message-catalog.md`](../../packages/protocol/docs/message-catalog.md) を参照してください。
