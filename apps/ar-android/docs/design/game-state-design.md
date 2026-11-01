# ゲーム状態の設計

Status: Draft
担当スクリプト: `GameManagerScript`（状態の保持と反映）/ `GamePhaseManager`・`ButtonGamePhaseManager`（状態を変える側）

## 1. 方針

- 管理者がサーバーから状態を **強制的に変えられる** ようにする。
- そのために「イベントが来たら次へ進む」積み上げ型ではなく、**「あるべき状態」を丸ごと持ち、表示をそれに合わせる** 型にする。
  - どの状態からどの状態へでも移れる（戻す・飛ばすも同じ仕組み）。
  - `STATE_SYNC`（完全な snapshot）とも相性がよい。
- 個別のイベント用の API（`StartInterference()` など）も用意するが、中では「状態を書き換えて `ApplyState` する」だけにする。

## 2. 状態の型（案）

```csharp
public enum GamePhase { None, Observation, Analysis, Interference, FinalTransmission, Finished }
public enum FilterType { None, Red, Blue, Purple }

public sealed class ArGameState
{
    public bool Assigned;                 // 未割り当てなら false
    public string SessionId;
    public string TeamId;                 // "A"〜"D"
    public GamePhase Phase;

    public FilterType CurrentFilter;      // 装着中フィルター（UI長押しボタン・同時長押し混色により適用）

    public bool InterferenceCleared;      // ノイズ除去済み
    public bool InterferenceRemovalPresented; // 除去演出を見せ終わった（ローカル）
    public bool FinalPuzzleUnlocked;
    public int  FinalPuzzleStep;          // 完了済み Step 数 0〜3（ローカル。メモリ内のみ）
    public bool CoordinatesRevealed;      // Server から受信。true なら初めから保持している固定座標を表示解禁
    public Coordinates? RevealedCoordinates; // AR 内部で事前保持している固定座標（Server からは受信しない）

    public bool StopWaveEffectStarted;
    public DateTimeOffset? StopWaveEffectStartedAt;
    public DateTimeOffset? StopWaveEffectEndsAt;
    public DateTimeOffset? GameClearedAt;

    public ArGameState Clone();
}
```

- サーバーが正本の項目（`Phase`, `InterferenceCleared`, `FinalPuzzleUnlocked`, `CoordinatesRevealed`, `StopWaveEffectStarted` など）と、AR ローカルの項目（`FinalPuzzleStep`, `RevealedCoordinates` など）を分けてコメントしておく。
- 固定 RA・DEC は AR が初めから保持する。Server は通常完了・StaffのStep 3指定・STATE_SYNCのいずれでも座標値を送らず、`CoordinatesRevealed: true` のみで解禁状態を同期する。
- 適用済みの `overrideRequestId` は `ArGameState` とは別に、session・team ごとの `HashSet<string>` で持つ。

## 3. GameManagerScript の API（案）

| API | 中身 |
|---|---|
| `ArGameState CurrentState { get; }` | 読み取り専用のコピーを返す |
| `void ApplyState(ArGameState target)` | 現在との差分を求めて表示に反映（§4）。強制変更・`STATE_SYNC` の入口 |
| `void ApplyServerSnapshot(ArStateSync sync)` | `STATE_SYNC` を `ArGameState` に変換。ローカル項目（途中 Step）は §5 の規則で残す |
| `void SetPhase(GamePhase phase)` | |
| `void StartInterference()` | `Phase = Interference` |
| `void ClearInterference()` | `InterferenceCleared = true`（除去演出を開始） |
| `void SetFilter(FilterType filter)` | UIボタン長押し（または2ボタン同時長押し混色）によるフィルター状態の更新 |
| `void SetFinalPuzzleStep(int step, string overrideRequestId = null)` | §6。Step 3 の場合は保持座標の表示を解禁 |
| `void RevealCoordinates()` | `FINAL_PUZZLE_COMPLETED_RESULT` を受けたとき、保持座標の表示を解禁 |
| `void PrepareFinalTransmission()` | `Phase = FinalTransmission`（演出リソースをプリロード・待機。演出は開始しない） |
| `void ScheduleStopWave(DateTimeOffset startedAt, DateTimeOffset endsAt)` | 共通絶対時刻に基づき演出をスケジュール。待機・シーク途中合流・完了状態直接復元を制御 |
| `void ResetForNewSession(string sessionId, string teamId)` | ローカル状態・適用済み ID・アンカーを破棄 |
| `event Action InterferenceRemovalPresented` | `GamePhaseManager` が購読して送信 |
| `event Action FinalPuzzleCompleted` | 同上（1 回だけ発火させる） |
| `event Action<string, MarkerMode> MarkerStateChanged` | UI・デバッグ用 |
| `event Action<ArGameState> StateChanged` | UI・デバッグ用 |

## 4. 差分の反映（ApplyState）

```text
prev = current; current = target.Clone()

if prev.SessionId != target.SessionId or prev.TeamId != target.TeamId:
    ResetLocal()                         // 途中 Step・適用済み ID・アンカーを破棄

arContentsManager.ApplyPresentation(current)   // 表示は「今の状態」だけから決める（冪等）
uiManager.ApplyState(current)

// 一度きりの演出は「新しく true になったとき」だけ再生する
if !prev.InterferenceCleared and current.InterferenceCleared and !isFromReconnectSync:
    ノイズ除去演出（清掃波）を再生

// 大謎進捗スリップ演出: 内部の確定進捗 (FinalPuzzleStep) は巻き戻さず、UI表示値のみ一時的に最大4%低下させる（35%→31%, 65%→61%）
// 停止波演出: startedAt に到達するまで待機し、一斉開始する（遅延や再接続では経過時間へ直接シーク）
```

- 表示は **今の状態だけから決める**（何度呼んでも同じ結果になる）。これで強制的な巻き戻しや飛ばしも同じ処理で済む。
- 「一度きりの演出」は前の状態との差分で判断し、再接続時の `STATE_SYNC` ではアニメーションを省略して最終状態だけ出す（正本の「再接続だけを理由に再実行しない」に従う）。
- `stateVersion` が手元より古いメッセージは `GamePhaseManager` 側で捨てる。
- **停止波演出の同期と復元**: `current.StopWaveEffectStarted` が true の場合、Server 指定の `StopWaveEffectStartedAt` と `StopWaveEffectEndsAt` を端末現在時刻と比較して動作を決定する。
  - 開始前（`now < startedAt`）: 演出を即時再生せず、`startedAt` までタイマー/待機して一斉開始する。
  - 演出中（`startedAt <= now < endsAt`）: `now - startedAt` の経過時間を算出し、その再生位置へシークして途中合流する（最初から再生し直さない）。
  - 終了後（`now >= endsAt`）: アニメーション演出をスキップし、演出完了状態へ直接復元する。

## 5. STATE_SYNC とローカルの途中 Step

| 状況 | `FinalPuzzleStep` |
|---|---|
| `coordinatesRevealed: true` | 3（座標も復元） |
| 未完了で、通信の再接続（同じ session・team） | メモリ内の値を維持 |
| 未完了で、アプリ起動直後 | 0 |
| session・team が変わった | 0 |

## 6. 大謎の Step の強制変更

```text
SetFinalPuzzleStep(step, coords, overrideRequestId):
    if overrideRequestId != null:
        if appliedOverrideIds.Contains(overrideRequestId): return   // 適用済み → 何もしない
        appliedOverrideIds.Add(overrideRequestId)
    target = current.Clone()
    target.FinalPuzzleStep = step
    if step == 3:
        target.CoordinatesRevealed = true
        target.RevealedCoordinates = coords
    ApplyState(target)
```

- 強制変更で Step 3 にしたときは `FinalPuzzleCompleted` イベントを出さない（サーバー側で完了が確定済みのため）。
- 通常進行で 3 Step 完了したときだけ `FinalPuzzleCompleted` を出す。応答（座標）が来るまでは「送信中」の表示にし、`ERROR` で `retryable` なら再送する。

## 7. フェーズ管理クラスの切り替え

- `ButtonGamePhaseManager` は `GameManagerScript` の `[SerializeField]` 参照が **null でも動く** ようにする（リリース時に GameObject ごと消すため）。
- 両方が同時に状態を変えるとややこしいので、`ButtonGamePhaseManager` が有効なときは `GamePhaseManager` の接続をしない（または受信を無視する）設定を用意する。
- デバッグ用ボタンも、本番と同じ公開 API だけを呼ぶ。
