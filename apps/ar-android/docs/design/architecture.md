# 全体アーキテクチャ

Status: Draft

役割の定義は [script-responsibilities.md](../specifications/script-responsibilities.md) を参照。ここでは構成・初期化・データの流れを書きます。

## 1. クラス構成

```mermaid
classDiagram
    class GameManagerScript {
        +ArGameState CurrentState
        +ApplyState(ArGameState target)
        +SetPhase(GamePhase phase)
        +SetFilter(FilterType filter)
        +StartInterference()
        +ClearInterference()
        +SetFinalPuzzleStep(int step, string overrideRequestId)
        +RevealCoordinates()
        +PrepareFinalTransmission()
        +ScheduleStopWave(DateTimeOffset startedAt, DateTimeOffset endsAt)
        +ResetForNewSession(string sessionId, string teamId)
        +event InterferenceRemovalPresented
        +event FinalPuzzleCompleted
        +event MarkerStateChanged
    }
    class GamePhaseManager {
        -ClientWebSocket socket
        +Tick()
        +Connect()
    }
    class ButtonGamePhaseManager {
        +Init(GameManagerScript)
    }
    class ARContentsManager {
        +Init(GameManagerScript, TrackingImagesManager)
        +ApplyPresentation(ArGameState state)
        +OnMarkerEvent(MarkerEvent e)
    }
    class TrackingImagesManager {
        +Init(ARContentsManager)
        +SetContent(string imageName, GameObject prefab, VisibilityPolicy policy)
        +ClearContent(string imageName)
        +GetMarkerRoot(string imageName) Transform
        +ResetAll()
    }
    class MarkerTracker {
        <<per image, plain C#>>
        +MarkerMode Mode
        +Transform Root
        +Tick(float dt)
    }
    class UIManager {
        +Init(GameManagerScript)
        +ShowMessage(string)
        +UpdateDiagnostics(DiagnosticsSnapshot)
    }
    GamePhaseManager --> GameManagerScript
    ButtonGamePhaseManager --> GameManagerScript
    GameManagerScript --> ARContentsManager
    GameManagerScript --> UIManager
    ARContentsManager --> TrackingImagesManager
    TrackingImagesManager --> MarkerTracker
```

メソッド名は案です。実装時に決めたらこの図も更新してください。

## 2. シーン階層（実行時）

```text
XR Origin
├─ Camera Offset
│  └─ Main Camera
└─ Trackables                        … AR Foundation が自動生成
   ├─ ARTrackedImage (earth)         … AR Foundation が毎フレーム追従
   │  └─ MarkerRoot:earth            … ARTrackedImage 直下の子要素 (localPosition = 0, identity)
   │     └─ <Content Instance>       … ARContentsManager が指定した Prefab (未知物質・深度マスク等)
   └─ ARPlane ...                    … 水平面 (床の高さ参照用)
```

ポイント:
- 実機検証を経て **ARTrackedImage 直接子要素方式** を正式採用（[ar-tracking-design.md](ar-tracking-design.md)）。オドメトリと画像認識の乖離によるドリフトを構造的に排除。
- 物理フィルターカードのスキャン機能は廃止され、床に置かれた観測孔マーカー（earth）のみを追従対象とする。
- フィルター適用は UI 上のボタン長押し（2ボタン同時長押し混色）によって行われる。

## 3. 初期化の順番

```mermaid
sequenceDiagram
    participant GMS as GameManagerScript
    participant GPM as GamePhaseManager
    participant BGPM as ButtonGamePhaseManager
    participant UIM as UIManager
    participant ACM as ARContentsManager
    participant TIM as TrackingImagesManager

    GMS->>UIM: Init(this)
    GMS->>ACM: Init(this, TIM)
    ACM->>TIM: Init(this)
    alt デバッグ (BGPM が設定されている)
        GMS->>BGPM: Init(this)
    end
    GMS->>GPM: new GamePhaseManager(this) / Connect()
    GMS->>ACM: ApplyPresentation(初期状態)
```

- 子の準備が終わってからフェーズ管理を動かす（イベントの取りこぼし防止）。
- `TrackingImagesManager.OnEnable` で `trackablesChanged` を購読する現在の方式は維持。ただし `Init` より先にイベントが来る可能性があるので、`arContentsManager` が null の間に来たイベントは保留するか、`Init` 時に既存の `trackables` を走査する。

## 4. データの流れ

### 4.1 サーバー → 表示

```mermaid
sequenceDiagram
    participant S as Game Server
    participant GPM as GamePhaseManager
    participant GMS as GameManagerScript
    participant ACM as ARContentsManager
    participant TIM as TrackingImagesManager
    S->>GPM: INTERFERENCE_STARTED
    GPM->>GMS: StartInterference()
    GMS->>GMS: CurrentState を更新
    GMS->>ACM: ApplyPresentation(state)
    ACM->>TIM: SetContent("earth", noisePrefab, AlwaysWhenAnchored)
    Note over TIM: マーカー未発見なら保留、発見時に生成
```

### 4.2 トラッキング → ゲーム

```mermaid
sequenceDiagram
    participant TIM as TrackingImagesManager
    participant ACM as ARContentsManager
    participant GMS as GameManagerScript
    participant UIM as UIManager
    TIM->>ACM: OnMarkerEvent(Anchored, "earth")
    ACM->>GMS: MarkerStateChanged("earth", Anchored)
    GMS->>UIM: ShowMessage("マーカーを認識しました")
```

### 4.3 演出完了 → サーバー

```mermaid
sequenceDiagram
    participant ACM as ARContentsManager
    participant GMS as GameManagerScript
    participant GPM as GamePhaseManager
    participant S as Game Server
    ACM->>GMS: ノイズ除去演出が完了
    GMS-->>GPM: event InterferenceRemovalPresented
    GPM->>S: INTERFERENCE_REMOVAL_PRESENTED
```

## 5. フレーム内の処理順

| 順 | 処理 | 場所 |
|---|---|---|
| 1 | 受信メッセージをキューから取り出して処理 | `GameManagerScript.Update` → `GamePhaseManager.Tick()` |
| 2 | `trackablesChanged` による画像の追加・更新 | AR Foundation のコールバック（観測値をバッファに積むだけ） |
| 3 | 補正の計算と MarkerRoot の更新 | `TrackingImagesManager.LateUpdate`（カメラ姿勢が確定した後） |
| 4 | 診断 HUD の更新 | `UIManager`（数フレームに 1 回でよい） |

観測値の処理（Raycast 含む）はコールバック内で済ませ、MarkerRoot を動かすのは `LateUpdate` に一本化します（1 フレームに複数回動かさないため）。
