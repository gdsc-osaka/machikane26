# ハイブリッド方式の実機評価と当初の ARTrackedImage 子要素方式への回帰

- 日付: 2026-10-17
- 担当: Antigravity / ユーザー実機検証
- 端末 / OS / ARCore バージョン: Android 実機（スマートフォン / タブレット）
- 環境: 室内環境、テストマーカー（約 7.1cm `augmented-images-earth`）
- ブランチ: `feat/ar-enhance`
- 関連:
  - 設計書: [ar-tracking-design.md](../design/ar-tracking-design.md)
  - スクリプト責務: [script-responsibilities.md](../specifications/script-responsibilities.md)
  - 前回の記録: [2026-10-17-arcore-initial-offset-lock.md](2026-10-17-arcore-initial-offset-lock.md)

## 目的

初期奥ずれ対策（PlaneSnapper の Raycast 改善、バッファ閾値緩和、Prefab スケール修正）を反映したハイブリッド方式の実機挙動を評価し、Cube がマーカー上に安定して表示・追従されるかを確認する。

## 実機テスト結果

- **マーカー認識直後**:
  - 一瞬だけ Cube がマーカー上に正しく配置されることを確認。
- **直後の挙動（ドラフト・追従破綻）**:
  - 配置直後から、Cube がマーカーから離れてドリフト（漂流）していってしまい、マーカー上に固定されない現象が継続。
  - 端末を動かしたり視点を変えたりすると、Cube がマーカーの位置から大きく遅れたり取り残されたりして、手元のマーカーから離れていってしまう。

## 原因分析（なぜハイブリッド方式が ARCore 実機で破綻したか）

1. **ARCore のオドメトリ（SLAM 空間）と画像認識（PnP）の座標系乖離**:
   - ARCore のワールド座標系（SLAM）は、カメラの移動に伴って微小なドリフトや推定更新が常時発生する。
   - 一方で `ARTrackedImage` は、カメラの画像から毎フレーム相対位置を再推定し、カメラから見たマーカーの真の位置を出力し続ける。
2. **ワールドアンカー（ARAnchor）による「その場への取り残され」**:
   - ハイブリッド方式ではワールド空間に `ARAnchor` を生成して配置基準としていた。
   - ARAnchor は「部屋の空間の一点」に留まろうとするため、カメラが動いた際、カメラ視点における画像マーカーの位置とアンカー位置の間に瞬時に大きなズレが生じる。
3. **時定数・速度制限・運動マスキングによる追従遅延**:
   - ハイブリッド方式の平滑化フィルタ（$\tau = 0.3s$、最大速度 $0.20m/s$）や運動マスキングは、「カメラが動いているときだけ少しずつ補正する」仕組みである。
   - このため、カメラを動かすと Cube の補正が追いつかず、マーカーから置き去りにされて「離れていく」ように見える。
   - さらに、手持ちで静止すると運動マスキングにより補正が停止し、ズレた位置に取り残される。
4. **「ARTrackedImage の子要素とする当初の方法」の優位性**:
   - AR Foundation が提供する `ARTrackedImage.transform` は、画像が認識されている間、カメラの画像トラッキングによって毎フレーム正確にマーカーの位置・回転へと直接更新される。
   - コンテンツ（Cube）を `ARTrackedImage.transform` の子要素とすれば、端末をどう動かしてもマーカー上に 100% 同期してピタッと吸着し、ドリフトや追従遅延が構造的に一切発生しない。
   - 画像がカメラから外れた際は `trackingState == TrackingState.Tracking` で `SetActive(false)` に切り替えることで、当初のクリーンで確実な AR 体験が得られる。

## 設計への反映・決定事項

1. **当初の実装方式（ARTrackedImage 子要素方式）を正式採用**:
   - `MarkerTracker` において、`MarkerRoot` の親を `ARTrackedImage.transform` に設定（`MarkerRoot.SetParent(img.transform, false)`）。
   - コンテンツは `MarkerRoot` の子として配置され、AR Foundation の画像追従に 100% 委ねる。
2. **複雑な補正ループのバイパス**:
   - 複雑なアンカー生成・床面 Raycast スナップ・バッファスパイク判定・運動マスキング・置き直しロジックをバイパスし、親 Transform への追従に一本化。
3. **表示制御の統一**:
   - `img.trackingState == TrackingState.Tracking`（`MarkerMode.Visible`）の間だけコンテンツを表示し、画面外に外れたら非表示とする当初の直感的仕様に統一。
4. **既存アーキテクチャ・大謎計測との互換性維持**:
   - `ARContentsManager`（Prefab 切り替え・ScriptableObject 設計）や `GameManagerScript` へのトラッキングイベント通知はそのまま維持。
   - マーカーのローカル座標系におけるカメラ角度計測（大謎 3 Step）も、マーカーの Transform に対する `InverseTransformPoint(camPos)` により高精度に機能する。
