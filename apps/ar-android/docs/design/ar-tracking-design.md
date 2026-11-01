# AR トラッキング詳細設計

Status: Fixed（実機検証を経て、ARTrackedImage 子要素方式を正式採用）
担当スクリプト: `TrackingImagesManager`（＋マーカーごとの補助クラス `MarkerTracker`）

## 1. 採用方式: ARTrackedImage 直接子要素方式（Direct Hierarchy）

> 実機検証の結果（[記録](../experiments/2026-10-17-return-to-tracked-image-child.md)）、ARCore のワールドアンカーとオドメトリ（SLAM）の座標系乖離、および平滑化・運動マスキングによる追従遅延が原因で、Cube がマーカーからドリフトして離れていく問題が確認されたため、**当初の実装である「AR Foundation が生成する ARTrackedImage の Transform 直下にコンテンツを配置する方式」を正式採用** しました。

| 項目 | 動作・仕様 |
|---|---|
| 基準オブジェクト | AR Foundation が自動生成・追従する `ARTrackedImage` |
| 追従方式 | `ARTrackedImage` の Transform 直下に `MarkerRoot` を配置（`MarkerRoot.SetParent(img.transform, false)`） |
| 位置・回転の同期 | AR Foundation がカメラ画像に基づいて毎フレーム直接更新するため、ドリフトや追従遅延が構造的にゼロ |
| 表示制御 | `ARTrackedImage.trackingState == TrackingState.Tracking` の間だけ表示。画面外に出た際は非表示 |
| 大謎の角度計測 | マーカーのローカル座標系におけるカメラ位置を `img.transform.InverseTransformPoint(camPos)` で直接計測可能 |

`trackablesChanged` は変化通知であり、静止中のマーカーに毎フレーム通知される保証はない。無通知の経過時間だけで表示を消さず、保持中の `ARTrackedImage.trackingState` と削除通知で追跡喪失を判定する。`Holding` は非表示・角度計測不可とし、再び `Tracking` になれば現在の状態で表示を復元する。

### 階層と座標

```text
ARTrackedImage (AR Foundation が毎フレーム画像に合わせて追従)
└─ MarkerRoot (localPosition = Vector3.zero, localRotation = identity)
   └─ Content (ARContentsManager が指定した Prefab のインスタンス)
```

### Unity Editor でマーカーが反応しない場合

- XR Simulation は仮想空間の `Simulated Tracked Image` を検出する。実際の紙マーカーをパソコンのカメラに映して認識する方式ではない。
- 再生中にスクリプトが再コンパイルされると、XR Simulation のサブシステムが停止する場合がある。Console に `XR Simulation does not support script recompilation while playing` や `No active ... XRImageTrackingSubsystem` が出た場合は、再生を停止し、コンパイル完了後に再生し直す。
- 再生し直しても仮想カメラの入力が未接続のままの場合は、再生を停止して Unity Editor を再起動するか、停止中に `EditorUtility.RequestScriptReload()` を実行してスクリプトを再読み込みしてから再生する。
- 再生後、Game ビューで右クリックを押しながらマウスと WASD、Q、E キーを使い、仮想床のマーカーにカメラを向ける。
- 再生中の再コンパイルを避けるには、Unity の `Preferences > General > Script Changes While Playing` を `Recompile After Finished Playing` に設定する。

---

## 2. （参考）ハイブリッド方式の検討・実機評価の経緯

画像マーカーで場所を特定し、検出した水平面で深度を拘束し、アンカーで保持しつつ、マーカーが見えている間だけ画像との差を補正するハイブリッド方式（iPad POC08 ベース）を開発・検証しました。
しかし、ARCore 実機においてはオドメトリ空間と画像認識の乖離、手ブレ時の運動マスキングによる停止、時定数による追従遅延が重なり、マーカー認識直後に Cube が離れていってしまう問題が判明しました。
詳細は以下の実験記録を参照してください。
- [ARCore でずれたまま補正が止まる](../experiments/2026-10-09-arcore-drift-outlier-lock.md)
- [初期トラッキング位置の大幅な奥ずれと置き直しロックの検証](../experiments/2026-10-17-arcore-initial-offset-lock.md)
- [ハイブリッド方式の実機評価と当初の ARTrackedImage 子要素方式への回帰](../experiments/2026-10-17-return-to-tracked-image-child.md)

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

画像認識の深度誤差（斜めから見ると床より手前に浮く）を、「画像が見えている方向」と「検出した床面」の交点、またはマーカー直下の水平面への投影で補正します。

```text
camPos  = Camera.main.transform.position
dir     = normalize(rawPos - camPos)
ray     = Ray(camPos, dir)

// 1. ポリゴン内ヒット (PlaneWithinPolygon) を優先
hits    = ARRaycastManager.Raycast(ray, TrackableType.PlaneWithinPolygon)
// ※ PlaneWithinInfinity は浅い角度で交点が発散するため、見下ろし角が十分（例: 20°以上）な場合のみ限定的に使用

hit     = hits のうち plane.alignment == HorizontalUp で、距離が |rawPos - camPos| に最も近いもの

採用条件:
  | hit.distance - |rawPos - camPos| | <= max(snapMaxDepthDiff, snapMaxDepthRatio * |rawPos - camPos|)
  | hit.pose.position.y - rawPos.y |  <= snapMaxHeightDiff

採用時 (スナップ成功):
  up      = hit.pose.up（床の法線）
  forward = normalize(ProjectOnPlane(rawRot * Vector3.forward, up))
  snapped = Pose(hit.pose.position, LookRotation(forward, up))

垂直投影スナップ (Raycast が外れたが、マーカー直下に水平面が存在する場合):
  マーカー位置 (rawPos.x, rawPos.z) を維持し、高さ y だけ床面ポリゴンの高さに合わせる。

不採用時:
  snapped = Pose(rawPos, LookRotation(ProjectOnPlane(rawForward, worldUp), worldUp))
  （傾きだけ捨てて、深度はそのまま使う）
```

- 平面がまだ無い起動直後は不採用になり、生観測で仮置きする。後で平面が見つかると観測値が変わるが、§6 の補正（大きければ置き直し）で吸収される。
- `ARPlaneManager.requestedDetectionMode` は **Horizontal のみ** にする。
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
- **置き直し時の演出**: まずはフェード等の特別な演出は入れず、**演出なし（即座に切り替え）** で動作を確認・検証する（Q12採用案）。必要に応じて将来フェードを追加できるように `Relocated` イベントは通知する。
- 置き直しの回数と直前の誤差を診断ログに残す。頻繁に起きるならパラメータか環境を見直す。

### 6.5 Holding / Lost のとき

- 補正しない。MarkerRoot はアンカーの子なので、ARCore の地図の補正には自然に追従する。
- 観測バッファは `bufferWindow` で自然に古くなる。再び Visible になったら、新しい観測が `minSamples` 件たまるまで補正しない。

## 7. アンカーの管理

| 項目 | 方針 |
|---|---|
| 作成 | Acquiring で観測が安定したら、目標姿勢に `ARAnchorManager.TryAddAnchorAsync(pose)` で作る（AR Foundation 6 は非同期。完了まで Acquiring のまま） |
| 平面アンカー（比較案） | スナップに使った平面があれば `ARAnchorManager.AttachAnchor(plane, pose)` も選べる。**World Anchor と平面アンカーを実機で比較して決める**（Q10採用案。床の高さ追従性と平面統合による影響を比較検証し `experiments/` に記録） |
| 作り直し | §6.4 の条件のとき。古いアンカーは `TryRemoveAnchor` で削除 |
| 削除 | マーカーが `removed` になったとき、セッションのリセット時、`TrackingImagesManager.ResetAll()` のとき |
| 数 | マーカー 1 つにつきアンカー 1 つ |

## 8. パラメータ（初期値）と実行時調整

本番では **タブレット端末**（Google Pixel Tablet、Galaxy Tab S9 FE+ 等が候補）を使用することが決定している（Q8）。
機種によるトラッキング性能差やカメラ画角の違いによって最適なパラメータが変わる可能性があるため、**実行時（診断 HUD または設定 UI、Inspector）で動的に調整できる構成** とする。

| 名前 | 初期値 | 説明 | iPad 版の参考値 |
|---|---|---|---|
| `bufferWindow` | 0.5 s | 観測バッファの時間幅 | — |
| `bufferSize` | 30 | 観測バッファの最大件数 | — |
| `minSamples` | 5 | 目標姿勢を出す最小件数 | — |
| `spikeThreshold` | 0.20 m | バッファ中央値からこれ以上離れたらスパイク候補 | （35cm を対コンテンツで判定） |
| `candidateTimeout` | 1.2 s | 候補バッファを捨てるまでの時間 | — |
| `stableMinSamples` | 6 | 安定判定の最小件数 | — |
| `stableMinDuration` | 0.25 s | 安定判定の最小時間 | — |
| `stableRadius` | 0.06 m | 安定とみなす位置のばらつき（手持ち許容） | — |
| `stableYawRange` | 8° | 安定とみなす Yaw のばらつき | — |
| `snapMaxDepthDiff` | 0.20 m | スナップ採用の深度差（絶対） | — |
| `snapMaxDepthRatio` | 0.25 | スナップ採用の深度差（距離に対する比） | — |
| `snapMaxHeightDiff` | 0.15 m | スナップ採用の高さ差 | — |
| `deadbandPos` | 0.005 m | これ未満の位置誤差は無視 | — |
| `deadbandYaw` | 0.5° | これ未満の Yaw 誤差は無視 | — |
| `relocateThreshold` | 0.15 m | これ以上は置き直しの対象 | — |
| `relocateYawThreshold` | 15° | 同上（Yaw） | — |
| `reanchorThreshold` | 0.25 m | これ以上はアンカーを作り直す | — |
| `relocateStableTime` | 0.3 s | 置き直す前に安定が続く時間 | — |
| `relocateMaxWait` | 1.0 s | 端末が静止していても置き直すまでの時間 | — |
| `relocateDoneThreshold` | 0.01 m | 速い補正を終える誤差 | — |
| `tauVisible` | 0.3 s | 通常補正の時定数 | 約 0.41 s（4%/frame） |
| `tauRelocate` | 0.12 s | 速い補正の時定数 | — |
| `vMin` / `vFull` | 0.04 / 0.30 m/s | 運動マスキング（移動） | 4cm/s 未満で停止 |
| `wMin` / `wFull` | 10 / 60 deg/s | 運動マスキング（回転） | — |
| `emaTime` | 0.15 s | カメラ速度の平滑化 | — |
| `maxCorrectionSpeed` | 0.20 m/s | 通常補正の速度上限 | あり（値不明） |
| `maxCorrectionYawSpeed` | 30 deg/s | 通常補正の回転速度上限 | — |
| `staticCreepSpeed` | 0 m/s | 静止中のゆっくり補正（0 で無効） | なし |
| `staticCreepMinError` | 0.02 m | 静止中補正を始める誤差 | — |
| `lostGraceTime` | 0.5 s | トラッキング喪失とみなすまでの時間 | — |

## 9. 環境・マーカーの推奨

- **マーカーを大きくする**: 現在の約 7.1cm はスマートフォン画面表示での開発デバッグ用（Q9）。本番では紙やパネルへの印刷マーカーを使用するため、**15〜20cm 以上に大型化** する。マーカーが大きいほど深度誤差や遠距離でのブレが大幅に低減される。
- 参照画像ライブラリの物理サイズ（`m_SpecifySize`）は実物と正確に一致させる。ずれると深度がそのぶん狂う。
- 画像の品質: ARCore の `arcoreimg eval-img` でスコア 75 以上を目安にする。模様が細かく、繰り返しや大きな無地がない画像がよい。
- 床: 模様の少ない床ではワールドトラッキングと平面検出が不安定になる。マットやテープなど特徴点を増やすものを置く。
- 照明: 暗いと悪化する。反射の強い床・照明の映り込みも避ける。
- 起動時に周りを少し見回して、床の平面を見つけてもらう（UI で案内）。

## 10. ARCore 固有の注意

- 画像の `Limited` は頻繁に起きる（画面外に出るとすぐ）。表示の判断には使わない。
- ARCore のワールド座標は ARKit よりドリフトや再ローカライズによる跳びが大きい。補正・置き直しはこれを前提にしている。
- **手持ちフィルターカードスキャンの廃止と固定マーカー単一化**:
  - フィルター適用方式が物理カードのスキャンから「UI上のボタン長押し（2ボタン同時長押し混色）」に変更されたため、手持ちで動く物理フィルターカードの画像認識機能は**削除**された。
  - トラッキング対象は床に固定設置された観測孔マーカー（本番確定: `image` / `Assets/ARImages/image.png`, 互換: `augmented-images-earth`）のみとなり、`ARTrackedImageManager.requestedMaxNumberOfMovingImages` は **0 または 1** で十分となる（Q11）。物理寸法は実測値 20cm × 20cm（0.20m）。
- オートフォーカス: 画像認識には `ARCameraManager.autoFocusRequested = true` が有利（既定値を確認する）。
- カメラ設定: CPU 画像の解像度が高い設定のほうが、遠くの画像を見つけやすい（負荷とのトレードオフ）。
## 11. 大謎の角度計測設計（マーカー原点の球座標系）

大謎（3 Step）では、UI上のフィルター適用状態に加えて「観測孔マーカーに対する端末（カメラ）の相対角度」を計測して正誤判定を行います（Q2 確定仕様）。

### 11.1 座標系の定義

```text
               +Y (マーカー法線)
               |
               |     Camera (camPos)
               |    /|
               |   / |
               | r/  |
               | /   |
               |/ θ  |
マーカー中心 ---+---------------+ +Z (マーカー上方向)
 (原点 O)      \   /
                \ / φ (方位角)
                 +
                +X (マーカー右方向)
```

- **原点**: 画像マーカーの中心（`MarkerRoot` の Transform）。
- **基準座標系**: **画像マーカー自身のローカル座標系**。
  - ワールド座標の鉛直・水平ではなく、マーカー自身の傾きに追従した座標系を使用する。
  - 床が傾斜していたり、マーカーが斜め・壁面に貼られている場合でも、マーカー面に対する相対的な位置関係を正確に計測可能。

### 11.2 計測アルゴリズム

```csharp
// カメラのワールド位置をマーカーのローカル座標へ変換
Vector3 camWorldPos = Camera.main.transform.position;
Vector3 localCamPos = markerTransform.InverseTransformPoint(camWorldPos);

float r = localCamPos.magnitude;
if (r < 0.001f) return; // ゼロ除算防止

// 1. 方位角 φ (Azimuth): マーカー表面 (XZ平面) における水平回転角 (-180° 〜 +180°)
// マーカーの上方向 (+Z) を 0°、右 (+X) を +90° とする
float azimuthDeg = Mathf.Atan2(localCamPos.x, localCamPos.z) * Mathf.Rad2Deg;

// 2. 仰角 θ (Elevation): マーカー平面 (XZ平面) からの角度 (0°: 水平、90°: 真上から見下ろし)
float elevationDeg = Mathf.Asin(Mathf.Clamp(localCamPos.y / r, -1f, 1f)) * Mathf.Rad2Deg;

// 3. (参考) マーカー法線 (+Y) からの天頂角 (Zenith Angle)
float polarDeg = Vector3.Angle(Vector3.up, localCamPos);
```

### 11.3 判定時の許容誤差と判定条件

- **正解角度（確定値）**:
  - Step 1 (青): `targetAzimuth = 90°`, `targetElevation = 45°`
  - Step 2 (赤): `targetAzimuth = 135°`, `targetElevation = 45°`
  - Step 3 (紫): `targetAzimuth = 210°`, `targetElevation = 45°`
- **許容誤差（確定値）**:
  - 方位角許容誤差: `azimuthTolerance = 15°` (`Yaw ±15°`)
  - 仰角許容誤差: `elevationTolerance = 12°` (`Elevation ±12°`)
  - 境界値を含み、`|azimuthDeg - targetAzimuth| <= 15°` かつ `|elevationDeg - 45°| <= 12°` で正解と判定する。
- **描画パイプラインとの分離**:
  - 先行演出プレビュー（PR31）で設定されている投影角度（Layer A: 60°, Layer B: 120°, Layer C: 0° / 仰角45°）は現状再現用の仮版であるため、描画側の投影パラメータと上記のSCAN成功判定ロジックを分離して設計する（詳細は [`adopted-presentation-design.md`](adopted-presentation-design.md)）。
- 手ブレによる誤判定を防ぐため、条件を満たした状態が一定時間（例: 0.5 秒）継続したときに正解とみなす（デバウンス処理）。

## 12. 実装の順番

診断 → 単純な仕組み → 副作用の確認 → 対策、の順で進め、各段階の結果を `experiments/` に記録します。

1. **診断 HUD とログ**（[diagnostics.md](diagnostics.md)）。この時点では今の実装のまま測る。
2. **アンカー + マーカールート**（補正なし）。画面外に出しても残るか、どれくらいドリフトするかを測る。
3. **床面スナップ**（初回配置だけ）。斜めから見たときの浮きが減るかを確認。
4. **観測バッファとスパイク判定**。生観測と目標姿勢のブレの差を確認。
5. **小さな誤差の補正 + 運動マスキング**。静止中に動かないこと、移動中に戻ることを確認。
6. **置き直し**。わざと大きくずらして（マーカーを動かす、端末を覆って再ローカライズさせる）復帰を確認。
7. **パラメータ調整** と、コンテンツの表示ポリシーとの結合。

## 13. 擬似コード（概要）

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
