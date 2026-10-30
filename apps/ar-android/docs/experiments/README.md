# 試行錯誤の記録

実機で試したこと・分かったことを時系列で残すフォルダです。うまくいかなかった試みも必ず記録します（同じ失敗を繰り返さないため）。

## ルール

- ファイル名: `YYYY-MM-DD-短い説明.md`（英小文字とハイフン）
- 1 つのテーマに 1 ファイル。続きは同じファイルに追記するか、新しいファイルから前のファイルにリンクする。
- 設計を変えることになったら、設計書（`../design/`）を更新し、ここから変更箇所へリンクする。
- パスは相対パスで書く。
- ログ（CSV）は大きいのでリポジトリに入れない。要約した数値・グラフの画像だけを置く（画像は `assets/` サブフォルダへ）。

## テンプレート

```markdown
# タイトル

- 日付:
- 担当:
- 端末 / OS / ARCore バージョン:
- 環境: （床の模様・照明・マーカーサイズなど）
- ブランチ / コミット:
- 関連: （設計書・前回の記録へのリンク）

## 目的

## やったこと

## 結果
（数値・診断 HUD のスクリーンショット・CSV の要約）

## 分かったこと・原因

## 次にやること / 設計への反映
```

## 一覧

| 日付 | 記録 | 結論 |
|---|---|---|
| 2026-10-09 | [iPad 版 POC08 のハイブリッド方式](2026-10-09-ios-poc08-hybrid-tracking.md) | 画像 + 水平面 + アンカー + 動作中だけの補正で安定 |
| 2026-10-09 | [ARCore でずれたまま補正が止まる](2026-10-09-arcore-drift-outlier-lock.md) | 外れ値をコンテンツとの差で判定していたのが原因。観測値どうしで判定し、置き直しを追加する設計へ |
| 2026-10-09 | [最初の実機テスト準備とテスト計画](2026-10-09-first-ar-field-test-plan.md) | 通信を除くハイブリッド・トラッキングおよび診断機能を実装完了。T1〜T7のテスト計画を策定 |
| 2026-10-17 | [初期トラッキング位置の大幅な奥ずれと置き直しロックの検証](2026-10-17-arcore-initial-offset-lock.md) | Raycast交点発散と時期尚早なアンカー確定、厳格すぎるスパイク判定により奥に固定されていた原因を特定 |
| 2026-10-17 | [ハイブリッド方式の実機評価と当初の ARTrackedImage 子要素方式への回帰](2026-10-17-return-to-tracked-image-child.md) | 実機でのドラフト発生を受け、AR Foundation が生成する ARTrackedImage の子要素とする当初の確実な方式を正式採用 |
| 2026-10-23 | [未知物質アセット（Draft07）のインポート・マテリアル・プレビュー修復](2026-10-23-unknown-substance-model-and-materials-setup.md) | PBR マテリアル・発光星座模様・Smoothness パック・不要ガイド非表示・DepthMask 統合によりプレビューを完全修復 |
| 2026-10-23 | [フィルター（赤・青・紫）登録・参加者UI整理・フェーズ遷移動作確認](2026-10-23-filter-recognition-and-phase-ui-setup.md) | Red/Blue/Purple 登録、DiagnosticsHUD 削除・本番UI整理、画面ボタンおよび実マーカー認識によるフェーズ/フィルター遷移を検証完了 |
| 2026-10-23 | [TextMesh Pro 日本語フォント文字化け（□ / グリフ欠損）の修正](2026-10-23-japanese-font-asset-fix.md) | 静的 TrueType フォント（Zen Kaku Gothic New）の導入と Dynamic SDF Font Asset 生成、Fallback 設定により日本語表示を完全修復 |
| 2026-10-26 | [PR31採用版演出のUnity移植およびサーバー不在時ライフサイクル進行検証](2026-10-26-adopted-presentation-and-offline-lifecycle.md) | Black Bismuthシェーダー、3層投影、SF計器HUD、大謎判定、停止波照射演出を統合し、サーバー不在での通し進行テストPASSを確認 |
| 2026-10-27 | [本番演出・通信統合版の実機ビルド手順・現場検証・パフォーマンス基準](2026-10-27-production-ready-field-verification-and-performance.md) | PR34/35/36/37新演出（4ノードレールUI、同心円着色、小謎赤発光、スリップゲージ、干渉ノイズ、管理接続、参加QR、度数統一）の実機ビルド手順・検証チェックリスト・性能基準を確立 |
| 2026-10-29 | [端末移行に伴うパッケージ依存関係復元・コンパイルエラー解消および .gitignore 修正](2026-10-29-environment-migration-package-recovery.md) | ルート .gitignore の除外設定を見直し Packages/ を管理対象化。Newtonsoft.Json、URP、ARCore を復元し全テストPASS |
| 2026-10-29 | [SampleScene への最新UI・管理クライアント統合とライフサイクル検証](2026-10-29-scene-ui-and-management-integration.md) | AdoptedUISetup で SampleScene.unity に4ノードレールUI・QRモーダル・管理クライアントを生成配置し通しテストPASS確認 |
| 2026-10-30 | [実サーバー（Cloudflare Workers）結合疎通テストと GamePhaseManager 動作検証](2026-10-30-real-server-connection-and-phase-manager-verification.md) | 本番サーバー（machi26.gdgoc-osaka.jp）へのWebSocket接続、HELLO/RESULT、初回・再同期STATE_SYNCおよびGameManager反映の完全合格を実証 |
