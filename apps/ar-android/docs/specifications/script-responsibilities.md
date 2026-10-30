# スクリプトの役割

Status: Review（役割分担はユーザー指定。メソッド名などの詳細は設計段階の案）

スクリプトは `Assets/Scripts/` にあります。

## 1. 全体像

```mermaid
flowchart TD
    subgraph Phase["フェーズ管理 (GameManagerScript とだけやり取りする)"]
        GPM["GamePhaseManager<br/>WebSocket・本番用"]
        BGPM["ButtonGamePhaseManager<br/>UIボタン・デバッグ用"]
    end
    GMS["GameManagerScript<br/>(頂点)"]
    ACM["ARContentsManager"]
    TIM["TrackingImagesManager"]
    UIM["UIManager"]

    GPM <--> GMS
    BGPM <--> GMS
    GMS --> ACM
    ACM --> TIM
    GMS --> UIM
    TIM -. "トラッキングイベント" .-> ACM
    ACM -. "トラッキングイベント" .-> GMS
```

- 実線: 呼び出し（上位 → 下位）。
- 点線: イベント通知（下位 → 上位）。
- **兄弟どうしや、階層を飛ばした呼び出しはしない**（例: `GamePhaseManager` が `TrackingImagesManager` を直接触らない）。
- 初期化は既存コードと同じく、親が子の `Init(親)` を呼ぶ形にする。

## 2. フェーズ管理（GameManagerScript とだけやり取りする）

### 2.1 ButtonGamePhaseManager（[ButtonGamePhaseManager.cs](../../Assets/Scripts/ButtonGamePhaseManager.cs)）

- UI のボタンでフェーズを変える。
- サーバーと通信しないで動作確認するための **デバッグ用**。
- **リリース時には削除する**。
  - 削除しても他のスクリプトがコンパイルエラーにならないように、`GameManagerScript` からの参照は「無くてもよい（null 可）」にする。
  - ボタン UI も `ButtonGamePhaseManager` 側の子オブジェクトにまとめ、一緒に消せるようにする。
- `GamePhaseManager` と同じ `GameManagerScript` の API だけを使う。デバッグ専用の裏口 API は作らない（本番と同じ経路を試すため）。
- 物理マーカーカードなしでもフィルター切り替えテストができる `toggleFilterButton` を備える。

### 2.2 GamePhaseManager（[GamePhaseManager.cs](../../Assets/Scripts/GamePhaseManager.cs)）

- WebSocket で Game Server と通信する。
- サーバーからの指示（`STATE_SYNC`、`INTERFERENCE_STARTED` など）やゲームの流れに従って、`GameManagerScript` の API を呼んでフェーズを変える。
- `GameManagerScript` が出すイベント（例: ノイズ除去演出の完了、大謎の完了）を受けて、サーバーへメッセージを送る。
- 接続・`CLIENT_HELLO`・再接続・`STATE_SYNC` の手順もここが担当する。
- 詳細は [protocol-integration.md](protocol-integration.md)。

## 3. GameManagerScript を頂点とする、ゲーム状態の管理以外の部分

### 3.1 GameManagerScript（[GameManagerScript.cs](../../Assets/Scripts/GameManagerScript.cs)）

- `GamePhaseManager`（または `ButtonGamePhaseManager`）に対して、フェーズの管理に便利な関数・プロパティ・public 変数を用意する。
- 管理者がサーバーからゲームの状態を **強制的に変えられる** ように、状態を柔軟に変えられる作りにする。
  - 「順番に 1 つずつ進む」前提にしない。どの状態からどの状態へでも移れる（戻る・飛ばすも含む）。
  - 「目標の状態を丸ごと渡すと、今の表示との差分を反映する」API を中心にする（[game-state-design.md](../design/game-state-design.md)）。
- 子（`ARContentsManager` / `UIManager`）への指示と、子からのイベントの集約を行う。
- フィルター状態（`CurrentFilter`）の管理（UI長押しボタンからの適用。物理カードスキャンは廃止）。

#### 3.1.1 ARContentsManager（[ARContentsManager.cs](../../Assets/Scripts/ARContentsManager.cs)）

- AR 画面に出す 3D オブジェクト（Prefab）やマテリアルなどを持つ。
- ゲームの状態に応じて、どの画像にどのコンテンツを出すかを決め、`TrackingImagesManager` に指示する。
- チームごとにマーカーやコンテンツが異なる場合、**チームごとの `ARContentsManager` アセット（ScriptableObject）をインスペクターで切り替える** ことにより、コード内にチーム別の条件分岐を作らずに済む設計とする。
- `TrackingImagesManager` から受けたトラッキングのイベント（マーカー発見・配置完了・見えた／見えなくなった など）を、`GameManagerScript` に知らせる。
- 現在は `ScriptableObject`。エディタ上では Play を止めても非シリアライズのフィールドが残ることがあるので、`Init` で辞書などを必ずクリアする。

##### 3.1.1.1 TrackingImagesManager（[TrackingImagesManager.cs](../../Assets/Scripts/TrackingImagesManager.cs)）

- トラッキング画像の発見。
  - 床に固定された観測孔マーカー（`augmented-images-earth`）の画像認識を担当する。
  - **物理フィルターカードのスキャン機能は削除**（フィルターはUIボタン長押し方式へ変更されたため、手持ち動的カードの画像認識は行わない）。
- AR Foundation が生成する **`ARTrackedImage.transform` の直下の子要素** としてマーカールートを配置・追従させる（実機検証により当初方式を正式採用）。
- 画像をトラッキングしていないときも、しているときも、`ARContentsManager` からの **表示コンテンツの変更を受け付ける**。
  - マーカールートがまだ無いときに受けた指示は保留し、マーカールートができたときに反映する。
  - 画像認識中（`Tracking`）のみコンテンツを表示し、画面外では非表示とする。
- 観測孔マーカーのトラッキング状態を判定する `IsObservationHoleTracked` を提供。
- 詳細は [ar-tracking-design.md](../design/ar-tracking-design.md) と [ar-content-management.md](../design/ar-content-management.md)。

#### 3.1.2 UIManager（[UIManager.cs](../../Assets/Scripts/UIManager.cs)）

- 画面に出す文字情報など、Canvas を使った演出・参加者向け案内の管理。
- SF計器風HUDレイアウトの統括（四隅コーナーブラケット、中央照準レティクル、上部ステータスバー）。
- 進捗スリップゲージ（0% → 35% → 31% → 65% → 61% → 100%）のアニメーション表示制御。
- フェーズの状況（観測・分析・干渉警告/ノイズ・解除・大謎 Step 案内・停止波発信）、観測孔認識状態、装着中フィルター（赤・青・紫）、目標星間座標の表示を担当。
- カメラ姿勢と正解目標角度（方位角 ±15°、仰角 ±12°）のリアルタイム照合、SCAN ボタン押下時の正誤判定結果トースト表示。
- 将来的なフィルターUI（ボタン長押しでフィルター適用、2ボタン同時長押しで混色）の表示・入力を担当予定。ただしデザインの詳細がブランチに上がるまではUI実装を保留し、画面左下の単一トグルボタン（Red/Blue/Purple/None）で色ハイライト表示を行う。
- デバッグ用の生トラッキング数値（`DiagnosticsHUD`）は本番参加者UIから除外されている。
- 通信仕様に従い、AR 端末側での `teamId` 手動入力機能（受付 UI）はデバッグ用・オフライン用も含めて実装しない（Staff Web 側での端末割り当て、およびサーバーからの `STATE_SYNC` / `CLIENT_HELLO_RESULT` で自動的に確定する）。

#### 3.1.3 UnknownSubstancePresenter（[UnknownSubstancePresenter.cs](../../Assets/Scripts/UnknownSubstancePresenter.cs)）

- 未知物質（Black Bismuth）および地下空洞（Cavity）の演出表示制御を担当。
- `ARContentsManager` が観測孔マーカー上にインスタンス化した Prefab（`UnknownSubstanceAdopted.prefab`）にアタッチされる。
- マテリアルパラメータ（`BlackBismuth.shader`）のリアルタイム制御：
  - 干渉ノイズ強度（`_NoiseAmount`）、色収差グリッチ
  - 干渉除去波のアニメーション（`_OfflineMode = 2`、`_EffectTime`、`PlayNoiseRemovalAnimation` によるノイズ減衰消去）
  - 干渉解除直後の共鳴パルス演出（`_OfflineMode = 3`、6.5秒タイムライン）
  - 小謎（Step 1 未着手）での RED フィルター×方位角 210° 観測時の赤強発光（`_HotGlow` / `_SmallPuzzleGlow`、時定数平滑化制御）
  - 3層アナモルフォーシス投影（青 90°・赤 135°・紫 210°、仰角 45°）
  - 大謎 Step 完了時の剥離ワイプ（`_PeelA`, `_PeelB`）および先端白発光（`_PeelGlow`）
  - 大謎 Step 3 剥離スキャン中の星図伝播・内部光散乱イグニッション演出（`_OfflineMode = 6`、`_Step3Progress`、2.8秒間）および同定完了発光（`_OfflineMode = 4`、`_ConstellationEmission`）
  - E39 フィナーレ停止波ビーム吸収（`_StopWaveAbsorption`）および鎮静化・白色化浄化結晶（`_StabilizedProgress`）
- 剥離光粒子パーティクルシステム（`PeelParticles`）の散乱・消滅制御。

#### 3.1.4 StopWavePresenter（[StopWavePresenter.cs](../../Assets/Scripts/StopWavePresenter.cs)）

- E37 フィナーレ停止波照射演出の制御を担当。
- `StopWaveOverlay` UI キャンバス上に構築され、画面水平スリット展開（0〜220ms）、上下発光エッジライン、中央チャージコア、マゼンタ停止波ビーム（5.4s〜）の照射アニメーションを実行。
- 通信イベント `STOP_WAVE_EFFECT_STARTED` の絶対時刻タイムスタンプ（`startedAt`）に基づき、途中参加や再同期時でもミリ秒単位のシーク再生が可能。

## 4. 既存スクリプトとの差分（実装時の注意）

| `GameManagerScript` | 状態管理の頂点 | `ApplyState` による冪等な状態反映、固定座標（Preloaded Coordinates）の管理、大謎スキャン判定、イベント集約、フィルター状態管理 |
| `GamePhaseManager` | WebSocket 実通信担当 | `Network.GameServerClient` による生 WebSocket 接続、HELLO 認証、状態同期、イベント中継 |
| `ButtonGamePhaseManager` | デバッグ用ボタン UI | サーバー不在時でもゲーム全体（観測開始→大謎→停止波→クリア→リセット）を進行可能にする右上ボタン、画面左下フィルター切り替えボタン |
| `ARContentsManager` | ScriptableObject による Prefab 管理 | チームごとのアセット切り替えに対応、ゲーム進行に応じた Prefab の決定、生成インスタンスへの状態同期 |
| `TrackingImagesManager` | ARTrackedImage 子要素方式 | AR Foundation 生成の Transform 直下にマーカールートを配置。観測孔マーカーのみ追従（カードスキャン削除）、画像トラッキング中のみ表示 |
| `UIManager` | 参加者向け本番UI表示 | SF計器風HUD（四隅ブラケット・中央レティクル・進捗スリップゲージ・大謎角度判定・トースト表示）の統括 |
| `UnknownSubstancePresenter` | 3D演出制御 | Black Bismuthシェーダー制御、干渉除去波アニメーション、共鳴パルス、小謎RED×210°強発光、3層アナモルフォーシス表示、Step 3星図伝播イグニッション、剥離ワイプと光粒子散乱、停止波吸収・鎮静化 |
| `StopWavePresenter` | フィナーレ停止波演出 | 水平固定スリット展開、マゼンタ停止波ビーム照射、通信絶対時刻シーク同期、固定座標動的表示 |
| `ARLightEstimator` | 環境光の推定 | 光の推定を `Directional Light` に反映 |
