# AR コンテンツ管理設計

Status: Draft
担当スクリプト: `ARContentsManager`（何を出すか決める）/ `TrackingImagesManager`（どこに・いつ出すか）

## 1. 役割分担

| | ARContentsManager | TrackingImagesManager |
|---|---|---|
| 持つもの | Prefab・マテリアル・画像名とコンテンツの対応表 | マーカールート・コンテンツのインスタンス・表示ポリシー |
| 決めること | ゲーム状態に応じて、どの画像に何を出すか | マーカーの状態に応じて、出すか隠すか |
| 通知 | トラッキングイベントを `GameManagerScript` へ | トラッキングイベントを `ARContentsManager` へ |

コンテンツのインスタンスは **マーカールートの子** として `TrackingImagesManager` が作ります。アンカーを作り直してもマーカールートごと付け替えるので、コンテンツ（アニメーションの途中状態など）は失われません。

## 2. TrackingImagesManager の API（案）

```csharp
// 表示するコンテンツを指定する。マーカーが未発見でも呼べる（発見時に生成）。
// 同じ prefab がすでに出ていれば何もしない（作り直さない）。
GameObject SetContent(string imageName, GameObject prefab, VisibilityPolicy policy = VisibilityPolicy.WhenAnchored);

// コンテンツを外す（マーカールートとアンカーは残す）
void ClearContent(string imageName);

// 生成済みのインスタンスに対して操作する（マテリアル変更・アニメーション開始など）
// まだ生成されていなければ、生成時に実行する
void WithContent(string imageName, Action<GameObject> action);

Transform GetMarkerRoot(string imageName);   // 無ければ null
MarkerMode GetMarkerMode(string imageName);  // Searching / Acquiring / Visible / Holding / Lost
void ResetAll();                             // session 切り替え時。アンカー・インスタンスをすべて破棄
```

### 2.1 保留（マーカー未発見時の指定）

```mermaid
sequenceDiagram
    participant ACM as ARContentsManager
    participant TIM as TrackingImagesManager
    ACM->>TIM: SetContent("earth", noisePrefab)
    Note over TIM: マーカールートが無い → desired["earth"] に保存
    ACM->>TIM: WithContent("earth", 色を変える)
    Note over TIM: pendingActions["earth"] に追加
    Note over TIM: ... マーカー発見 → アンカー作成 → マーカールート作成
    TIM->>TIM: desired["earth"] を生成 → pendingActions を順に実行
    TIM->>ACM: OnMarkerEvent(Anchored, "earth")
```

- 保留する指定は画像名ごとに **最新の 1 つだけ**（`SetContent` を 2 回呼んだら後のものが有効）。
- `WithContent` の保留分は、`SetContent` で別の Prefab に変わったら捨てる。

## 3. 表示ポリシー

| ポリシー | Searching / Acquiring | Visible | Holding | Lost |
|---|---|---|---|---|
| `WhenAnchored`（既定） | 非表示 | 表示 | 表示 | 表示 |
| `WhileImageTracked` | 非表示 | 表示 | 非表示 | 非表示 |
| `AnchoredExceptLost` | 非表示 | 表示 | 表示 | 非表示 |
| `Hidden` | 非表示 | 非表示 | 非表示 | 非表示 |

- 「`Tracking` 以外は非表示」という今の動作は `WhileImageTracked` に当たる。ARCore では画面外に出るたびに消えてしまうので、既定にはしない。
- 表示・非表示は `SetActive` で切り替える。演出でフェードしたい場合は、コンテンツ側にフェード用のコンポーネントを付け、`TrackingImagesManager` はそれを呼ぶだけにする（任意）。

## 4. トラッキングイベント

`TrackingImagesManager` → `ARContentsManager.OnMarkerEvent(MarkerEvent e)` → 必要なものを `GameManagerScript` へ。

| イベント | いつ | 使い道の例 |
|---|---|---|
| `Discovered` | 初めて生観測を受けた | 「そのまま映してください」と表示 |
| `Anchored` | アンカー作成が完了した | 「認識しました」。演出を開始できる |
| `BecameVisible` | Holding/Lost → Visible | |
| `BecameHidden` | Visible → Holding | |
| `TrackingLost` | → Lost | 「周りを映してください」と表示 |
| `Relocated` | 置き直しをした | 演出でごまかす（フェードなど） |
| `Removed` | マーカーが削除された | |

`MarkerEvent` には `imageName`、イベント種別、そのときの `MarkerMode` を入れます。

## 5. ARContentsManager の中身

- 画像名ごとに、ゲーム状態ごとの Prefab を Inspector で設定できるようにする（例: `ContentEntry { imageName, phaseKey, prefab, policy }` の配列）。
- `ApplyPresentation(ArGameState state)` で、状態から「画像名 → (prefab, policy)」を決めて `SetContent` を呼ぶ。毎回全画像ぶん呼んでよい（同じなら何もしない作りなので）。
- 演出の完了（例: ノイズ除去アニメーションの終了）は、コンテンツ側からコールバックで受け、`GameManagerScript` に知らせる。

### 5.1 ScriptableObject であることの注意

- エディタでは Play を止めても、非シリアライズのフィールド（辞書など）が残ることがある。`Init` で必ずクリアする。
- シーン上のオブジェクト（`TrackingImagesManager` など）への参照はアセットに保存できないので、今のように `Init` で受け取る。
- `Destroy` / `Instantiate` は使えるが、インスタンスの生成は `TrackingImagesManager` 側に寄せる（§1）。

### 5.2 チームごとのアセット切り替え（コード内分岐の排除）

チームごとに認識するマーカー画像や表示するコンテンツが異なる場合、C# コード内にチーム判定の `if / switch` を書くのではなく、**`ARContentsManager` の ScriptableObject アセットファイル自体をチームごとに作成・切り替える方針** とする（Q4 確定仕様）。

- 例: `ARContentsManager_TeamA.asset`, `ARContentsManager_TeamB.asset` などのアセットを作成し、インスペクターまたは起動時の初期設定で `GameManagerScript` に割り当てる。
- 各チーム用アセット内で、自チーム専用の画像名とコンテンツ Prefab の対応テーブルを保持する。
- これにより、ロジックコードを変更・肥大化させることなく、アセットの差し替えだけでチームごとの演出や謎解き素材の違いに対応できる。

## 6. AR コンテンツの一覧（ゲーム進行との対応・案）

| 場面 | コンテンツ | 完了時に通知すること |
|---|---|---|
| `INTERFERENCE` 開始 | ノイズ表示 | — |
| `INTERFERENCE_CLEARED` | ノイズ除去演出 | 演出完了 → `InterferenceRemovalPresented` |
| 大謎 Step 0〜2 | 妨害線（Step ごとに 1 段階消える） | Step 3 完了 → `FinalPuzzleCompleted` |
| 大謎完了 | 星座演出 + 座標（RA/DEC） | — |
| `STOP_WAVE_EFFECT_STARTED` | 停止波演出（`startedAt`〜`endsAt`） | — |

大謎の角度計測は画像マーカー原点の球座標系で計算し（[ar-tracking-design.md §11](ar-tracking-design.md#11-大謎の角度計測設計マーカー原点の球座標系)）、物理フィルターカードは動く画像として認識する。

## 7. 床の穴の表現設計（Hole-in-the-Floor）

本アプリでは、**床に穴が開いてその地下にコンテンツが存在するように見せる表現** を採用する（Q5 確定仕様）。

### 7.1 構造とレンダリング

```text
視点 (Camera)
      \
=======遮蔽面 (y=0: Depth Mask)=======       =======遮蔽面 (y=0: Depth Mask)=======
              \                      /
               \                    /
                \                  /
                 +----------------+
                 |   半球オブジェクト   |
                 |   (穴の壁面・底面)  |
                 |                  |
                 |   [地下コンテンツ]  |
                 +------------------+
```

1. **半球（または円筒+底面）オブジェクト**:
   - マーカーの地下方向（マーカーローカル -Y 方向）に半球状のメッシュを配置し、穴の内壁・底面としてテクスチャを描画する。
2. **深度マスク（Occlusion Mask）**:
   - 床面（マーカーローカル y=0）に、中央が円形にくり抜かれた巨大な平面メッシュを配置する。
   - この平面には **深度値（Z-Buffer）のみを書き込み、カラーバッファには何も描画しない URP シェーダー**（ShaderLab: `ColorMask 0`, `ZWrite On`, レンダーキュー `Geometry-1` 等）を適用する。
   - これにより、現実の床面と同じ高さの部分は床のカメラ映像がそのまま残り、くり抜かれた円形部分からのみ地下の半球オブジェクトが見えるようになり、「床に本当に穴が空いている」錯覚を作り出す。
3. **コンテンツの配置**:
   - 地下コンテンツ（球体、星座、妨害線など）は、この半球の内部（ローカル y < 0）に配置する。

### 7.2 未知物質プレハブ構成（Draft07 採用版）

`Assets/Resources/Centaurus_Comparison_Draft07.prefab` および `UnknownSubstance_Only.prefab`:
- **未知物質本体 (`UnknownSubstance_Centaurus_Perspective`)**:
  - 外接球直径 48cm、中心深さ床下 -0.25m。
  - マテリアル: `M_UnknownSubstance.mat` (URP Lit)
  - テクスチャ: BaseColor, Normal, MetallicSmoothness (Metallic + 1-Roughness パック済み), EmissiveMask (ケンタウルス座青白発光)
- **地下空洞 (`SubsurfaceCavity_Draft04`)**:
  - 開口径 80cm（半径 0.40m）に対応する地下空洞壁面・底面。
  - マテリアル: `M_SubsurfaceCavity.mat` (URP Lit)
- **深度マスク (`DepthMask`)**:
  - 内径 0.40m、外径 4.0m の円環メッシュ (`DepthMask_Annulus.asset`)。
  - マテリアル: `DepthMask.mat` (`Custom/DepthMask.shader`, Queue: Geometry-1)。
- **非表示ガイド (`DO_NOT_EXPORT`)**:
  - Blender 制作時の確認用ガイドメッシュ（水準透かし、星ラベル、UI枠線など）は非アクティブ (`SetActive(false)`) に設定。
- **再セットアップ拡張**:
  - `Assets/Scripts/Editor/UnknownSubstanceSetup.cs` (`Assets/Unknown Substance/Setup Materials and Prefab`) によりいつでも一括再構成可能。

## 8. フィルターカード認識とオクルージョン回避設計

### 8.1 課題（オクルージョンによるカードの不可視化）

未知物質（および床の穴の深度マスク）が画面上に3D描画されている状態で、参加者が手持ちのフィルターカードを端末（カメラ）と床の間に差し出すと、**手前にあるはずのカードが未知物質や深度マスクの背後に隠れて見えなくなる問題**（オクルージョンの逆転）が報告されている。
ARエンジンはカメラ映像の上に3Dモデルを上書き描画するため、深度判定のないカメラ映像内の手前物体は、すべて3Dモデルの奥敷きとして扱われてしまう。

### 8.2 iOS側の検討案（自撮り用インカメラ利用）とその評価

iOS側では「外向き（背面）カメラで未知物質を映し、自撮り用（イン）カメラでフィルターカードをスキャンする（重なりを物理的に分ける）」案が検討されている。
しかし、Android / ARCore においては以下の強い技術的・運用的懸念がある：
1. **デュアルカメラの互換性・安定性の低さ**: ARCore が背面カメラストリームを低レベルで排他的に制御するため、同時にインカメラを別ストリームとして開く（Multi-Camera API / WebCamTexture）動作は端末機種依存が極めて強く、サポート外端末でのカメラ競合エラー（DeviceInUse等）やクラッシュ、GPU負荷増大のリスクが高い。
2. **UX・操作姿勢の不自然さ**: タブレットを床の観測孔に向けたまま、画面側のインカメラにカードをかざすと、参加者の手やカードでタブレット画面（UIや未知物質）が隠れてしまい、操作が煩雑になり直感性が損なわれる。

### 8.3 Android側での解決策の提案

単一の背面カメラのまま、安定して問題を回避・解決するアプローチを以下に提案する。

| 案 | 方式 | メリット | デメリット / 考慮点 |
|---|---|---|---|
| **案A（推奨）: 認識と観測の2ステップ化** | ①フィルター装着モード: 一時的に未知物質を非表示（またはフェード）にし、カメラでカードを認識して「装着完了（画面全体に薄いカラーオーバーレイ）」とする。<br>②観測モード: カードをしまった状態で、未知物質を所定角度から覗いてSCANボタンを押す。 | ・カメラ1台で完結<br>・画面をカードで塞がれず、両手で安定して角度を探せる<br>・iOS側のフィルター適用フロー（認識後に保持）と自然に連動 | 1つの画面内で同時にカードをかざしながら覗く体験ではなくなる（ただし操作性は格段に向上） |
| **案B: 画面端ガイド枠方式** | 未知物質（開口径80cm）が映る中央部を避け、画面上部や四隅に「フィルターかざし枠」UIを設け、そこにカードをかざすよう誘導する。 | ・未知物質を表示したままカードをかざせる | 参加者が枠外にかざすと隠れる可能性がある |
| **案C: 大謎中の未知物質の半透明・ワイヤーフレーム化** | 大謎中は未知物質や深度マスクのマテリアルを半透明（ディザ透過やアルファブレンド）にし、手前のカードが透けて見えるようにする。 | ・世界観（解析中・透過中）に合致する | カードの認識精度（コントラスト低下）への影響を実機検証する必要がある |
