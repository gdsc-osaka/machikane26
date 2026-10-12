# E09: 床・Filter認識UI 制作・検証レポート (v1)

## 1. 概要
- **演出ID**: E09
- **演出名**: 床・Filter認識UI
- **担当**: AR / Agy子1 (実装担当)
- **素材種別**: `BROWSER_PROTOTYPE` (SwiftUI HUD認識状態のWeb高精度模型)
- **目的**: 床マーカー・Filterカード認識・適用・混色の確認表示で操作結果を直感的に理解させるUI。
- **制約・境界**: SCAN判定は持たない（大謎専用機能）。通信（protocol/ServerEvent）やgame進行に直接触らない純粋な認識フィードバックUI。

---

## 2. 実装詳細

### (1) モジュールファイル
1. **本番モジュール (`sites/effects-preview/dist/modules/E09-v1.js`)**:
   - `durationMs = 6000`, `loopHoldMs = 2000`
   - `fixtures = ['unrecognized', 'recognized', 'applied', 'tracking-lost', 'wrong-operation']`
   - レスポンシブ 4/3 アスペクト比 (390px, 768px, 1365px 全画面幅に対応)
   - 初回描画でのDOM初期化＋差分属性更新による高効率レンダリング
   - RAF/タイマーを廃止し、親コントローラーからの `timeMs` に完全同期する決定論的 (deterministic) 描画
   - `onAction('apply', {...})`: `recognized` かつ 1.0s 以上で「適用」押下時に局所イベントを発火

2. **比較用前版モジュール (`sites/effects-preview/dist/modules/E09-before.js`)**:
   - 改善前の課題（色依存、小文字、汎用スピナー、終点不明瞭、復帰ガイダンス欠如）を比較検証可能。

3. **評価管理JSON (`sites/effects-preview/dist/reviews/E09-working.json`)**:
   - スキーマ準拠。未確認項目は厳格に `NOT_TESTED` と記録。

---

## 3. 設計方針と改善点 (E09-before vs E09-v1)

| 評価軸 | 改善前 (`E09-before.js`) | 改善後 (`E09-v1.js`) |
| :--- | :--- | :--- |
| **色依存の排除** | 青/赤のベタ塗り四角のみで判別困難 | **文字ラベル (BLUE / PURPLE)** ＋ **多角形輪郭 (円形 / 六角形)** ＋ **破線ハッチング** ＋ **カラーバッジ** の4重複合表示 |
| **可読性・構図** | 文字が小さく (9〜11px)、情報が中央に密集 | レスポンシブフォント (`clamp`)、上部ステータスバー・中央照準・下部トレイの明確な階層構造 |
| **時間・状態遷移** | 均速・唐突で終点が不明 | 0〜1.0s（探索/照合中）→ 1.0s（認識完了・適用案内）→ 3.0s（混色完了・安定）の明瞭な節目 |
| **世界観・統一感** | 汎用ローディングスピナー | レティクル・グリッド・走査線・研究装置調HUD (`MACHIKANE OPTICAL HUD`) による統一された質感 |
| **抑制・ガイダンス** | エラー時に単に「FAILED」と表示 | 誤操作 (`wrong-operation`) 時に**「指定カードを枠内に収め、30cm以上離してください」**と次操作を具体提示 |
| **追跡代行表示** | 「LOST」のみで意味不明 | `tracking-lost` を**「実追跡代行fixture」**と明記し、復帰手順を提示 |

---

## 4. Fixture別の動作仕様

1. `unrecognized`:
   - 床マーカー・Filterカードともに未認識の状態。
   - 点線探索円が画面中央で待機。ガイダンス:「床の観測マーカーまたはフィルターカードをカメラの枠内に収めてください」
   - 「適用」ボタンは disabled (未認識)。
2. `recognized`:
   - 0〜1.0s: 光学シグネチャの照合進行中 (0%〜100%)。
   - 1.0s〜: BLUE FILTER 認識完了（円形二重シンボル＋450nm OPTICAL表記）。
   - 「適用 [APPLY]」ボタンがアクティブ化。クリックで `onAction('apply', {...})` 発火。
3. `applied`:
   - 0〜3.0s: BLUE FILTER 適用中（地下結晶3層模様同調中）。
   - 3.0s〜: PURPLE 混色同調完了（六角形二重シンボル＋BLUE+RED SYNTHESIS表記）。
   - ボタンは「適用済 [ACTIVE]」表示。
4. `tracking-lost`:
   - 「⚠️ トラッキング中断 [TRACKING LOST]」
   - **【実追跡代行fixture】** と明示し、端末を床マーカーへ戻すよう案内。
5. `wrong-operation`:
   - 「✕ 認識エラー [INVALID OPERATION]」
   - 不正カードまたは距離異常。具体的復帰手順（30cm以上離す等）を提示。

---

## 5. 既知の差分と対象環境検証 (NOT_TESTED)

- **Browser模型 (BROWSER_PROTOTYPE)**:
  - Web DOM/SVG 上での高精度シミュレーション。
- **実環境 (iPad / SwiftUI / RealityKit)**:
  - 本番の `MachikaneAR` 実機では SwiftUI の `HUDView` / `FilterOverlay` および ARKit の `ARImageTrackingConfiguration` により動作。
  - 実機のカメラトラッキング喪失・画像認識精度・RealityKit 結晶のPBR発光との同期は **NOT_TESTED** (`PENDING_REAL_DEVICE`)。

---

## 6. Sol (親/レビューアー) への検証依頼手順

1. **作業ページ確認**:
   - `http://127.0.0.1:4173/working/E09/` にアクセス。
2. **前後比較 (E09-before vs E09-v1)**:
   - 前版モジュール比較ビューポートで、情報量・文字サイズ・記号化の差を確認。
3. **Fixture切り替え確認**:
   - `unrecognized` → `recognized` → `applied` → `tracking-lost` → `wrong-operation` の各表示を確認。
4. **アクション検証**:
   - `recognized` 時に「適用 [APPLY]」ボタンを押し、イベントログに `onAction: "apply"` が記録されることを確認。
5. **5時刻スクリーンショット撮影予定**:
   - 0ms (未認識/初期探索)
   - 1500ms (BLUE認識完了)
   - 3000ms (混色移行)
   - 4500ms (PURPLE混色完了)
   - 6000ms (終点保持)
   - 実ブラウザ画像を取得の上、合否判定を実施してください。
