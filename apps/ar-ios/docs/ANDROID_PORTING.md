# Android移植ガイド（iPad版AR → Android）

このドキュメントは、現行のiPad版（`MachikaneAR.swiftpm`）のゲームロジックを別プラットフォームへ移す際の**参照資料**です。特定のAndroidライブラリや実装方式は推薦しません。根拠は実ソースの読み取りで、Swift Playgrounds / RealityKit / iPad実機での動作確認を意味しません（[README](../README.md)の検証状況を参照）。

> [!IMPORTANT]
> 2026-10-16に大謎の正解をYaw 90° → 135° → 210°、Elevation全Step45°へ決定し、[`FinalPuzzleConfig`](../MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift)へ反映しました。許容幅は従来のYaw ±15°／Elevation ±12°を維持します。本番RA/DECは未確定、12h／+35°はMock値です。Blenderの45°・距離1.1mは別の制作基準で、ゲームの仰角が45°になっても制作座標とゲーム座標を同一視しません。

## 1. 構成と移植しやすさ

| 層 | 実ソース | 依存 | 移植方針 |
|---|---|---|---|
| 純ロジック（Foundationのみ） | [`FinalPuzzleStateMachine`](../MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift)、[`FinalPuzzleConfig`](../MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift)、[`AngleCalculator`](../MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift)、[`Filter`](../MachikaneAR.swiftpm/Sources/Game/Filter.swift)、[`GameProtocol`](../MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift)、[`GameServerClient`](../MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift) | なし（`tests/ARLogic/`がこの6ファイルだけをコンパイル） | 振る舞いを同じ入出力で再現。テストケースは仕様の根拠として再利用できる |
| 状態ホルダー | [`GameState`](../MachikaneAR.swiftpm/Sources/Game/GameState.swift) | Combine（`ObservableObject`/`@Published`）、`DispatchQueue` | 状態遷移・タイマー・世代管理の**挙動**を移植。UI通知機構は移行先の流儀へ |
| 空間認識 | [`MarkerDefinition`](../MachikaneAR.swiftpm/Sources/AR/MarkerDefinition.swift)、[`MarkerLoader`](../MachikaneAR.swiftpm/Sources/AR/MarkerLoader.swift)、[`ARSessionCoordinator`](../MachikaneAR.swiftpm/Sources/AR/ARSessionCoordinator.swift) | ARKit（`ARWorldTrackingConfiguration`、`ARImageAnchor`、`ARRaycastQuery`）、AVFoundation | 画像認識・平面検出・アンカーの対応機能を移行先ARで用意（§3） |
| 描画 | [`PortalGeometry`](../MachikaneAR.swiftpm/Sources/AR/PortalGeometry.swift) | RealityKit（`OcclusionMaterial`、`UnlitMaterial`、`MeshResource`）、UIKit | 寸法と階層・表示規則を移植。遮蔽・発光の実現は移行先依存 |
| UI | `MachikaneAR.swiftpm/Sources/`内のSwiftUI View群 | SwiftUI | 本ガイドの調査対象外（`GameState`のpublished値を表示するHUDとして接続） |

通信は`GameServerClient`で認識・描画から分離されています。`GameState`はこのprotocol越しにだけ送信し、`eventHandler`で受信します。この境界を維持してください。

## 2. 純ロジックの仕様（そのまま再現するもの）

### 2.1 SCAN判定はボタン押下時のみ
`GameState.pressScanButton()`が、押下の瞬間のスナップショットで`FinalPuzzleStateMachine.evaluateScan`を1回呼びます。毎フレーム判定はしません。

- 押下を無視する条件: 停止波演出中、`isGameCleared`、`protocolPhase`が`finalTransmission`/`finished`、干渉が`glitchWarning`/`recovering`。
- トラッキング条件は `isTrackingNormal && isObservationPoseValid && isPoseFresh && activeFloorPortalId != nil` の全成立。
- **pose鮮度**: 最後の観測受信から**0.5秒以内**（`<= 0.5`）。トラッキング異常・一時停止・割込み・セッションエラーのたびに`invalidateObservationPose()`で受信時刻をnilに戻す。
- `evaluateScan`の判定順: 未解禁（`puzzleNotUnlocked`）→ 3 Step完了済み（`alreadyCompleted`）→ トラッキング不可（`trackingNotReady`）→ Filter不一致（`wrongFilter`）→ 角度不一致（`wrongAngle`）→ 成功で`currentStep`を1進める。

### 2.2 角度とwrap
`AngleCalculator`は`diff = cameraPosition - substanceCenter`から次を計算します。

- Yaw = `atan2(diff.x, diff.z)`[度]、範囲[-180, 180]。
- Elevation = `atan2(diff.y, max(0.0001, horizontalDistance))`[度]。
- 距離 = `|diff|`。HUD表示用に保持されるだけで、**判定には使われない**（§5）。
- 差分は`angleDifferenceDegrees`: `(a-b)`を360で剰余し、±180へ折り返して絶対値を取る（179°と-179°は2°差）。

### 2.3 現行実装のStep設定
[`FinalPuzzleConfig.defaultSteps`](../MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift)

| Step | 必要Filter | Yaw | Elevation | 許容 Yaw / Elev |
|---|---|---:|---:|---|
| 1 | BLUE | 90° | 45° | ±15° / ±12° |
| 2 | RED | 135° | 45° | ±15° / ±12° |
| 3 | PURPLE | 210°（計測値−150°） | 45° | ±15° / ±12° |

現行実装は上表の決定済み角度で判定します。許容範囲は`target ± tolerance`の境界値を含み、210°は−150°と同じ向きとして最短角差で比較します。水平方向はマーカーローカルのYawであり、RAでも地理的なコンパス方位でもありません。本番モデル・会場での結像と許容幅の検証、本番RA/DECの確定は引き続き必要です。

### 2.4 Filter混色
[`GameState.detectFilter`](../MachikaneAR.swiftpm/Sources/Game/GameState.swift)がカード認識ごとのプロンプトを管理します。

- 干渉が`none`/`cleared`のときのみ受付。`pendingFilter`が存在する間は新規認識を無視。対象はRED/BLUE/GREEN/YELLOW。
- 現在Filterなし → `apply`プロンプト。BLUE↔REDの組合せ、または別Filter → `replace`プロンプト。
- `acceptPendingFilter`: 現在Filterを置換。`declinePendingFilter`: `replace`かつBLUE↔REDの組合せだけ**PURPLE（BLUE+RED混色）**にして、その他は変更なし。
- 干渉開始時は`currentFilter = .none`にし、保留プロンプトを破棄。
- 模様の表示規則: Filterが`none`の間は`PATTERN_ROOT`ごと非表示。Layer AはStep < 1、Layer BはStep < 2でのみ表示（剥離）。

### 2.5 タイマー・Reset・非同期無効化
- 干渉解除後、1.2秒後に一度だけ`INTERFERENCE_REMOVAL_PRESENTED`を送る（`isInterferenceRemovalSent`ラッチ＋token）。
- 停止波は`endsAt`（RFC3339、小数秒対応）を解析し、残り時間（過去なら0）でローカル完了タイマーを張る。不正な値は拒否し、勝手な15秒補完をしない。
- `resetGameSession`は`resetGeneration`をインクリメントし、サーバー受信（`DispatchQueue.main.async`前に世代を捕捉）、1.2秒タイマー、停止波タイマー、ARコーディネータの`updateState`を**世代・sessionId・teamId・tokenの不一致で捨てる**。Reset後に古い非同期処理が状態を汚さない設計。
- `FINAL_PUZZLE_COMPLETED`は3 Step到達時に`hasSentCompletion`ラッチで一度だけ送信。

### 2.6 Staff救済（`FINAL_PUZZLE_STEP_SET`）と重複排除

以下は未変更のローカル実装の記録です。正式wireは座標値を送らず、ARに事前保持した固定RA・DECを `step: 3` で表示解禁します。座標必須の検証・受信処理は移植せず、[通信差分表](PROTOCOL_GAP.md)に従って追従が必要です。

`applyStepOverride`は、副作用の前に次の検証をまとめて行います。

1. `overrideRequestId`が有効なUUID。2. `targetStep`が1〜3。3. Step 3は座標必須（ra 0〜23、dec 0〜90）。4. Step 1・2は座標が`nil`。違反は`invalidPayloadRejection`で、記録も状態変更もしない。

その後、`"sessionId:teamId"`単位の既処理ID集合で`duplicateIgnored`。通過したIDは記録し、現在Stepが目標以上なら巻き戻さず`staleStepIgnored`。例外として、通常完了後にServer応答待ち（`currentStep==3`、座標nil）でStep 3指示が来たら座標だけ補完。適用時は`isUnlocked = true`でStepを設定。`setTeamId`/`setSessionId`は`keepAppliedOverrides: true`で履歴を残し、`resetGameSession`の既定は破棄。

### 2.7 進捗表示
`progressPercentage`はStep 1=35%、Step 2=65%、Step 3=100%（Step 1/2は表示用slipで下限30%/60%まで最大3ポイント低下）。slipはposeを受信するたびの`dt`（最大0.1秒）で加算。

## 3. ARKit / RealityKit / SwiftUI依存の対応表

| iPad版の機能 | 実ソース上の挙動 | 移行先で必要な機能 |
|---|---|---|
| 参照画像の読み込み | `MarkerLoader`がカタログのPNG（Bundle）から`ARReferenceImage(physicalWidth:)`を作成。存在しない画像はスキップ、全不在でエラー | 実寸（m）付きの参照画像登録。詳細は[MARKERS.md](MARKERS.md) |
| 画像追跡 | `ARWorldTrackingConfiguration.detectionImages`、`maximumNumberOfTrackedImages = 画像数`、水平面検出 | 複数画像の同時追跡、水平面検出 |
| 床マーカー確定 | 傾き15°以下、位置の変動3cm以内で0.5秒安定後にアンカー作成。水平面へRaycastで貼付（ヒットがなければ画像位置） | 安定判定と水平面スナップ |
| アンカー座標系 | x軸=マーカー画像のx軸を水平投影、y軸=上、z軸=x×y。Yawの0°は**この+Z軸方向**で、マーカーの置き向きに依存 | 同じ軸規約のアンカーを定義（§4） |
| 補正 | カメラ速度のEMA。0.04m/s未満は補正凍結、移動中のみ小刻みに補正。0.35m超のジャンプは無視 | 同等の安定化。静止時に滑らせないこと |
| 床下の見え方 | `OcclusionMaterial`の床マスク（開口半径0.40m、外側4.0m）、細い境界線、内壁・底面 | 床の遮蔽と開口。物理的な穴のヘリは作らない |
| 未知物質描画 | `UnlitMaterial`で全模様に単一Filter色。Step 3またはPURPLEで星を2.5倍（**実Bloomではない**） | 模様の色制御、剥離、発光 |
| 背景復帰・中断 | `willResignActive`で一時停止＆pose無効、`didBecomeActive`で再開。カメラ中断はpose無効のみでARSessionは止めず、中断終了で再開。前景で3秒フレームが進まなければ再起動（スリープ復帰で映像が止まる対策、`ARCameraWatchdog`） | ライフサイクルに合わせた停止・再開とpose無効化。復帰通知が来なくても映像停止から自動回復 |
| UI | `GameState`のpublished値（Step、進捗、Filter、角度、`debugStatus`など）をHUDが表示 | 同じ値を表示する画面 |

## 4. 座標軸（実ソース根拠）

- **App側（ARKit/RealityKit）**: +X右、+Y上、+Z後方（-Zが前方）。`AngleCalculator`のコメントとコードによる。Yaw/Elevationは**マーカーローカルの角度で、地理的な方位・コンパスの主張はない**。
- Yawは+X側にカメラがあれば正、-X側で負。Elevationはカメラが物質を見下ろすとき正。
- 物質中心（アンカーローカル）: `(0, -0.25, 0)`（`PortalGeometry.substanceCenterDepth`）に、移動補正のオフセットを加える。
- **Blender側（制作元）**: Draft06のREADMEによると、モデル中心`(0,0,-0.25)` m、観測位置`(0,-0.7778175,0.5278175)` m（負Y側、仰角45°、距離1.1m）。Blender標準のZ-upで、鉛直軸はZ。
- **未確認**: Blender座標からアンカーローカル座標への軸変換（Z-up→Y-up、Blenderの-Y側観測がアプリのYaw何度に当たるか）は、ソースにも文書にも対応付けが記録されていません。USDZ/GLBも未作成です。変換とYaw原点は書出し時に決めて記録してください（[ASSET_PIPELINE.md](ASSET_PIPELINE.md)）。
- 寸法（m）: 未知物質半径0.24（直径48cm）、中心深さ0.25、スキャン開口半径0.40（直径80cm）、底面深さ0.60、スキャン境界幅0.015。

## 5. 未実装（既実装扱いしないこと）

- **距離補正は未実装**。`relativeDistanceMeters`は計算・保持されるが、`evaluateScan`の入力に含まれず、模様の投影も更新しない。目標: 正解方位・仰角を固定し、距離だけで投影を更新し、SCAN判定と分離する。暫定0.8/1.1/1.5mの結像・負荷は実機未確認。Draft07は0.8mでずれることを確認した記録があり（[Draft07 README](../assets/unknown_substance/draft07/README.md)）、実装案も未実装として記載されています。
- **面法線と観測方向による虹色（視点依存）ベースは未実装**。Draft04の虹色は固定PBR色で、視点依存の薄膜シェーダーではありません（[Draft04 README](../assets/unknown_substance/draft04/README.md)）。
- 本番3層模様、ケンタウルス座17星・接続線の統合: アプリは16個の汎用プレースホルダー星と簡易バンド。
- `STATE_SYNC`・再接続・実WebSocketなど通信側: [PROTOCOL_GAP.md](PROTOCOL_GAP.md)。

## 6. Mock境界

正式wireでは通常完了の `accepted: true`、Staffの `step: 3`、`STATE_SYNC` の `coordinatesRevealed: true` でAR内の固定座標の表示を解禁し、座標値は受信しません。以下の座標を返すMockは未追従であり、この文書変更に実装変更は含めません。

`MockGameServerClient`は同期的な擬似サーバーです（`autoRespond`が有効な間、`INTERFERENCE_REMOVAL_PRESENTED`へ即座に結果、`FINAL_PUZZLE_COMPLETED`へ受理＋座標を返す）。座標は`RA 12 / DEC 35`の**Mock値**で、天文学的な同定結果ではありません。干渉開始・解除・Step強制・停止波・クリアはDebug Menuからの手動トリガーです。通信とゲーム状態の責務分離は維持しますが、実通信への差し替え時には、座標受信を前提とする`GameState`相当の処理も固定値の表示解禁へ追従する必要があります。MockのAR向け`GAME_CLEARED`は実配信契約と同一ではありません（[PROTOCOL_GAP.md](PROTOCOL_GAP.md)）。

## 7. 参照テストと未検証

- 純ロジックのテストは[`tests/ARLogic/`](../tests/ARLogic/)（67項目。CI記録ではmacOS上で全合格）。`GameState`・非同期統合・タイマー・Reset後の無効化は網羅しません。制御可能な時計での自動検証はTODO。
- iPad実機はユーザーからGate A〜Dの合格報告がありますが、機種・OS・Playgrounds版・試験SHA・測定値は未取得です。会場・耐久・本番モデルは未検証。
- Android側の実装・実機検証は未着手です。
