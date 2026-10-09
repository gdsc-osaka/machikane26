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

## 6. AR コンテンツの一覧（ゲーム進行との対応・案）

| 場面 | コンテンツ | 完了時に通知すること |
|---|---|---|
| `INTERFERENCE` 開始 | ノイズ表示 | — |
| `INTERFERENCE_CLEARED` | ノイズ除去演出 | 演出完了 → `InterferenceRemovalPresented` |
| 大謎 Step 0〜2 | 妨害線（Step ごとに 1 段階消える） | Step 3 完了 → `FinalPuzzleCompleted` |
| 大謎完了 | 星座演出 + 座標（RA/DEC） | — |
| `STOP_WAVE_EFFECT_STARTED` | 停止波演出（`startedAt`〜`endsAt`） | — |

具体的な見た目や、filter 認識・角度計測の方法は未決（[open-questions.md](../open-questions.md)）。
