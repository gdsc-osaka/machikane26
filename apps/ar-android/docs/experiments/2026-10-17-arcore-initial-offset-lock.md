# 初期トラッキング位置の大幅な奥ずれと置き直しロックの検証

- 日付: 2026-10-17
- 担当: Antigravity
- 端末 / OS / ARCore バージョン: Android 実機（タブレット / スマートフォン）
- 環境: 自宅外の室内環境、テストマーカー（約 7.1cm `augmented-images-earth`）
- 関連:
  - 設計書: [ar-tracking-design.md](../design/ar-tracking-design.md)
  - 前回の記録: [2026-10-09-arcore-drift-outlier-lock.md](2026-10-09-arcore-drift-outlier-lock.md)
  - テスト計画: [2026-10-09-first-ar-field-test-plan.md](2026-10-09-first-ar-field-test-plan.md)

## 目的

実装したハイブリッド・トラッキング方式（アンカー + 床面スナップ + 観測バッファ + 運動マスキング + 置き直し）を実機で動作確認し、マーカー付近に 3D コンテンツ（Cube）が意図通りに安定表示されるかを評価する。

## 結果

- **Cube の表示位置が大幅にずれる**:
  - トラッキング開始直後から、Cube がマーカー付近に表示されず、マーカーよりも「上側」「奥の方」に不安定にとどまる状態となった。
  - マーカーがカメラ画角に収まる向き（手前・下向き）では Cube が視認できず、マーカーがカメラから外れるような向き（奥・上向き）に端末を向けないと Cube を視認できなかった。
- **アンカーの保持性能**:
  - 一度配置された後は、Cube は大きくドリフトせずその場にとどまっていた（ARCore のワールドアンカーによる空間保持自体は機能していた）。
- **自動復帰（置き直し）の不発**:
  - Cube がマーカーから大きく離れた位置にあるにもかかわらず、手元の正しいマーカー位置へと自動で置き直される（Relocate / Reanchor）動作が機能せず、ずれた位置に固定されたままとなった。

## 原因分析

1. **ARCore の初期生観測値の深度誤差**:
   - 起動直後、カメラがマーカー（7.1cm）を認識した瞬間の単眼 PnP 推定は、SLAM 三角測量が安定するまでカメラからの距離を実際より遠く（奥・上）に推定しやすい。
2. **床面スナップ（PlaneSnapper）の Raycast の交点発散**:
   - 起動直後は床面（ARPlane）のポリゴンが未検出または断片化しており、`PlaneWithinInfinity`（無限平面 Raycast）が実行された場合、見下ろし角が浅い視線 Ray と無限平面との交点は数メートル奥へと発散する。
   - さらに、マーカー推定位置 $y_m$ が床面より少しでも高いと、Ray と床の交点距離 $t = \|\vec{D}\| \frac{y_c - Y_{\text{floor}}}{y_c - y_m}$ がマーカー距離の数倍に拡大され、はるか奥へスナップされてしまう。
3. **時期尚早なアンカー確定**:
   - `minSamples = 5`, `stableMinSamples = 8`, `stableMinDuration = 0.3s` という極めて短時間の条件で即座にアンカーが生成され、誤った初期位置で空間に固定されてしまう。
4. **厳格すぎるスパイク判定（外れ値判定）による復帰阻止**:
   - 初期位置（奥）でバッファが埋まった後、正しい手元のマーカー観測値が来ても、`spikeThreshold = 0.08m`（8cm）を超えているためすべて「スパイク候補（candidates）」に振り分けられる。
   - 手持ち端末の微小な手ブレ（>3cm）や `candidateTimeout = 0.5s` の短さにより、候補バッファが安定判定（`stableRadius = 0.03m`）を満たせず破棄され続け、正しい観測がバッファに採用されない。
5. **置き直し（Relocation / Reanchor）条件の厳しさ**:
   - `relocateStableTimer >= relocateStableTime`（0.5 秒連続安定）が手ブレでリセットされるため、大きな誤差があってもアンカーの作り直しが発動せずロックされていた。
6. **Prefab 生成時のスケール上書き**:
   - `TrackingImagesManager.InstantiatePendingContent` で `localScale = Vector3.one` と固定代入されており、Prefab のオリジナルスケール（7cm Cube）が 1m の巨大キューブとして実体化していた。

## 設計への反映・修正方針

1. **`PlaneSnapper` の抜本改善**:
   - `PlaneWithinInfinity` の安易な採用を廃止。角度が浅い場合の無限平面 Raycast を禁止し、検出済みポリゴン内（`PlaneWithinPolygon`）を原則とする。
   - 水平面が検出されている場合は、Ray 交点方式に加えて「マーカー直下の水平面への垂直投影（高さのみ床に合わせる）」方式を採用し、奥への交点発散を構造的に防止する。
2. **アンカー生成タイミングの改善**:
   - 床面未検出時の仮置き状態と、床面検出後のアンカー確定を明確に分離。床面が検出された時点で最適なアンカーへ速やかに再生成する。
3. **スパイク判定と候補バッファの閾値緩和**:
   - `spikeThreshold` を 0.08m → 0.20m へ緩和。
   - `candidateTimeout` を 0.5s → 1.2s へ延長、`stableRadius` を 0.03m → 0.06m へ緩和し、手持ちでも候補バッファが確実に昇格できるようにする。
4. **置き直し（Relocation）の確実な発動**:
   - 大きな誤差（`|ePos| >= relocateThreshold`）が `relocateMaxWait`（1.0秒）以上継続した場合、完全静止していなくてもアンカーの強制再生成（Reanchor）を実行し、手元のマーカー位置へ復帰させる。
5. **Prefab のスケール・ローカルオフセットの尊重**:
   - `InstantiatePendingContent` で Prefab 本来の `localScale` / `localPosition` を維持する。
