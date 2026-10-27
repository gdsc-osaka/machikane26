# フィルター（赤・青・紫）登録・参加者UI整理・フェーズ遷移動作確認

- 日付: 2026-10-23
- 担当: Antigravity
- 端末 / OS / Unity バージョン: Windows 10 / Unity 6000.6.3f1 (AR Foundation 6.0.6, ARCore 6.0.6)
- 関連:
  - [AR トラッキング詳細設計](../design/ar-tracking-design.md)
  - [スクリプト責務分担](../specifications/script-responsibilities.md)
  - [未知物質アセット（Draft07）のインポート・マテリアル・プレビュー修復](2026-10-23-unknown-substance-model-and-materials-setup.md)

## 目的

1. 未知物質（`Centaurus_Comparison_Draft07.prefab`）を対象オブジェクトとし、床面観測孔マーカーを暫定で `augmented-images-earth` として認識可能にする。
2. フィルターを赤・青・紫（緑ではなく紫）とし、マーカー名をそれぞれ `RedFilter`, `BlueFilter`, `PurpleFilter` として登録・認識可能にする。
3. フェーズの遷移、およびフィルター認識の動作確認ができる状態を構築する。
4. ノイズが入った状態などを再現するため、新たなテクスチャ等は作成せず、UI上に状態を記述するだけで再現する。
5. 以前のUIに表示されていたARマーカーに関する生デバッグ情報（`DiagnosticsHUD` の Raw Pose, Snap, Samples, ErrorPos 等）を削除し、本番で参加者に表示される情報（現在のフェーズ、ガイダンス、観測孔認識状態、装着中フィルター、目標星間座標）のみに整理する。

## やったこと

### 1. マーカーライブラリの拡充 (`Assets/ARImages/ReferenceImageLibrary.asset`)
- 観測孔マーカー `augmented-images-earth` に加え、物理フィルターカード用マーカー画像 3 種を登録:
  - `RedFilter.png` (名前: `RedFilter`, 指定物理幅: 0.1m)
  - `BlueFilter.png` (名前: `BlueFilter`, 指定物理幅: 0.1m)
  - `PurpleFilter.png` (名前: `PurpleFilter`, 指定物理幅: 0.1m)
- `TrackingImagesManager.cs` の `movingImageNames` に `RedFilter`, `BlueFilter`, `PurpleFilter` を登録し、手持ちカードとして動的に追従可能にした。また、`IsObservationHoleTracked` プロパティを追加。

### 2. ゲーム状態とフィルター管理 (`Assets/Scripts/GameState/ArGameState.cs`, `GameManagerScript.cs`)
- `MarkerFilter` enum を追加: `None`, `Red`, `Blue`, `Purple`。
- `ArGameState` に `CurrentFilter` フィールドと `Clone()` を追加。
- `GameManagerScript.cs` に `SetFilter(MarkerFilter)` を追加。
- 物理マーカー認識イベント `OnMarkerStateChanged` において、`RedFilter`, `BlueFilter`, `PurpleFilter` が認識された際に自動で装着フィルター（`CurrentFilter`）が切り替わるよう実装。
- 干渉フェーズ開始時（`StartInterference`）にフィルター装着をリセット（`None`）するよう統合。

### 3. 参加者向けクリーンUIの実装 (`Assets/Scripts/UIManager.cs`)
- 実行時に生ログを上書きしていた `DiagnosticsHUD` のアタッチを廃止。
- `GameManagerScript.StateChanged` イベントを購読し、フェーズ遷移やマーカー認識に応じて即座に表示を更新。
- 表示内容:
  - フェーズ表示（観測、分析、干渉警告/ノイズ状態、ノイズ除去完了、大謎 Step 1〜3 / 必要フィルター案内、停止波発信シーケンス、ミッション完了）
  - 星間座標解禁表示（大謎 Step 3 または完了時に目標座標を表示）
  - 観測孔状態（Earth マーカー認識中 / 探索中）
  - 装着中フィルター（None / Red / Blue / Purple）
- TextMesh Pro のデフォルトフォント（LiberationSans SDF）での日本語グリフ豆腐化（`□`）対策として、英語見出し・ステータス＋日本語解説の構造を採用し、どちらの環境でも一目で状況が把握できるように配慮。

### 4. 画面上での手動動作確認用コントローラー (`Assets/Scripts/ButtonGamePhaseManager.cs`)
- 実機で物理マーカーをかざさなくても動作確認できるよう、2 つのボタンを画面上に用意:
  - `NextStepButton`: 押すたびにフェーズを順次進行（None → Observation → Interference (Noise) → Interference Cleared → Puzzle Step 1 → Step 2 → Step 3 → Final Transmission → Reset）
  - `FilterButton`: 押すたびにフィルターを手動トグル（None → Red → Blue → Purple → None）

### 5. シーンレイアウト更新 (`Assets/Scenes/SampleScene.unity`)
- シーンから不要な `DiagnosticsHUD` を除去。
- 画面上部にダーク半透明のステータスパネル `Panel/Text (TMP)` を配置。
- 画面下部に `NextStepButton` と `FilterButton` を配置し、スクリプトにバインド。

## 結果

- Unity Editor の PlayMode 上で、シミュレーションスクリプトを用いてフェーズ進行およびフィルター認識のライフサイクルテストを実行。
- エラーは 0 件。
- 画面上のボタンおよび物理カード認識シミュレーションの双方で、以下が正しく更新されることを確認:
  1. 初期状態: `[PHASE: OBSERVATION]`, `Hole Status: TRACKED`, `Filter: NONE`
  2. フィルター切り替え: `RED` → `BLUE` → `PURPLE` → `NONE`
  3. 干渉開始: `[WARNING] INTERFERENCE DETECTED! Strong noise jamming observation feed.`
  4. 中謎解除: `[CLEARED] NOISE REMOVED`
  5. 大謎 Step 1: `Required Filter: BLUE`
  6. 大謎 Step 2: `Required Filter: RED`
  7. 大謎 Step 3: `Required Filter: PURPLE` かつ `TARGET COORDS: RA 12.50h / DEC 35.00 deg` 解禁
  8. 停止波発信: `[FINAL TRANSMISSION]`
  9. リセット: 初期状態へ復帰

## 分かったこと・原因

- TextMesh Pro は標準でラテン文字のみ収録されているため、フォントアセットに日本語グリフがない場合は `□` に置換される。UI テキストを英語キー＋日本語サブテキストの併記構造とすることで、フォント未追加状態でも実機・エディタ双方で完全な可読性を維持できる。
- `DiagnosticsHUD` が `UIManager` 自身により自動追加されていたため、以前はトラッキングの生数値が画面を埋め尽くしていた。これを整理したことで、参加者視点のクリアなUIとなった。

## 次にやること

- 大謎におけるカメラの観測角度（方位角 φ・仰角 θ）計測判定ロジックの実装。
- 日本語フォントアセット（Noto Sans JP 等）のプロジェクトへの正式追加（必要に応じて）。
