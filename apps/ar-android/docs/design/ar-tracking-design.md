# AR トラッキング詳細設計（ハイブリッド方式）

Status: Draft
担当スクリプト: `TrackingImagesManager`（＋マーカーごとの補助クラス `MarkerTracker`）

## 1. 方針

> 画像マーカーで場所を特定し、検出した水平面で深度を拘束し、アンカーで保持しつつ、
> マーカーが見えている間だけ画像との差を補正する。
> 外れ値は「観測値どうし」で判定し、大きなずれは「置き直し」で解消する。

iPad 版 POC08 で効果があった方式（[記録](../experiments/2026-10-09-ios-poc08-hybrid-tracking.md)）を土台にして、ARCore で起きた「ずれたまま固まる」問題（[記録](../experiments/2026-10-09-arcore-drift-outlier-lock.md)）を防ぐ仕組みを足したものです。

| 弱点 | 補う仕組み |
|---|---|
| 画像の推定はブレる・深度がずれる | 観測バッファの中央値 + 床面 Raycast（§5） |
| 画像は画面外で使えない | アンカーで保持（§7） |
| ワールド座標がドリフトする | 見えている間の継続補正（§6.3） |
| 補正で静止中に動いて見える | 運動マスキング（§6.3） |
| ずれが大きいと補正が止まる | 観測値どうしの外れ値判定（§5.4）+ 置き直し（§6.4） |

## 2. 用語

| 用語 | 意味 |
|---|---|
| 生観測 | `ARTrackedImage` の姿勢（`trackingState == Tracking` のときだけ使う） |
| スナップ観測 | 生観測を床面 Raycast で補正した姿勢 |
| 目標姿勢 | 観測バッファから求めた、マーカーの推定姿勢（ワールド座標） |
| アンカー | `ARAnchor`。ARCore の地図の補正に追従する |
| マーカールート | アンカーの子にある Transform だけの GameObject。コンテンツの親 |
| 誤差 `e` | 目標姿勢 − マーカールートの現在姿勢（アンカーのローカル座標で計算） |

## 3. 階層と座標

```text
ARAnchor            … ワールド上の基準。原則として動かさない（ARCore が補正する）
└─ MarkerRoot       … localPosition / localRotation を補正で少しずつ動かす
   └─ Content       … ARContentsManager が指定した Prefab のインスタンス
```

- `ARTrackedImage` は +Y が画像の法線、画像は XZ 平面上にある（AR Foundation の仕様）。コンテンツもこの向きに合わせて作る。
- 補正は **位置（3 軸）と Yaw（法線まわりの回転）だけ**。傾き（Pitch / Roll）は床の法線で決め、画像の推定値は使わない（傾きの推定はブレやすいため）。

## 4. マーカーごとの状態

```mermaid
stateDiagram-v2
    [*] --> Searching
    Searching --> Acquiring: 生観測を受信
    Acquiring --> Searching: 1秒間観測なし
    Acquiring --> Visible: 観測が安定 → アンカー作成
    Visible --> Holding: 画像が Tracking でなくなる
    Holding --> Visible: 画像が再び Tracking
    Visible --> Lost: アンカーまたはセッションがトラッキング喪失
    Holding --> Lost: アンカーまたはセッションがトラッキング喪失
    Lost --> Visible: 回復 + 観測が安定 (必要なら置き直し)
    Lost --> Holding: 回復したが画像は見えていない
```

| 状態 | 補正 | コンテンツ表示（既定） |
|---|---|---|
| Searching | なし | 非表示（ガイド UI を出す） |
| Acquiring | なし | 非表示 |
| Visible | する（§6） | 表示 |
| Holding | しない | 表示（アンカーで保持） |
| Lost | しない | ポリシー次第（既定は表示したまま。長く続いたら UI でスキャンを促す） |

- 「トラッキング喪失」の判定: `ARAnchor.trackingState != Tracking`、または `ARSession.state != SessionTracking` が `lostGraceTime` 以上続いたとき。
- 状態が変わったら `ARContentsManager.OnMarkerEvent` に通知する（[ar-content-management.md](ar-content-management.md)）。

## 5. 観測パイプライン

```mermaid
flowchart LR
    A["ARTrackedImage (Tracking)"] --> B["床面スナップ §5.2"]
    B --> C{"スパイク判定 §5.4"}
    C -- "通常" --> D["観測バッファ"]
    C -- "スパイク" --> E["候補バッファ"]
    E -- "候補が安定" --> F["バッファを候補で置き換え"]
    F --> D
    D --> G["中央値・安定度 §5.3/5.5"]
    G --> H["目標姿勢"]
```

### 5.1 生観測の取得

- `trackablesChanged` の `added` / `updated` で受け取る。
- `trackingState == Tracking` のときだけ使う。`Limited`（ARCore の LAST_KNOWN_POSE など）の姿勢は使わない。
- 時刻（`Time.time`）とカメラ姿勢も一緒に記録する（診断用）。

### 5.2 床面スナップ（Plane Snapping）

画像認識の深度誤差（斜めから見ると床より手前に浮く）を、「画像が見えている方向」と「検出した床面」の交点で置き換えます。

```text
camPos  = Camera.main.transform.position
dir     = normalize(rawPos - camPos)
ray     = Ray(camPos, dir)
hits    = ARRaycastManager.Raycast(ray, TrackableType.PlaneWithinPolygon)
          （無ければ PlaneWithinInfinity で再試行）
hit     = hits のうち plane.alignment == HorizontalUp で、距離が |rawPos - camPos| に最も近いもの

採用条件:
  | hit.distance - |rawPos - camPos| | <= max(snapMaxDepthDiff, snapMaxDepthRatio * |rawPos - camPos|)
  | hit.pose.position.y - rawPos.y |  <= snapMaxHeightDiff

採用時:
  up      = hit.pose.up（床の法線）
  forward = normalize(ProjectOnPlane(rawRot * Vector3.forward, up))
  snapped = Pose(hit.pose.position, LookRotation(forward, up))
不採用時:
  snapped = Pose(rawPos, LookRotation(ProjectOnPlane(rawForward, worldUp), worldUp))
  （傾きだけ捨てて、深度はそのまま使う）
```

- 平面がまだ無い起動直後は不採用になり、生観測で仮置きする。後で平面が見つかると観測値が変わるが、§6 の補正（大きければ置き直し）で吸収される。
- `ARPlaneManager.requestedDetectionMode` は **Horizontal のみ** にする（現在は Everything）。
- 代案: `ARRaycastManager` を使わず、床とみなす `ARPlane` から `UnityEngine.Plane` を作って `Plane.Raycast` で交点を求めてもよい（軽く、結果が決まりやすい）。どの平面を床とみなすかは「マーカーの直下にある最も大きい HorizontalUp の平面」とする。
- 床と違う平面（机・段差）に当たる誤りに注意。採用条件の高さ差で弾く。採用／不採用と当たった平面の ID は診断 HUD に出す。

### 5.3 観測バッファと目標姿勢

- 直近 `bufferWindow` 秒（最大 `bufferSize` 件）のスナップ観測を持つ。
- 目標位置 = 各軸の **中央値**（平均より外れ値に強い）。
- 目標 Yaw = Yaw の円周平均（`atan2(Σsin, Σcos)`）。
- 件数が `minSamples` 未満のときは目標姿勢を出さない（補正しない）。

### 5.4 スパイク判定（外れ値）— 観測値どうしで判定する

> [!IMPORTANT]
> 外れ値は **観測バッファの中央値との差** で判定する。**コンテンツ（マーカールート）の位置との差では判定しない。**
> コンテンツとの差で判定すると、コンテンツがドリフトで大きくずれたときに正しい観測を全部捨ててしまい、二度と戻らなくなる（実際に起きた）。

```text
if buffer.count >= minSamples and |s.pos - median(buffer)| > spikeThreshold:
    candidate.add(s)                 // すぐには使わない
    if candidate が「安定」(§5.5) :
        buffer = candidate           // 観測そのものが移動した（再ローカライズ等）と判断
        candidate.clear()
else:
    buffer.add(s)
    candidate.clear()

candidate の最古の要素が candidateTimeout より古ければ candidate.clear()
```

- 一瞬だけ跳んだ値は捨てられ、跳んだ先で安定し続ける値は（コンテンツから遠くても）受け入れられる。これで「ずれたまま固まる」状態は構造的に起きない。

### 5.5 安定の判定

次をすべて満たすとき「安定」とします。

- 件数 ≥ `stableMinSamples`
- 最古と最新の時刻差 ≥ `stableMinDuration`
- すべての観測が中央値から `stableRadius` 以内、Yaw のばらつきが `stableYawRange` 以内

## 6. 補正

### 6.1 誤差の計算

```text
targetLocal = anchor.transform.InverseTransformPose(targetWorld)
ePos = targetLocal.position - markerRoot.localPosition
eYaw = DeltaAngle(yaw(markerRoot.localRotation), yaw(targetLocal.rotation))
```

### 6.2 誤差の大きさによる分類

| 分類 | 条件 | 処理 |
|---|---|---|
| 無視 | `|ePos| < deadbandPos` かつ `|eYaw| < deadbandYaw` | 何もしない（細かい揺れを出さない） |
| 小 | 上記以外で `|ePos| < relocateThreshold` かつ `|eYaw| < relocateYawThreshold` | 運動マスキング付きの緩やかな補正（§6.3） |
| 大 | それ以上 | 観測が安定していれば置き直し（§6.4）。安定していなければ待つ |

> [!NOTE]
> iPad 版の「35cm 以上は捨てる」は、この設計では使いません。大きな誤差は「捨てる」のではなく「置き直す」対象です。
> 捨てるのは §5.4 の「観測値どうしで見て一瞬だけ跳んだ値」だけです。

### 6.3 小さな誤差: 運動マスキング付きローパス

端末が動いている間だけ補正し、動きが速いほど強く補正します。静止中はほぼ動かしません。

```text
v  = カメラの移動速度（m/s、emaTime で平滑化）
w  = カメラの回転速度（deg/s、同上）
motion = max( clamp01((v - vMin) / (vFull - vMin)),
              clamp01((w - wMin) / (wFull - wMin)) )

alpha   = motion * (1 - exp(-dt / tauVisible))
stepPos = ePos * alpha       （ただし |stepPos| <= maxCorrectionSpeed * dt）
stepYaw = eYaw * alpha       （ただし |stepYaw| <= maxCorrectionYawSpeed * dt）

if motion == 0 and |ePos| > staticCreepMinError and 観測が安定:
    stepPos = normalize(ePos) * min(|ePos|, staticCreepSpeed * dt)   // 既定は staticCreepSpeed = 0（無効）

markerRoot.localPosition += stepPos
markerRoot.localRotation  = AngleAxis(stepYaw, up) * markerRoot.localRotation
```

- 時間で決まる形（`1 - exp(-dt/τ)`）にして、フレームレートに左右されないようにする。
  - 参考: iPad 版の「毎フレーム 4%（60fps）」は τ ≈ 0.41 秒に相当。
- ARCore は iPad より画像寄りにする（τ を短く）。初期値は 0.3 秒。
- 回転だけしている（その場で見回している）ときも補正したいので、回転速度も見る。

### 6.4 大きな誤差: 置き直し（Relocation）

条件: 分類が「大」で、観測が §5.5 の意味で安定している状態が `relocateStableTime` 続いた。

| ケース | 処理 |
|---|---|
| `|ePos| >= reanchorThreshold`、またはアンカーが Tracking でない | **アンカーを作り直す**: 目標姿勢に新しいアンカーを作り、MarkerRoot を付け替えて `localPose = identity` にする。古いアンカーは削除する |
| それ以外 | **速い補正**: 運動マスキングを無視して `tauRelocate` で寄せる。`|ePos| < relocateDoneThreshold` になったら通常に戻る |

- 置き直しはなるべく端末が動いている間に行う（`motion > 0`）。ただし `relocateMaxWait` 秒待っても動かなければ、静止中でも行う（ずれたまま放置しない）。
- 置き直しをしたら `ARContentsManager` に `Relocated` イベントを送る（演出側でフェードなどをしたい場合のため）。
- 置き直しの回数と直前の誤差を診断ログに残す。頻繁に起きるならパラメータか環境を見直す。

### 6.5 Holding / Lost のとき

- 補正しない。MarkerRoot はアンカーの子なので、ARCore の地図の補正には自然に追従する。
- 観測バッファは `bufferWindow` で自然に古くなる。再び Visible になったら、新しい観測が `minSamples` 件たまるまで補正しない。

## 7. アンカーの管理

| 項目 | 方針 |
|---|---|
| 作成 | Acquiring で観測が安定したら、目標姿勢に `ARAnchorManager.TryAddAnchorAsync(pose)` で作る（AR Foundation 6 は非同期。完了まで Acquiring のまま） |
| 平面アンカー（代案） | スナップに使った平面があれば `ARAnchorManager.AttachAnchor(plane, pose)` も選べる。床の高さの補正に追従しやすいが、平面の統合で消えることがある。どちらが良いかは実機で比較し `experiments/` に記録 |
| 作り直し | §6.4 の条件のとき。古いアンカーは `TryRemoveAnchor` で削除 |
| 削除 | マーカーが `removed` になったとき、セッションのリセット時、`TrackingImagesManager.ResetAll()` のとき |
| 数 | マーカー 1 つにつきアンカー 1 つ |

## 8. パラメータ（初期値）

すべて `[SerializeField]` で Inspector から変えられるようにし、診断ビルドでは画面上でも変えられると調整が速いです。

| 名前 | 初期値 | 説明 | iPad 版の参考値 |
|---|---|---|---|
| `bufferWindow` | 0.5 s | 観測バッファの時間幅 | — |
| `bufferSize` | 30 | 観測バッファの最大件数 | — |
| `minSamples` | 5 | 目標姿勢を出す最小件数 | — |
| `spikeThreshold` | 0.08 m | バッファ中央値からこれ以上離れたらスパイク候補 | （35cm を対コンテンツで判定） |
| `candidateTimeout` | 0.5 s | 候補バッファを捨てるまでの時間 | — |
| `stableMinSamples` | 8 | 安定判定の最小件数 | — |
| `stableMinDuration` | 0.3 s | 安定判定の最小時間 | — |
| `stableRadius` | 0.03 m | 安定とみなす位置のばらつき | — |
| `stableYawRange` | 5° | 安定とみなす Yaw のばらつき | — |
| `snapMaxDepthDiff` | 0.25 m | スナップ採用の深度差（絶対） | — |
| `snapMaxDepthRatio` | 0.3 | スナップ採用の深度差（距離に対する比） | — |
| `snapMaxHeightDiff` | 0.15 m | スナップ採用の高さ差 | — |
| `deadbandPos` | 0.005 m | これ未満の位置誤差は無視 | — |
| `deadbandYaw` | 0.5° | これ未満の Yaw 誤差は無視 | — |
| `relocateThreshold` | 0.12 m | これ以上は置き直しの対象 | — |
| `relocateYawThreshold` | 15° | 同上（Yaw） | — |
| `reanchorThreshold` | 0.30 m | これ以上はアンカーを作り直す | — |
| `relocateStableTime` | 0.5 s | 置き直す前に安定が続く時間 | — |
| `relocateMaxWait` | 1.0 s | 端末が静止していても置き直すまでの時間 | — |
| `relocateDoneThreshold` | 0.01 m | 速い補正を終える誤差 | — |
| `tauVisible` | 0.3 s | 通常補正の時定数 | 約 0.41 s（4%/frame） |
| `tauRelocate` | 0.12 s | 速い補正の時定数 | — |
| `vMin` / `vFull` | 0.04 / 0.30 m/s | 運動マスキング（移動） | 4cm/s 未満で停止 |
| `wMin` / `wFull` | 10 / 60 deg/s | 運動マスキング（回転） | — |
| `emaTime` | 0.15 s | カメラ速度の平滑化 | — |
| `maxCorrectionSpeed` | 0.15 m/s | 通常補正の速度上限 | あり（値不明） |
| `maxCorrectionYawSpeed` | 30 deg/s | 通常補正の回転速度上限 | — |
| `staticCreepSpeed` | 0 m/s | 静止中のゆっくり補正（0 で無効） | なし |
| `staticCreepMinError` | 0.02 m | 静止中補正を始める誤差 | — |
| `lostGraceTime` | 0.5 s | トラッキング喪失とみなすまでの時間 | — |

## 9. 環境・マーカーの推奨

- **マーカーを大きくする**: 現在 約 7.1cm。15〜20cm 以上を推奨。距離 1m で 7cm だと深度誤差が大きい。
- 参照画像ライブラリの物理サイズ（`m_SpecifySize`）は実物と正確に一致させる。ずれると深度がそのぶん狂う。
- 画像の品質: ARCore の `arcoreimg eval-img` でスコア 75 以上を目安にする。模様が細かく、繰り返しや大きな無地がない画像がよい。
- 床: 模様の少ない床ではワールドトラッキングと平面検出が不安定になる。マットやテープなど特徴点を増やすものを置く。
- 照明: 暗いと悪化する。反射の強い床・照明の映り込みも避ける。
- 起動時に周りを少し見回して、床の平面を見つけてもらう（UI で案内）。

## 10. ARCore 固有の注意

- 画像の `Limited` は頻繁に起きる（画面外に出るとすぐ）。表示の判断には使わない。
- ARCore のワールド座標は ARKit よりドリフトや再ローカライズによる跳びが大きい。補正・置き直しはこれを前提にしている。
- `ARTrackedImageManager.requestedMaxNumberOfMovingImages` は現在 3。床に固定するマーカーだけなら小さくしてもよい（負荷が下がる）。
- オートフォーカス: 画像認識には `ARCameraManager.autoFocusRequested = true` が有利（既定値を確認する）。
- カメラ設定: CPU 画像の解像度が高い設定のほうが、遠くの画像を見つけやすい（負荷とのトレードオフ）。
- 人や物によるオクルージョンは `AROcclusionManager`（ARCore Depth API、対応端末のみ）。床の穴の表現は URP で深度だけ書き込むシェーダーを自作する（RealityKit の OcclusionMaterial に相当）。

## 11. 実装の順番

診断 → 単純な仕組み → 副作用の確認 → 対策、の順で進め、各段階の結果を `experiments/` に記録します。

1. **診断 HUD とログ**（[diagnostics.md](diagnostics.md)）。この時点では今の実装のまま測る。
2. **アンカー + マーカールート**（補正なし）。画面外に出しても残るか、どれくらいドリフトするかを測る。
3. **床面スナップ**（初回配置だけ）。斜めから見たときの浮きが減るかを確認。
4. **観測バッファとスパイク判定**。生観測と目標姿勢のブレの差を確認。
5. **小さな誤差の補正 + 運動マスキング**。静止中に動かないこと、移動中に戻ることを確認。
6. **置き直し**。わざと大きくずらして（マーカーを動かす、端末を覆って再ローカライズさせる）復帰を確認。
7. **パラメータ調整** と、コンテンツの表示ポリシーとの結合。

## 12. 擬似コード（概要）

```csharp
// TrackingImagesManager（概要。名前は案）
void OnTrackablesChanged(ARTrackablesChangedEventArgs<ARTrackedImage> args)
{
    foreach (var img in args.added)   GetOrCreateTracker(img.referenceImage.name).OnImage(img);
    foreach (var img in args.updated) GetOrCreateTracker(img.referenceImage.name).OnImage(img);
    foreach (var kv in args.removed)  RemoveTrackerByTrackableId(kv.Key);
}

void LateUpdate()
{
    cameraMotion.Update(Camera.main.transform, Time.deltaTime);   // v, w, motion
    foreach (var t in trackers.Values) t.Tick(Time.deltaTime, cameraMotion);
}

// MarkerTracker.OnImage
void OnImage(ARTrackedImage img)
{
    imageTracking = img.trackingState == TrackingState.Tracking;
    if (!imageTracking) return;
    var snapped = planeSnapper.Snap(img.transform.GetWorldPose(), Camera.main.transform.position);
    observations.Add(snapped, Time.time);      // §5.4 のスパイク判定を含む
}

// MarkerTracker.Tick
void Tick(float dt, CameraMotion motion)
{
    UpdateMode();                              // §4
    if (Mode == MarkerMode.Acquiring && observations.IsStable) BeginCreateAnchor(observations.Target);
    if (Mode != MarkerMode.Visible || !observations.HasTarget) return;

    var (ePos, eYaw) = ComputeError(observations.Target);   // §6.1
    switch (Classify(ePos, eYaw))                           // §6.2
    {
        case ErrorClass.Ignore: break;
        case ErrorClass.Small:  ApplySmoothCorrection(ePos, eYaw, dt, motion); break; // §6.3
        case ErrorClass.Large:  TryRelocate(ePos, dt, motion); break;                 // §6.4
    }
}
```
