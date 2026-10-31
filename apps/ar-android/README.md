# ar-android

Android向けUnity（AR Foundation 6.6 + ARCore）製 ARクライアントです。

別のPCでの開始手順、必要なUnity・Android SDK、Antigravity / CodexのUnity MCP接続は [デスクトップ環境セットアップ](docs/desktop-setup.md) を参照してください。

大謎の3 Stepは、filter・角度の正誤判定、途中Step、妨害線を消す演出をARアプリ内で管理します。通常は3 Step完了時だけServerへ通知します。途中Stepはメモリ内で管理し、通信再接続では維持しますが、アプリ終了・再起動時は未完了の大謎をStep 0からやり直します。固定RA・DECはARが初めから保持します。Serverが受理済みの完了・表示解禁状態はSTATE_SYNCのcoordinatesRevealedから復元し、保持済みの座標を表示します。通常完了・StaffのStep 3指定・STATE_SYNCでは座標値を受信しません。Staffは接続中の対象teamのARへ進捗を戻す指示を送れます。指定値は完了済みStep数（1＝35%、2＝65%、3＝100%）です。同じoverrideRequestIdの指示は一度だけ適用し、適用済みIDはsession・teamごとにメモリ内へ保持します。過去の指示を再接続時に自動適用しません。通信形式は [`../../packages/protocol/docs/message-catalog.md`](../../packages/protocol/docs/message-catalog.md) を参照してください。

## 概要

本クライアントは、謎解きイベントにおける AR マーカー認識およびゲームサーバー（Cloudflare Workers）とのリアルタイム WebSocket 通信を担当します。

## トラッキング仕様

実機検証結果に基づき、マーカー追従には **AR Foundation が生成する `ARTrackedImage` の Transform 直下へ子要素として配置する方式** を採用しています。
- マーカー認識時（`TrackingState.Tracking`）のみコンテンツを表示し、ロスト時は速やかに非表示にします。
- 詳細および検証経緯: [`docs/design/ar-tracking-design.md`](docs/design/ar-tracking-design.md)、[`docs/experiments/2026-10-17-return-to-tracked-image-child.md`](docs/experiments/2026-10-17-return-to-tracked-image-child.md)

## 通信仕様と大謎進行契約

実通信の仕様および接続要件は [`../game-server/docs/real-ar-integration.md`](../game-server/docs/real-ar-integration.md) および [`../../packages/protocol/docs/message-catalog.md`](../../packages/protocol/docs/message-catalog.md) に準拠します。

- **大謎の3 Step管理**:
  - filter・角度の正誤判定、途中Step、妨害線を消す演出は AR アプリ内で管理します。
  - 通常は 3 Step 完了時のみ Server へ通知（`FINAL_PUZZLE_COMPLETED`）します。
  - 途中Stepはメモリ内で管理し、通信再接続では維持しますが、アプリ終了・再起動時は未完了の大謎を Step 0 からやり直します。
- **固定座標の事前保持（Preloaded Coordinates）**:
  - 各チームの固定 RA・DEC（赤経・赤緯）は AR アプリ側が初めから保持します。
  - Server は通常完了通知（`FINAL_PUZZLE_COMPLETED_RESULT`）、Staff の Step 3 指定（`FINAL_PUZZLE_STEP_SET`）、状態同期（`STATE_SYNC`）のいずれにおいても座標値を返しません。
  - Server が受理済みの完了・表示解禁状態は `STATE_SYNC` の `coordinatesRevealed: true` から復元し、保持済みの座標を表示します。
- **Staff Override（進行戻し・介入）**:
  - Staff は接続中の対象 team の AR へ進捗を戻す指示（`FINAL_PUZZLE_STEP_SET`）を送ることができます。
  - 指定値は完了済み Step 数（1＝35%、2＝65%、3＝100%）。
  - 同じ `overrideRequestId` の指示は一度だけ適用し、適用済み ID は session・team ごとにメモリ内へ保持します。過去の指示を再接続時に自動適用しません。

## ドキュメント

詳細な設計書や仕様書は [`docs/`](docs/README.md) を参照してください。
- スクリプト責務: [`docs/specifications/script-responsibilities.md`](docs/specifications/script-responsibilities.md)
- 通信・プロトコル統合: [`docs/specifications/protocol-integration.md`](docs/specifications/protocol-integration.md)
- 状態管理設計: [`docs/design/game-state-design.md`](docs/design/game-state-design.md)
- ARトラッキング設計: [`docs/design/ar-tracking-design.md`](docs/design/ar-tracking-design.md)
