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

#### 3.1.1 ARContentsManager（[ARContentsManager.cs](../../Assets/Scripts/ARContentsManager.cs)）

- AR 画面に出す 3D オブジェクト（Prefab）やマテリアルなどを持つ。
- ゲームの状態に応じて、どの画像にどのコンテンツを出すかを決め、`TrackingImagesManager` に指示する。
- チームごとにマーカーやコンテンツが異なる場合、**チームごとの `ARContentsManager` アセット（ScriptableObject）をインスペクターで切り替える** ことにより、コード内にチーム別の条件分岐を作らずに済む設計とする。
- `TrackingImagesManager` から受けたトラッキングのイベント（マーカー発見・配置完了・見えた／見えなくなった、マーカー角度更新イベント `OnMarkerAngleUpdated` など）を、`GameManagerScript` に知らせる。
- 現在は `ScriptableObject`。エディタ上では Play を止めても非シリアライズのフィールドが残ることがあるので、`Init` で辞書などを必ずクリアする。

##### 3.1.1.1 TrackingImagesManager（[TrackingImagesManager.cs](../../Assets/Scripts/TrackingImagesManager.cs)）

- トラッキング画像の発見。
  - 床や壁に固定された通常マーカーだけでなく、大謎で参加者が手持ちで動かす **物理フィルターカード** の画像認識も担当する。
- マーカーとカメラの相対角度計測（球座標系：方位角・仰角・距離）と、急激なブレを防ぐ移動平均（[AngleMovingAverage.cs](../../Assets/Scripts/Tracking/AngleMovingAverage.cs) による円周移動平均）フィルタリングを行い、`OnMarkerAngleUpdated` イベントで通知する。
- 必要に応じて Anchor を置く・消す（固定マーカーはアンカーで保持。動くフィルターカードはアンカー固定せず追従）。
- 画像に追従する、**Transform だけを持つ GameObject**（以下「マーカールート」）の生成。
- ローパスフィルタ・外れ値処理・床面への Raycast などの位置補正。
- 画像をトラッキングしていないときも、しているときも、`ARContentsManager` からの **表示コンテンツの変更を受け付ける**。
  - マーカールートがまだ無いときに受けた指示は保留し、マーカールートができたときに反映する。
- 詳細は [ar-tracking-design.md](../design/ar-tracking-design.md) と [ar-content-management.md](../design/ar-content-management.md)。

#### 3.1.2 UIManager（[UIManager.cs](../../Assets/Scripts/UIManager.cs)）

- 画面に出す文字情報など、Canvas を使った演出の管理。
- マーカーとの相対角度・距離情報（移動平均適用済み）のディスプレイ表示。
- 診断 HUD の表示先もここに置く（表示内容は [diagnostics.md](../design/diagnostics.md)）。
- 通信仕様に従い、AR 端末側での `teamId` 手動入力機能（受付 UI）はデバッグ用・オフライン用も含めて実装しない（Staff Web 側での端末割り当て、およびサーバーからの `STATE_SYNC` / `CLIENT_HELLO_RESULT` で自動的に確定する）。

## 4. 既存スクリプトとの差分（実装時の注意）

| スクリプト | 現状 | 設計上の変更点 |
|---|---|---|
| `GameManagerScript` | 古いイベント名（`UNKNOWN_SIGNAL_RECEIVED` など）の空メソッド | 現在のメッセージカタログに合わせた API に置き換える。マーカー角度イベントを `UIManager` に伝達 |
| `GamePhaseManager` | 古い送信イベント名（`FILTER_CHANGED` など）の空メソッド。`new` で生成 | WebSocket 実装を追加。受信は別スレッドなのでメインスレッドに戻す仕組みが必要 |
| `ButtonGamePhaseManager` | `Init` のみ | ボタンから `GameManagerScript` の API を呼ぶ |
| `ARContentsManager` | 画像の Transform の子に Prefab を直接生成 | どのコンテンツを出すかの決定に専念。マーカー角度更新イベントの中継 |
| `TrackingImagesManager` | 画像の子にコンテンツを置き、`Tracking` 以外で非表示 | マーカー角度計測・円周移動平均フィルタリング実装。アンカー + マーカールート + 補正の方式に変更予定 |
| `UIManager` | マーカー角度のディスプレイ表示（詳細/通常表示切り替え対応） | 文字演出・診断 HUD（teamId入力UIは作らない） |
| `ARLightEstimator` | 光の推定を `Directional Light` に反映 | 変更なし（上の階層図には含めない独立した部品） |
