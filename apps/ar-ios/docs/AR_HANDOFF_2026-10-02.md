# AR開発 引き継ぎ — 2026-10-02

## 1. 直近の決定事項と成果

ユーザー実機試験（iPad Swift Playgrounds、画面録画検証）により、**POC08（床下観測孔・不可視遮蔽 PoC）の視覚表現および位置固定・追従品質が合格（VERIFIED_PASS）** となりました。

### 検証・解決された課題と技術的知見
1. **穴の視覚表現**:
   - 直径 70cm 開口、縁 2.5cm、地下 40cm シアン球、OcclusionMaterial による不可視床面遮蔽が成立。
   - 斜め覗き込み時にも地下 40cm の物体として自然な幾何学的視差（Parallax）が機能。
2. **位置ずれ・端末追従の解消（2段階の制御技術）**:
   - **水平面 Raycast 吸着（Plane Snapping）**:
     単眼カメラ画像認識（ARImageAnchor / PnP）の斜め視点における深度（手前・奥）の誤認を、ARKit の物理水平面（`ARRaycastQuery`）交点への吸着で幾何学的に解決。カメラを斜めに倒しても、穴が手前に滑り落ちて奥にマーカー紙がはみ出る現象が完全に解消。
   - **運動マスキング適応追従（Motion-Masking Velocity-Gated Tracking）**:
     iPad 静止時（秒速 4cm 未満）は補正を完全ロックし、目の前で穴だけが勝手にスライドする不自然さを排除。iPad 移動時のみ、カメラ移動速度に比例して最新画像位置へ滑らかに収束（手の動きとオプティカルフローに紛れて補正）。
   - **床面 y=0 基準マーカー（黄色十字）**:
     地下視差と床面自体のズレを分離し、実機検証の判定に活用。

---

## 2. 次のステップ（推奨順序）

1. **本体 `MachikaneAR.swiftpm` への POC08 成果の統合・移植**:
   - `PortalGeometry.swift`（開口部・Occlusionメッシュ・内壁・底・未知物質ファクトリー）の移植。
   - `ARWorldTrackingConfiguration` への `planeDetection = [.horizontal]` 追加。
   - 水平面 Raycast 吸着（`snapToHorizontalPlane`）と運動マスキング適応追従（`updateSmoothCorrection`）の組み込み。
   - `AR班_TODO.md` の「2. 床下観測 PoC を完成させる」を正式に完了（[x]）へ更新。
2. **TODO 1: AR基盤の汎用化・整理**:
   - マーカー定義（FLOOR_A1〜A4、FILTER_RED/BLUE/GREEN/YELLOW、POSTER等）の型安全な設定構造化。
   - AR内部状態（GameState: stage, currentFilter, interferenceCleared等）の整理。
3. **TODO 3: 小謎の AR 体験完成**:
   - フィルター適用による未知物質の表面模様表示（♡ / △ / ○ 等の設定切り替え）。
   - 画面色演出（カラーフィルター）と床下観測孔の共存。
