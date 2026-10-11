# 最初の実機テスト準備とテスト計画

- 日付: 2026-10-09
- 担当: Antigravity
- 端末 / OS / ARCore バージョン: Android タブレット（予定）
- 環境: 室内床面（水平）、テストマーカー
- 関連:
  - 設計書: [ar-tracking-design.md](../design/ar-tracking-design.md)
  - 診断設計: [diagnostics.md](../design/diagnostics.md)
  - 要件: [ar-requirements.md](../requirements/ar-requirements.md)

## 目的

通信機能（WebSocket / Game Server 連携）を除く AR 単体の機能について、最初の実機テスト（T1〜T7）を実施し、ハイブリッド・トラッキングの安定性と挙動を評価・検証できるようにする。

## やったこと（実装完了項目）

1. **ハイブリッド・トラッキングのコアパイプライン実装 (`Assets/Scripts/Tracking/`)**:
   - `MarkerTrackingTypes.cs`: マーカーモード（Searching, Acquiring, Visible, Holding, Lost）、エラー分類（Ignore, Small, Large）、表示ポリシー（WhenAnchored, WhileImageTracked, etc.）、トラッキングパラメータ定義。
   - `CameraMotionTracker.cs`: カメラ移動速度 $v$、回転速度 $w$ の EMA 平滑化と運動マスキング（$motion \in [0, 1]$）の計算。
   - `PlaneSnapper.cs`: ARRaycastManager による水平床面（HorizontalUp）への交点スナップと深度誤差拘束。
   - `ObservationBuffer.cs`: 直近スナップ観測のバッファリング、X/Y/Z 各軸の中央値（Median）と Yaw 円周平均の導出、スパイク判定と候補バッファ（外れ値判定による固まり防止）。
   - `MarkerTracker.cs`: マーカー個別のライフサイクル管理、ARAnchorManager によるアンカー作成・作り直し、運動マスキング付きローパス補正、置き直し（Relocation / Reanchor）、動く画像（手持ちフィルターカード）モード対応。
   - `RelativeAngleCalculator.cs`: マーカー原点の球座標系（マーカーローカル座標系）による方位角 $\phi$ (Azimuth) と仰角 $\theta$ (Elevation) の計算（大謎用）。

2. **マネージャー層の更新**:
   - `TrackingImagesManager.cs`: ハイブリッド方式への全面移行、未発見時のコンテンツ保留機能（desired / pendingActions）、表示ポリシーに基づく可視化制御、各種マネージャーの自動取得。
   - `ARContentsManager.cs`: チームごとの ScriptableObject アセット対応、ゲーム状態に応じたコンテンツ割り当て（ApplyPresentation）、イベント中継。
   - `GameManagerScript.cs`: 状態スナップショット（ArGameState）に基づく差分反映 API、デバッグ進行メソッド（StartInterference, ClearInterference, SetFinalPuzzleStep, RevealCoordinates 等）。
   - `ButtonGamePhaseManager.cs`: 通信なしでステップ進行をテストするための UI ボタン連携。

3. **診断機能 (`Assets/Scripts/Diagnostics/`)**:
   - `DiagnosticsHUD.cs`: セッション状態、カメラ速度/motion、生観測、床面スナップ、目標姿勢/サンプル数、アンカー状態、累積補正量、誤差分類、相対角度（Azimuth/Elevation）をリアルタイム表示。
   - `DiagnosticsLogger.cs`: `Application.persistentDataPath/diagnostics/` への CSV ログ記録（10Hz）。

4. **床の穴の錯視表現 (FR-10)**:
   - `Assets/Shaders/DepthMask.shader`: URP 互換の深度マスクシェーダー（ColorMask 0, ZWrite On, Geometry-1）。
   - `Assets/Materials/DepthMask.mat`: 深度マスクマテリアル。

## 実機テスト手順（T1〜T7）

アプリ起動後、床面を見回して平面を検出させた後、マーカーを映してテストを行う。

| No | テスト | 手順 | 確認項目 | 期待動作 |
|---|---|---|---|---|
| T1 | 静止 | マーカーを映したまま 30 秒静止 | MarkerRoot の動き、Error | 動き < 5mm。静止中に補正が動かない（運動マスキング） |
| T2 | 平行移動 | マーカーを映したまま左右に 50cm 動く | Error、補正の動き | 移動中に誤差が縮む |
| T3 | 回転だけ | その場で端末を左右に振る | Error、補正の動き | 大きく動かない |
| T4 | 接近・後退 | 0.5m ↔ 1.5m を往復 | Snap の深度差 | スナップで深度誤差が吸収される |
| T5 | 斜め | 真上 → 斜め 60° から見る | 生観測とスナップ観測の差 | スナップ後の位置が安定 |
| T6 | 画面外 | マーカーを外して 10/30/60 秒後に戻す | 戻った瞬間の Error、置き直し | コンテンツがアンカーで保持され、戻ったら 1 秒以内に一致 |
| T7 | 大きなずれ | マーカーを 50cm 動かす／手でふさいで再ローカライズ | 候補バッファ、置き直し | 固まらずに 1 秒以内に追従 |

## 次にやること

1. 実機（Android タブレット）ビルドと T1〜T7 の計測実施
2. 計測 CSV ログの回収と結果の記録
3. パラメータの微調整
