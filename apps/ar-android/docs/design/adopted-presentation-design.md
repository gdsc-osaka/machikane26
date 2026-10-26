# PR31 採用版演出の Unity 移植設計

Status: Review  
参照先行実装: `apps/ar-ios/previews/adopted/` (PR31 固定 SHA: `15ce6ca1f20872a9273d2f400fa84a50aa490c41`)  
通信プロトコル原典: `packages/protocol` 最新仕様  

---

## 1. 概要と移植目的

先行して `apps/ar-ios/previews/adopted/` にて WebGL2 + JavaScript (ES Modules) + GLSL 300 es で制作・検証された全編13区間の採用演出を、Android（Unity 6 / AR Foundation / URP）へ移行するための技術仕様および実装設計です。

本ドキュメントは、一時共有された引き継ぎ資料（`Android-PR31-Handoff-Docs`）の技術要件と知見を体系化し、Unity のアーキテクチャに適合させたものです。

---

## 2. 【最重要】投影角度（PR31仮版）と本番正解角度の分離設計

> [!IMPORTANT]
> **PR31プレビューの投影角度（0°/60°/120°）は仮版（現状再現値）です**  
> プレビュー環境に記録されている3層模様の投影パラメータ（Layer A: +60°, Layer B: +120°, Layer C: 0°、初期配置オフセット `placementYaw: -60°`、仰角45°固定）は、プレビュー制作時の仮値であり、**本番ゲームの正実装仕様とは異なります**。
>
> **正本（`packages/protocol/docs/game-flow.md`）で確定した大謎の目標角度**:
> - **Step 1 (青)**: `Yaw 90° / Elevation 45°`
> - **Step 2 (赤)**: `Yaw 135° / Elevation 45°`
> - **Step 3 (紫)**: `Yaw 210° / Elevation 45°`
> - **全Step共通許容範囲**: `Yaw ±15° / Elevation ±12°`（境界値含む）
>
> したがって、Unity 側では以下の分離設計を徹底します：
> 1. **描画パイプラインの独立**: projector 方位・仰角・配置 yaw・観測距離を設定パラメータ（ScriptableObject または JSON）として保持し、シェーダーや描画コードに特定角度を直書きしない。
> 2. **SCAN 判定ロジックの分離**: カメラ姿勢と正解角度の判定ロジック（`Yaw 90°/135°/210°`）を描画の投影基底と明確に分離する。
> 3. 本番角度に対応した3層模様のテクスチャ・投影基底が確定した際に、設定値の差し替えと座標軸のすり合わせ（原点・yaw 符号・許容誤差）のみで対応できる構造にする。

---

## 3. 全編13区間の演出構成とタイムライン（PR31現状再現記録）

PR31 採用版は、全編13区間・合計 **101.95秒（101,950ms）** の連続演出として定義されています。

| # | 区間ID | モジュール | Fixture | 尺 (ms) | 演出内容と状態遷移 |
|---|---|---|---|---:|---|
| 1 | **E01** | `opening/scene.js` | `E01` | 8,000 | 床下未知物質の透視。深度先行ワイヤー走査、穴の着色。Filter: NONE。最後1.5秒で仮想距離2.0→1.1mへ接近。 |
| 2 | **E07** | `opening/scene.js` | `E07` | 12,000 | 全編8.0〜9.2秒にBLUEを走査適用。3層重畳を表示し、距離1.1mを維持。 |
| 3 | **E11** | `opening/scene.js` | `E11` | 6,000 | 異常受信・干渉ノイズ警告。FBOによる帯状変位と赤/シアンの色収差。基底信号は最低0.55を保持。 |
| 4 | **E14** | `opening/scene.js` | `E14` | 4,000 | 干渉除去・観測復旧。3D表面の中心から清掃波が広がり色収差を解消。 |
| 5 | **E15** | `opening/scene.js` | `E15` | 10,000 | 星模様の共鳴・逆探知の示唆。節点と辺を伝う局所パルス。終了時（40秒）に通常観測へ収束。 |
| 6 | **E07** | `revised/E07.js` | `E07-approach-A` | 12,000 | 視点Aへのアプローチ（Yaw 0°→60°、仰角45°固定）。BLUEフィルターで3層重畳表示。 |
| 7 | **E22** | `revised/E22.js` | `peel-A` | 4,500 | Layer A剥離。消失先端からの光粒子散乱。下部ゲージ進行（0%→35%）。Filter: BLUE→RED。 |
| 8 | **E23** | `revised/E23.js` | `step1-slip` | 7,000 | Step 1スリップと干渉警告。次の角度探索（Yaw 60°→120°）。進捗表示値が最大4%一時低下（35%→31%）。 |
| 9 | **E22** | `revised/E22.js` | `peel-B` | 4,500 | Layer B剥離。光粒子散乱。表示進捗31%→65%。Filter: RED→PURPLE。 |
| 10 | **E23** | `revised/E23.js` | `step2-slip` | 7,000 | 視点Cへ移行（Yaw 120°→0°）。表示進捗65%→61%と単調減少し、次スキャンまで保持。 |
| 11 | **E07** | `finale/scene.js` | `constellation-hold` | 5,000 | Layer C（ケンタウルス座）のみが残ったPURPLE観測（Yaw 0°、仰角45°）を5秒保持。 |
| 12 | **E26** | `finale/scene.js` | `identification` | 6,650 | E26〜28統合。星図照合、Proxima発見、惑星bロックオン、SIGNAL SOURCE IDENTIFIED。 |
| 13 | **E37** | `finale/scene.js` | `hologram-stopwave` | 15,300 | 水平固定HUD展開（220ms）、300ms後に衛星集結と停止波照射（15秒）。 |

> [!WARNING]
> **本番ゲーム進行との分離**  
> プレビューの「101.95秒の通し再生」は**演出見本用の自動デモ**です。本番のゲームでは、参加者の操作や移動、サーバー通信トリガー（`INTERFERENCE_STARTED`, `FINAL_PUZZLE_COMPLETED_RESULT`, `STOP_WAVE_EFFECT_STARTED` 等）によって各フェーズが進行するため、**通しの固定タイマーでアプリ全体を動かしてはなりません**。各演出コンポーネントは「現在状態と経過時間から描画する」ステート駆動で設計します。

---

## 4. 主要演出要素の Unity 移植設計

### 4.1 材質（Black Bismuth）シェーダー
- **出典**: `previews/adopted/modules/black-bismuth.js`
- **モデル**: 外接球直径 48cm、床下中心 -0.25m（3,352 三角形、10,056 頂点）
- **Unity / URP 実装方針**:
  - Shader Graph または URP カスタム HLSL シェーダーとして実装。
  - **暗色金属ベース**: `#05070D` (RGB: `0.0196, 0.0275, 0.0510`)。
  - **薄膜酸化干渉 (Oxide Film Interference)**: シアン・マゼンタ・紫の3色のみに制限（黄・緑・橙は厳密に排除）。
  - **物理幅エッジ線**: 三角形ごとの重心座標（`barycentric`）と辺の対向高さ（`edgeAltitudes`）を入力とし、メートル単位で均一な太さの稜線を描画。頂点結合による barycentric の破壊を防ぐ。
  - **冷鋼スペキュラ**: 高指数（64）の鋭いハイライトと中指数（16）のブロードなハイライト、クリアコート層。
  - **地下空洞の深さ減光**: 深さ -0.45m〜-0.05m に応じた環境光・散乱減光。
  - **両面描画**: `Cull Off`。裏面描画時の法線制御（`abs(dot(N, V))`）。

### 4.2 3層アナモルフォーシス相対投影パイプライン
- **出典**: `previews/adopted/revised/renderer.js`, `revised/config.json`, `revised/original-purple-mask.js`
- **幾何数式**:
  各層に固定された座標基底（`right`, `up`, `forward`）に対し、表面点 $p$ の相対ベクトル $r = p - \text{target}$ を射影：
  $$u = \frac{\mathbf{r} \cdot \mathbf{right} \times d}{d - \mathbf{r} \cdot \mathbf{forward}}, \quad v = \frac{\mathbf{r} \cdot \mathbf{up} \times d}{d - \mathbf{r} \cdot \mathbf{forward}}$$
- **距離補正**: 観測距離 $d$ が変化した場合、投影フレームの方位・仰角は固定したままスカラー距離 $d$ のみ更新（視点追随旋回は行わない）。
- **Layer C (PURPLE)**: ケンタウルス座の17星・16辺。旧原版の数式 `q = dot(r, (0, -0.707106781, 0.707106781))` を完全維持。

### 4.3 剥離アニメーションと光粒子散乱
- **出典**: `previews/adopted/revised/renderer.js`, `revised/E22.js`
- **ワイプ消去**: 剥離進行度 `peel`（0.0→1.0）に応じた幾何線・円弧の消去ワイプ。
- **先端発光 (`peelGlow`)**: ワイプの消失先端で局所的に白く高輝度に発光。
- **光粒子散乱**:
  - Unity Particle System または VFX Graph を使用。
  - 画面全体の雨や紙吹雪ではなく、**線の消失先端から局所的に離散光粒子が散乱・短寿命で消滅**するエミッターを配置。
  - 終端（進行度1.0）で粒子数は確実に 0 に収束。

### 4.4 異常干渉ノイズ・復旧・床下穴（Cavity）
- **出典**: `previews/adopted/opening/scene.js`, `opening/postprocess.js`, `opening/cavity.js`
- **URP ポストプロセス / Render Pass**:
  - 全画面 FBO に対する帯状 UV 変位と赤/シアンの色収差（Chromatic Aberration）。
  - 基底信号の視認性（最低0.55）を維持。
- **清掃波**:
  - メッシュ中心からの球状半径 `cleanRadius` を広げ、復旧した領域から順にシェーダー内で収差・変位を打ち消す。
- **床下穴（Cavity）**:
  - `Assets/Resources/Centaurus_Comparison_Draft07.prefab` で構築済みの半球メッシュ＋深度マスク（内径0.4m、外径4.0m、`DepthMask.shader` による Z-Buffer 書き込み）を連動。
  - 内壁描画は両面描画（`Cull Off`）を維持。

### 4.5 進捗ゲージとスリップ演出
- **出典**: `previews/adopted/revised/progress-hud.js`, `revised/E23.js`
- **確定進捗**: Step 1 = 35%, Step 2 = 65%, Step 3 = 100%。
- **スリップ演出**:
  - 表示値だけが 35%→31%、65%→61% と最大 4% 一時的に低下し、次のスキャンで回復・前進。
  - 時間経過だけで自動復元しない。
  - **重要**: ゲーム内部の確定進捗状態（`ArGameState.FinalPuzzleStep`）は絶対に巻き戻さない。スリップは UI の一時的な表示演出として処理する。

### 4.6 星図照合・発信源同定
- **出典**: `previews/adopted/finale/chart/` (`cinematic.js`, `timing.js`, `data/centaurus.json`)
- **演出内容**:
  - 3D 未知物質の上に透明背景の Canvas / ワールド UI として重畳。
  - 17個のケンタウルス座主要星と接続線の段階的発光。
  - テキストデコード演出（ランダム文字列から目標テキストへの収束）。
  - Proxima および惑星 b の軌道・ターゲットロック演出。

### 4.7 E37 ホログラム停止波（フィナーレ）
- **出典**: `previews/adopted/finale/scene.js`, `e37/v7/modules/E37-v7-ready.js`, `asset-manifest.json`
- **固定水平HUD**:
  - 画面中央で水平スリットが展開（0〜220ms）、上下エッジ発光と四隅のロック点灯を経て枠が完成。
  - HUD 枠自体は傾き（tilt）、移動（translate）、拡大（scale）を行わない固定配置。
- **停止波再生開始**: HUD 展開開始から **300ms後** に停止波映像の再生を開始。
- **多層スプライト合成**:
  - 中央フラグシップ（base, ring0〜3, charged）と6基のサブポッド（`sub_pod_0`〜`5.png`）。
  - マニフェスト座標（`muzzle_uv`, `feed_uv`, `target_slot` 等）に基づくレイヤー合成・軌道アニメーション。

### 4.8 3DアセットのGLB / URPパイプライン方針
- `mesh.json` を Unity のメッシュ（`.asset` または `.glb`）に変換する際、標準 PBR マテリアルだけでは Black Bismuth の酸化皮膜干渉や物理エッジ線、剥離ワイプを表現できない。
- **頂点属性の保持**:
  - Position, Normal, UV
  - `barycentric` 座標を Vertex Color（RGB）に格納。
  - `edgeAltitudes` や `edgeMasks` を UV2/UV3 またはカスタム頂点属性に格納。
  - 頂点ウェルド（結合）を行わず、面ごとの重心座標を保持する。

---

## 5. AR境界と実機描画の分離

プレビュー版のコードと実機 AR（Unity / AR Foundation）の責務を明確に分離します。

| 項目 | プレビュー版の実装 | Android実機AR（Unity）での実装 |
|---|---|---|
| **カメラ・アンカー** | マウスドラッグ・スライダーによる仮想カメラ（`computeObserverMatrices`） | AR Foundation（`ARTrackedImage` 直下の子要素、ARCore 実カメラ） |
| **画面配置・スケール** | 画面中央配置用スケール `1.96`、中心オフセット `[0.5, 0.43]` | 実寸メートル単位（物質直径 48cm、床下深さ 25cm、開口径 80cm） |
| **床面遮蔽** | Canvas 上での簡易クリア | 深度マスク（`DepthMask.shader`, Queue: Geometry-1）による物理床オクルージョン |
| **座標系** | Z-up（Blender互換） | Unity 座標系（Y-up, 左手系）に合わせた軸変換 |
| **観測条件** | 全層 45° 固定、距離 1.1m 基準（仮版） | 投影基底は設定値として保持。SCAN判定は本番角度（90°, 135°, 210° / 45°）で分離実装 |

---

## 6. 通信トリガーと同期設計

### 6.1 `FINAL_TRANSMISSION_STARTED` の待機挙動
- 受信時はフェーズを `FinalTransmission` へ更新し、**停止波演出アセットのプリロードおよび待機状態へ遷移**（演出は開始しない）。

### 6.2 `STOP_WAVE_EFFECT_STARTED` の絶対時刻同期
- Server から配信される共通絶対時刻 `startedAt` と `endsAt`（ISO 8601 文字列）を基準に同期制御を行う。
- **現在時刻 < startedAt**: 演出を開始せず待機。`startedAt` 到達時に一斉再生開始。
- **startedAt <= 現在時刻 < endsAt**: `(現在時刻 - startedAt)` の経過時間を計算し、その再生位置へシークして途中合流。
- **現在時刻 >= endsAt**: 演出再生をスキップし、演出完了状態へ直接遷移。

---

## 7. Android受入・移植確認チェックリスト

### 7.1 先行して実施可能な検証項目
- [x] **アセット整合性**: `mesh.json`、テクスチャ、E37画像アセットのインポート確認（`MeshJsonImporter` により Unity Mesh 化完了）
- [x] **シェーダー移植**: Black Bismuth薄膜酸化干渉（3色限定）および物理エッジ線の再現（`Assets/Shaders/BlackBismuth.shader` 実装完了）
- [x] **アナモルフォーシス投影スモークテスト**: 視点移動に応じたアナモルフォーシス結像パイプラインの動作確認（3層相対投影 HLSL 実装・正解角度 Yaw 90°/135°/210°, Elev 45° 対応）
- [x] **剥離と光粒子散乱**: ワイプ消去先端からの局所光粒子散乱と終端消滅（`PeelParticles` 実装完了）
- [x] **スリップ演出**: ゲージ表示値の 4% 一時低下と確定進捗フラグの維持（`UIManager.UpdateProgress` により 0%→35%→31%→65%→61%→100% 再現完了）
- [x] **演出描画統合**: 異常干渉ノイズ、床下穴（Cavity）、星図同定、固定HUD、停止波合成（`UnknownSubstancePresenter`, `StopWavePresenter`, SF HUD 実装完了）
- [x] **通信同期**: `FINAL_TRANSMISSION_STARTED` 待機、`STOP_WAVE_EFFECT_STARTED` の `startedAt`/`endsAt` 同期・途中シーク（`StopWavePresenter.PlayEffect` 実装完了）
- [x] **エディタシミュレーションテスト**: サーバー不在時の通しゲームライフサイクル（観測開始→ノイズ→除去→大謎3Stepスキャン→停止波→クリア→リセット）の自動テスト合格（`GameLifecycleSimulationTest.cs`）
- [ ] **実機AR描画性能**: Android実機（ARCore）での30fps以上維持、発熱・メモリリークの監視（実機ビルド時に実施）

### 7.2 後日受入（保留）項目
- [ ] **UIフィルター長押し操作**: フィルターUIデザイン確定後のボタン長押し＆同時長押し混色実装と受入（現在は画面左下の単一トグルボタンで色ハイライト表示）
- [ ] **本番正解角度テクスチャ・投影の最終受入**: 本番ゲーム用の確定アナモルフォーシス基底・模様テクスチャ提供後の受入（シェーダー側は本番確定角度 90°/135°/210° をデフォルト基底に設定済み）

---

## 8. Unity実装対応表

| 演出・機能要素 | Unity 実装アセット / スクリプト | 概要 |
|---|---|---|
| Black Bismuth 3Dメッシュ | `Assets/UnknownSubstance/BlackBismuthMesh.asset` | `mesh.json`（10,056頂点）を Three.js(Z-up) から Unity(Y-up) へ軸変換・裏表修正した独自メッシュ |
| Cavity（地下空洞）メッシュ | `Assets/Cavity/CavityMesh.asset` | `cavity-mesh.json`（4,080頂点）から生成した Unity メッシュ |
| 材質シェーダー | `Assets/Shaders/BlackBismuth.shader` | URP HLSL による暗色金属ベース、3色薄膜干渉、物理幅エッジ線、3層アナモルフォーシス投影、剥離ワイプ |
| 未知物質演出制御 | `Assets/Scripts/UnknownSubstancePresenter.cs` | マテリアルプロパティ（ノイズ、清掃波、剥離ワイプ、先端発光）および散乱光粒子（`PeelParticles`）の制御 |
| 停止波照射演出 | `Assets/Scripts/StopWavePresenter.cs` | E37 水平スリット展開（220ms）、上下エッジ発光、停止波ビーム照射、通信絶対時刻（`startedAt`）シーク同期 |
| SF計器風HUD | `Assets/Scripts/UIManager.cs` / `AdoptedUISetup.cs` | 四隅コーナーブラケット、上部ヘッダー、中央照準レティクル、0→35→31→65→61→100%進捗スリップゲージ |
| 制御・デバッグUI | `Assets/Scripts/ButtonGamePhaseManager.cs` | 画面左下の単一フィルター切り替えボタン、画面右上のサーバーなしゲーム進行デバッグボタン |
| 大謎判定ロジック | `Assets/Scripts/GameManagerScript.cs` | Step 1(青/90°/45°), Step 2(赤/135°/45°), Step 3(紫/210°/45°)、許容誤差 Yaw ±15°, Elev ±12° のスキャン判定 |
