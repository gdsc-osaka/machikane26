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
| `INTERFERENCE` 開始 | ノイズ表示（FBO色収差・帯状変位） | — |
| `INTERFERENCE_CLEARED` | ノイズ除去演出（清掃波） | 演出完了 → `InterferenceRemovalPresented` |
| 大謎 Step 0〜2 | 妨害線剥離・光粒子散乱（Step ごとに 1 段階消去・スリップ演出） | Step 3 完了 → `FinalPuzzleCompleted` |
| 大謎完了 | 星座演出（ケンタウルス座17星照合・Proxima同定） + 固定座標（RA/DEC） | — |
| `STOP_WAVE_EFFECT_STARTED` | 水平固定HUD展開（220ms）+ 停止波演出（`startedAt`〜`endsAt`） | — |

大謎の角度計測は画像マーカー原点の球座標系で計算し（[ar-tracking-design.md §11](ar-tracking-design.md#11-大謎の角度計測設計マーカー原点の球座標系)）、フィルターはUIボタンの長押し（混色は2ボタン同時長押し）で適用する。各演出の詳細およびタイムラインは [`adopted-presentation-design.md`](adopted-presentation-design.md) を参照。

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

## 8. フィルター操作方式の変更（UIボタン長押し・混色）と物理カードスキャン廃止

### 8.1 経緯（物理カードスキャンの課題と解消）

当初は、参加者が手持ちの物理フィルターカード（`RedFilter`, `BlueFilter`, `PurpleFilter`）をカメラにかざして画像認識する方式を検討していた。
しかし、床の穴の深度マスクや3D未知物質の手前にカードをかざすと、**手前にあるはずのカードが未知物質の背後に隠れて見えなくなる「オクルージョンの逆転」** が発生し、認識率低下やUXの著しい悪化が懸念されていた。
また、タブレット端末でのインカメラ併用案もARCoreとの競合・安定性・姿勢の問題から採用が困難であった。

これに対し、仕様変更により **物理フィルターカードのスキャン方式を完全廃止** することとなった。これにより、オクルージョンの逆転やカメラ競合といったハードウェア・光学上の問題は構造的に根本解消された。

### 8.2 新仕様: UIボタン長押し・同時長押し混色方式

- **基本操作**:
  - 画面UI上にフィルター操作ボタンを配置する。
  - ボタンを **長押し（Press & Hold）** している間、そのフィルターが適用される。
- **混色操作（紫 / PURPLE）**:
  - 色を混ぜる場合は、**2つのボタン（赤＋青）を同時に長押し** する。
  - 大謎 Step 3 では、この同時長押し操作によって紫フィルターを成立させる。
- **実装保留方針**:
  - フィルターに関するUIデザインの詳細（配置・ビジュアル・押下アニメーション等）は現在デザイン待ちであるため、**UIの実装は詳細がブランチに反映されるまで保留** とする。
  - このため、既存の物理フィルターカード認識機能（ReferenceImageLibraryのカード画像、追従処理等）は削除する。
