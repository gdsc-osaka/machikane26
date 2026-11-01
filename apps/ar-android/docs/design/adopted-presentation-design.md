# PR31 採用版演出の Unity 移植設計

Status: Review  
参照先行実装: `apps/ar-ios/previews/adopted/` (PR31 固定 SHA: `15ce6ca1f20872a9273d2f400fa84a50aa490c41`)  
通信プロトコル原典: `packages/protocol` 最新仕様  

---

## 1. 概要と移植目的

先行して `apps/ar-ios/previews/adopted/` にて WebGL2 + JavaScript (ES Modules) + GLSL 300 es で制作・検証された全編13区間の採用演出を、Android（Unity 6 / AR Foundation / URP）へ移行するための技術仕様および実装設計です。

本ドキュメントは、一時共有された引き継ぎ資料（`Android-PR31-Handoff-Docs`）の技術要件と知見を体系化し、Unity のアーキテクチャに適合させたものです。

---

## 2. 【重要】アナモルフォーシス投影と未知物質オブジェクトの構造設計

### 2.1 メッシュ置き換え不要のプロジェクター投影設計
大謎のアナモルフォーシス（トリックアート）演出は、特定の方位・仰角からカメラを向けた瞬間に、多面体結晶の凹凸表面に散らばった線や弧がピタッと結像する表現です。

- **3Dオブジェクト（メッシュ）の役割**:
  - `mesh.json` からインポートされた未知物質メッシュは**凹凸形状を提供する立体スクリーン**です。
  - メッシュのテクスチャや頂点に特定角度用の模様が固定的に焼き込まれているわけではありません。
- **シェーダーによるリアルタイム投影**:
  - 模様（Pattern A: 青、Pattern B: 赤、Pattern C: 紫/ケンタウルス座）は、シェーダー（`BlackBismuth.shader`）内部の仮想プロジェクターによってリアルタイムに投影されています。
  - プロジェクターの基底方位（`_YawA`, `_YawB`, `_YawC`, `_ElevationDeg`）によって結像角度が決まります。
  - したがって、**未知物質の3Dオブジェクト（メッシュ）自体を新しいものに置き換える必要はありません**。

### 2.2 本番確定目標角度の適用状況
PR31プレビュー時点の角度（0°/60°/120°）から、正本（`packages/protocol/docs/game-flow.md`）および PR #35 で確定した本番角度へ更新済みです。

- **Step 1 (青)**: `Yaw 90° / Elevation 45°`（許容誤差: Yaw ±15° / Elevation ±12°）
- **Step 2 (赤)**: `Yaw 135° / Elevation 45°`（許容誤差: 同上）
- **Step 3 (紫)**: `Yaw 210° / Elevation 45°`（許容誤差: 同上）
- `BlackBismuth.shader` の初期プロパティおよび `GameManagerScript.TryScanFinalPuzzle` の判定ロジックに上記の本番値が反映されています。
- 微調整が必要な場合も、マテリアルインスペクター上の投影パラメータやUV補正値を調整するだけで対応可能です。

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
- 現行Unity実装は、観測孔マーカー原点からカメラまでの距離を `GameManagerScript` から `UnknownSubstancePresenter` に渡し、`_SubstanceProjectorDistance` に反映する。iOSの採用版と同じく有効値を0.5〜2.5mに制限し、無効値は1.1m、トラッキング喪失中は最後の値を保持する。床下の物体中心までの距離へ置き換えない。角度によるSCAN判定とは独立している。実機での結像は未検証。
- **Layer C (PURPLE)**: ケンタウルス座の17星・16辺。旧原版の数式 `q = dot(r, (0, -0.707106781, 0.707106781))` を完全維持。
- 現行シェーダーはiOSの `Sources/Resources/adopted-surface.metal.txt` の模様座標と線・星の接続を使用する。フィルター色ごとに別の一層だけを描くのではなく、剥離前は三層を重ねて同じフィルター色で照らす。GREENとYELLOWも採用版の色で描く。

### 4.3 剥離アニメーションと光粒子散乱
- **出典**: `previews/adopted/revised/renderer.js`, `revised/E22.js`
- **ワイプ消去**: 剥離進行度 `peel`（0.0→1.0）に応じた幾何線・円弧の消去ワイプ。
- **先端発光 (`peelGlow`)**: ワイプの消失先端で局所的に白く高輝度に発光。
- **光粒子散乱**:
  - iOS同梱の `adopted-peel-points.json` を共有し、0.5〜2.5mの距離別サンプルを補間する。
  - A/Bの消失先端から最大64粒子を出し、位置・寿命・大きさ・色の変化をiOS実装に合わせる。Step 3では剥離粒子を出さない。
  - 初回表示または剥離中の連続SCANを抑止する。初回0.45秒の待機後、全Stepを2.8秒で描画する。

### 4.4 異常干渉ノイズ・復旧・床下穴（Cavity）
- **出典**: `previews/adopted/opening/scene.js`, `opening/postprocess.js`, `opening/cavity.js`
- **URP ポストプロセス / Render Pass**:
  - 全画面 FBO に対する帯状 UV 変位と赤/シアンの色収差（Chromatic Aberration）。
  - 基底信号の視認性（最低0.55）を維持。
  - `InterferenceRenderFeature` はカメラ色をURPの描画パス内で取得して合成し、UIやカメラのTransformを変更しない。PC・Mobile両Rendererに設定する。Editorでは上下の異なる検証画像を用い、合成前後の向きを確認した。実機のカメラ・GPUは未検証。
- **清掃波**:
  - メッシュ中心からの球状半径 `cleanRadius` を広げ、復旧した領域から順にシェーダー内で収差・変位を打ち消す。
- **床下穴（Cavity）**:
  - `Assets/Prefabs/UnknownSubstanceAdopted.prefab` に深度マスク（内径0.4m、外径4.0m）と幅0.015mの境界線を配置する。
  - `AdoptedCavity.shader` はiOSの内壁着色・深度減衰・出現・干渉を移植し、両面描画する。

### 4.5 進捗ゲージとスリップ演出
- **出典**: `previews/adopted/revised/progress-hud.js`, `revised/E23.js`
- **確定進捗**: Step 1 = 35%, Step 2 = 65%, Step 3 = 100%。
- **スリップ演出**:
  - 表示値だけが 35%→31%、65%→61% と最大 4% 一時的に低下し、次のスキャンで回復・前進。
  - 追跡中かつ次の目標角度から外れている間のみ、6.5秒あたり4%低下させる。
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
- Android本番はiOSと同一の同梱JS・画像をネイティブWebViewで描画する。Editorは同じJSを30fps・960×540で事前描画した `tools/stopwave/adopted-scene.mp4` を再生し、時刻同期と終了後3秒の残光を再現する。動画はAndroid APKには含まれない。`node tools/stopwave/render-video.mjs` で再生成でき、Chromeとlibx264対応ffmpegが必要。Editorの圧縮映像と実機WebViewでは解像度・画質が異なる。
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

### 4.9 フィルターUI（ResonanceInjectorView 仕様）
- **出典**: iOS PR #35 (`ResonanceInjectorView.swift`, `ProductionInteraction.swift`, `filter-lab.html`)
- **配置とノード構成**:
  - 画面最下部に幅 352pt のオープンレールを配置。
  - 4つの光チャンネル: `RED`, `BLUE`, `YELLOW`, `GREEN`（直径40ptの円形枠、中央発光ドット、英字ラベル）。
  - タッチ中（アクティブ）は 0.87 倍にスケール縮小し、中央ドットが拡大。
- **操作方式（マルチタッチ長押し形成）**:
  - 各ノードを **1.35秒間長押し** するとフィルター膜が形成される。
  - **混色（PURPLE）**: 「RED」と「BLUE」のノードを2本指で同時に長押しすることで減法混色により **PURPLE** が形成される。
  - 指を離すと 300ms でリセットされ、以前に適用された色は引き継がない。
- **視覚演出（チャージ〜膜接近・通過）**:
  - 長押し中（0〜1.35秒）: ノードから画面中央へ光粒子・パルスが吸い上げられ、四角い膜（初期サイズ26%）が下から上へ充填される。
  - 完成時（1.35秒到達）: 四隅ロック点灯とプリズム状の白い閃光（`prism`）。
  - 接近・通過（0.48秒）: 膜が手前へ向かって急速に拡大し、カメラ画面全体を通り抜ける。
  - 通過後: カメラ映像全体および未知物質・模様にフィルター色が定着し、大謎スキャン用フィルター状態としてセットされる。
- `OpticalFilterOverlay.shader` はiOSのチャンネル透過率を0.55乗し、0.55の強さで背景に乗算する。形成中は膜の矩形内だけ新しい透過率を使い、同じ範囲で物質のフィルターも切り替える。`OpticalFilterGlow.shader` は同じ範囲に薄い放射状ティントを加える。
- `ProductionHudLayout` は既存の巨大なデバッグHUDを隠し、通知、開閉式フィルターレール、SCAN、設定を本番画面に近い構成へ配置する。狭い画面では進捗表示を上段へ移す。`OpticalFilm.shader` と `OpticalSupplyGraphic` が膜とノードからの光を描く。

### 4.10 初回着色のスクリーン空間展開
- **出典**: iOS PR #35
- 未知物質の幾何中心を画面に投影したスクリーン座標を起点とし、画面上の同心円状の距離から展開。
- 端末の姿勢や距離を変えても、穴と物質の中央からきれいに広がるようシェーダーを展開制御する。

### 4.11 小謎の赤発光演出（方位判定のみ・仰角不問）
- **出典**: iOS PR #35
- 正しい方位（Yaw 210°付近）を向けた際に、結晶が赤く強発光する演出。
- 大謎SCAN判定（仰角45°が必須）とは明確に分離し、**仰角を条件に含めない**演出専用ハイライトとして動作させる。

### 4.12 65〜100%での結晶内部散乱と星座線光
- **出典**: iOS PR #35
- 大謎進捗 65〜100%（Step 3中）において、星の位置を維持しながら結晶内部の控えめな光散乱と、星座線を伝う光のパルス演出を追加する。

### 4.13 停止波HUD展開時の同定フェードと星図描画停止
- **出典**: iOS PR #35
- 停止波HUD展開開始後 **0.32秒** で星図同定表示を滑らかにフェードアウト。
- フェード完了後は星図の位置投影計算およびシェーダーの同定模様計算（mode 7相当）を停止し、不要なGPU/CPU負荷をカットする。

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

### 7.2 後日受入・追加検証項目
- [ ] **UIフィルター長押し・膜接近演出の実装**: PR #35 の `ResonanceInjectorView` 仕様（4ノードレール、1.35秒チャージ、赤＋青混色PURPLE、膜の拡大接近・全画面色残り）の正式実装と受入
- [ ] **追加演出のUnity統合**: 初回着色のスクリーン空間展開、小謎の赤発光演出（方位判定のみ）、65〜100%での結晶内部散乱・星座線光、停止波HUD開始時の同定フェード
- [ ] **管理WebSocketと参加QR表示**: PR #34 / #36 の管理接続（`/ws/device-control`）、参加用QR描画、`CONNECTED`/`READY` 報告フローの統合
- [ ] **実機AR描画性能と発熱計測**: Android実機（ARCore）での30fps以上維持、発熱・メモリリークの監視（実機ビルド時に実施）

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

## 2026-10-31 演出移植レビューの補修

参照元は `../../../ar-ios/MachikaneAR.swiftpm/Sources/Game/OfflineVisualTimeline.swift`、同 `Sources/Resources/adopted-surface.metal.txt` の `project_uv`、同 `Sources/UI/NativeStopWaveHUD.swift`。物体の寸法・星座形状・正解角度を新しく決めず、既存の採用版へ合わせる。

- 65〜100%の点火は `UnknownSubstancePresenter.CoPeel(3)` の2.8秒が所有し、進捗UIも同じ時間とイージングを使う。受理済みsnapshotが途中で届いても点火をmode 4で上書きしない。
- 初回snapshotで既に完了した剥離は再演せず、同定待ち／同定済みの状態へ復元する。共鳴・ノイズ除去・剥離が `_EffectTime` を同時に更新しないようにする。
- フィナーレ予約だけでは同定を消さず、HUDの実開始から0.32秒で消す。フェード後はmode 5で星座グラフ評価を止める。
- 干渉入力には `_CameraOpaqueTexture` を使用する。URPの `requiresColorTexture` をカメラで有効にする（[Unity公式API](https://docs.unity.cn/Packages/com.unity.render-pipelines.universal%4017.0/api/UnityEngine.Rendering.Universal.UniversalAdditionalCameraData.html)）。カメラ映像と不透明な3D物体が対象で、Canvas UIそのものの歪みを保証するものではない。
- 小謎はRED＋方位210°の既存条件を維持し、面の一様な赤発光より彫刻模様の白熱コアを強調する。Step 3の星は伝播・瞬間フラッシュ・回折光で表現する。
- 停止波の最終画面はHUD内で保持し、セッションリセットで解除する。この時点の停止波はUnityネイティブ再構成。後述の録画レビュー補修で、Androidを採用JSへ接続した。

`tests/visual/run.ps1` は実際のUnknownSubstancePresenterとArGameStateをコンパイルし、Unity境界のみスタブ化して15項目を確認する。これはタイムラインの競合・同期・リセットの検証であり、URP GPUシェーダーやAndroid実機の見た目評価の代わりにはならない。

## 2026-10-31 録画レビュー後の採用HUD統合

Android停止波は `Assets/StreamingAssets/StopWaveHUD/` の採用JS・画像をJava WebView経由で表示する。Unity再構成はEditor Gameビューおよびエラー時のフォールバックとして残す。Editorでは別ブラウザーで同じ採用版をプレビューできる。構成・実施した検証・実機未確認項目は [補修記録](../experiments/2026-10-31-unity-recording-follow-up.md) を参照。
