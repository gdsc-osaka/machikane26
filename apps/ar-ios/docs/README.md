# まちかね祭2026 AR班 ドキュメントポータル

本ディレクトリ（`docs/`）は、まちかね祭2026 AR班における仕様、開発手順、検証記録、および過去の経緯資料への日本語入口です。

> [!NOTE]
> - **未追跡成果物の扱い**: 更新コンテキストと最新Draftにはローカル未コミットのものがあります。制作成果は保持されますが、mainのcheckoutだけでは全て揃いません。この配布は必要なローカル未追跡制作成果も含めて選別しています。
> - **リポジトリ移譲**: 移譲用コピーを準備しています。PRのマージ・受入確認は未完了です。

---

## 1. 現行資料（Active Specifications & Development）

- [E37停止波・15秒完成素材とプレビュー](effects/E37_FINAL_2026-10-17.md)（2026-10-17同期。ネイティブ組み込み・実機/HWは未完了）

現在進行中の仕様、実装方針、開発手順、およびテスト・検証に関する資料です。

| ドキュメント | 役割・概要 |
| :--- | :--- |
| [../AR班_TODO.md](../AR班_TODO.md) | **プロジェクト正本TODO**。全体目標、フェーズ別タスク、完了条件、最新の決定事項。 |
| [../MachikaneAR.swiftpm/README.md](../MachikaneAR.swiftpm/README.md) | **本体アプリ設計**。Swift Playgrounds 向け AR アプリケーションの構成とビルド。 |
| [AR_VERTICAL_SLICE_VERIFICATION.md](AR_VERTICAL_SLICE_VERIFICATION.md) | **Vertical Slice 検証記録**。Task A〜H 実装内容、Gate A〜D 検証観点、通信プロトコル整合状況。 |
| [AR_CI_DEVELOPMENT.md](AR_CI_DEVELOPMENT.md) | **CI 開発・運用ガイド**。GitHub Actions CI 設定、テスト実行、ビルドエラー解析手順。 |
| [AR_CI_VERIFICATION.md](AR_CI_VERIFICATION.md) | **CI 実行証拠**。Xcode 16.4 による unsigned build および ARLogic 単体テスト検証記録。 |
| [未知物質_3Dモデル仕様_TODO.md](未知物質_3Dモデル仕様_TODO.md) | **3Dモデル・シェーダー仕様**。床下未知物質の外観、3層模様の剥離、アナモルフォーシス結像要件。 |

---

## 2. 履歴資料（Historical Archives）

過去の開発経緯、初期調査、旧TODO、および診断手順のアーカイブです。

| ドキュメント | 役割・概要 |
| :--- | :--- |
| [archive/AR_HANDOFF_2026-09-29.md](archive/AR_HANDOFF_2026-09-29.md) | **2026-09-29 引継資料**。初期フェーズの実装状況と課題整理。 |
| [AR_HANDOFF_2026-10-02.md](AR_HANDOFF_2026-10-02.md) | **追跡基盤の知見（2026-10-02 引継資料）**。水平Raycast面スナップ・運動マスキング適応追従の検証と知見。 |
| [archive/POC08_DRIFT_DIAGNOSTICS_PROCEDURE.md](archive/POC08_DRIFT_DIAGNOSTICS_PROCEDURE.md) | **ドリフト診断手順**。床下観測孔 PoC（POC08）でのドリフト計測・診断手順。 |
| [archive/AR_VERTICAL_SLICE_AGENT_REVIEW.md](archive/AR_VERTICAL_SLICE_AGENT_REVIEW.md) | **エージェントレビュー記録**。Vertical Slice 実装時のコードレビュー記録と指摘事項。 |
| [archive/AR_TODO_2026-10-08.md](archive/AR_TODO_2026-10-08.md) | **2026-10-08 TODOアーカイブ**。CI導入済み・実機報告前の旧TODO状態。 |

---

## 3. 旧実験資料（Experiments Archive）

| ドキュメント | 役割・概要 |
| :--- | :--- |
| [../archive/Experiments/README.md](../archive/Experiments/README.md) | **PoC 実験アーカイブ**。同梱した床・Filter印刷キット。旧PoCは元リポジトリを参照。 |

---

## 4. 実機検証ステータスと未検証事項

### 実機検証ステータス（Gate A〜D）
2026-10-10 のユーザー報告により、以下の Gate A〜D は実機動作確認に合格した旨が報告されています：
- **Gate A**: 小謎・中謎（Filter認識・混色・干渉解除）
- **Gate B**: 角度HUD・SCAN（追跡喪失・鮮度・誤角度・連打）
- **Gate C**: 3 Step・模様剥離・座標提示・二重送信防止
- **Gate D**: Staff復旧・停止波・Reset・全体通し

> [!WARNING]
> 上記合格報告について、検証に使用された**機種、iPadOS バージョン、Swift Playgrounds バージョン、および対象コミット SHA の詳細は未確定**です。

### 主な未検証事項（Pending Real-Device Verification）
以下の項目は実機および現場環境での検証が完了していません：
1. **耐久性・安定性**: 長時間連続起動によるメモリリークや端末熱ダレの検証。
2. **会場環境試験**: 本番会場（教室C107）の実際の照明、プロジェクター光、窓際外光下でのマーカー認識精度およびトラッキング安定性。
3. **本番用描画負荷**: 本番用3Dモデルおよびマテリアル（角度による色変化・シェーダー等）適用時のフレームレート維持検証。

## 移植・制作の入口

- [Android移植](ANDROID_PORTING.md)
- [制作資産・再生成](ASSET_PIPELINE.md)
- [マーカーと実寸印刷](MARKERS.md)
- [通信の未実装差分](PROTOCOL_GAP.md)
- [移譲準備の検証記録](HANDOFF_PREPARATION.md)

- [E26〜E28採用プレビュー同期](effects/E26_E28_SYNC_2026-10-17.md)
- [E37軌道改修版](effects/E37_ORBITAL_UPDATE_2026-10-17.md)


## 採用版プレビューの制作再開

[2026-10-23：起動・編集・録画・ノートPC移行](production/ADOPTED_PREVIEW_RESUME.md)。既存TODOの完了状態は変更していません。
