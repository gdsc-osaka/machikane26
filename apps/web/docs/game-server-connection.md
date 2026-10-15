# 参加者 Web と Game Server の通信

Status: Draft（Game Server 未実装。モックで通し動作を確認済み）

通信仕様の正本は [`packages/protocol`](../../../packages/protocol/docs/message-catalog.md) です。ここには参加者 Web 側の作りと、仕様が未確定のために仮で済ませている部分だけを書きます。

## 1. 構成

```text
packages/ts-contracts/          protocol の JSON Schema から生成した型と受信検証（手で編集しない）
apps/web/src/
  lib/game-server/              参加者・スタッフで共用する通信の土台
    connection.ts               WebSocket 接続・再接続・Schema 検証・stateVersion・request の送り直し
    envelope.ts                 request の Envelope（protocolVersion / requestId / timestamp）
    uuid-v7.ts                  requestId
  features/participant/         参加者 Web 固有
    client.ts                   ParticipantGameClient（画面から Server への唯一の出口）
    websocket-client.ts         本物の Server 用
    mock/                       開発用の擬似 Server と、その正解（puzzle.ts）
    state.ts                    STATE_SYNC + イベント → 「あるべき状態」
    stage.ts                    状態 → いまの段階と、開いてよい画面
    provider.tsx                接続を1本保つ Provider と hooks
    components/                 StageGuard / ConnectionOverlay / DevPanel
  app/(participant)/[team]/     画面。hooks（useParticipantState / useParticipantClient）だけを使う
```

- 画面は `@/features/participant` の hooks だけを使い、WebSocket やモックを直接触らない。
- 参加者 Web は正解を持たない。正誤は Server（D1 の `team_puzzle_configs`）だけが判定する。
- 環境変数 `NEXT_PUBLIC_GAME_SERVER_WS_URL` があれば本物の Server、なければモックにつなぐ。

## 2. 画面の切り替え

画面は Server の状態から決まる（`stage.ts`）。参加者 Web から次の段階へ進むボタンは置かない。

| 段階 | 条件（STATE_SYNC + イベント） | 開ける画面（先頭が移動先） |
|---|---|---|
| standby | `sessionStatus: WAITING` | standby |
| mission1 | `phase: OBSERVATION` | mission1, mission1/guide |
| analysis | `phase: ANALYSIS` | mission1/summary |
| mission2 | `phase: INTERFERENCE` かつ未解放 | mission2, mission2/settings, mission2/guide |
| mission3 | `finalPuzzleUnlocked` かつ座標未公開 | mission3, mission3/guide |
| target | `coordinatesRevealed` | mission3/target（と mismatch・説明・ガイド） |
| transmission | `phase: FINAL_TRANSMISSION` | stop-signal, stop-signal/waiting（演出開始後は waiting のみ） |
| clear | `gameClearedAt` / `FINISHED` | complete |

`StageGuard`（`[team]/layout.tsx`）が、段階が変わったら先頭の画面へ移し、段階に合わない画面を開いていたら戻す。STATE_SYNC を受け取るまでは動かさない。接続中・再接続中は URL を変えずに `ConnectionOverlay` を重ねる。

## 3. 送受信する message

| 画面 | 送る | 受け取って変わるもの |
|---|---|---|
| Mission1 | `OBSERVATION_SUBMITTED`（送り直し可。正誤判定なし） | `OBSERVATION_RECORDED` を全チーム分ためる |
| Mission2 | （未定義。下の 4 を参照） | `FINAL_PUZZLE_UNLOCKED` で大謎へ |
| Mission3 | — | `FINAL_PUZZLE_COMPLETION_CONFIRMED` で解析 100%・座標入力へ |
| 座標入力 | `COORDINATES_SUBMITTED`（RA 0〜23 / DEC 0〜90） | `COORDINATES_SUBMITTED_RESULT` の `correct`、`TEAM_READY` |
| 停止波 | なし（ボタンは Web 内だけの演出） | `FINAL_TRANSMISSION_STARTED`、`STOP_WAVE_EFFECT_STARTED` の `startedAt` / `endsAt`、`GAME_CLEARED` |

## 4. 仕様が未確定で、仮にしているもの

protocol 側で決まったら、ここに書いた場所だけを差し替える。

| 項目 | いまの扱い | 差し替える場所 |
|---|---|---|
| Mission2 の wavelength・sync を送る request（open-decisions 2.3） | モックでだけ動く。本物の Server では「送信方法が未定」と表示 | `websocket-client.ts` の `updateInterference` |
| 「感度」の選択肢 | `感度 1〜4`（sync の値として送る） | `mission2/settings/page.tsx` |
| Observation の `pointId`・`color`・`pattern`（open-decisions 2.1） | 星座を `pattern`、`pointId` は `<team>-1`、`color` は `UNSPECIFIED` | `content/participant/inputs.ts` の `observationPayload` |
| QR の join code を Cookie に交換する HTTP | 未実装。`/setup` でチームを選ぶ（モック用） | 参加ページ |
| Analysis 開始の message（open-decisions 2.2） | モックは STATE_SYNC で代用 | `mock/mock-client.ts` |
| 大謎の途中経過（35% / 65%） | Server に届かないため「解析中」と表示し、完了時だけ 100% | `mission3/live-analysis.tsx` |
| 残り時間 | Web 内で 25 分を数える（Server の時刻は STATE_SYNC にない） | `_components/mission-timer.tsx` |
| 送った座標の表示 | 手元の記憶だけ（本物の Server では再読み込みで消える） | `state.ts` の `submittedCoordinates` |
| 停止波画面の「全チーム合計 42%」 | デザインの仮表示。対応するデータは protocol にない | `mission3/stop-signal/page.tsx` |
| ping 間隔・再接続の上限（open-decisions 5） | 再接続は 1 秒から倍々で最大 15 秒 | `lib/game-server/connection.ts` |

## 5. モックで確認する

`NEXT_PUBLIC_GAME_SERVER_WS_URL` を設定せずに `npm run dev` で起動し、`/setup` からチームを選ぶ。画面右上の **DEV** を押すと、スタッフや AR が行う操作（説明開始 → 解析 → 未知信号 → 中謎突破 → 大謎完了 → 停止波ボタン → 全体演出）を1つずつ起こせる。「切断を試す」で再接続、「最初に戻す」で最初から。

モックの正解（`mock/puzzle.ts`）: 波長 470 / 感度 3 / RA 12・DEC 35。

## 6. テスト

```bash
npm test --workspace @machikane26/web            # 状態反映と段階の判定
npm test --workspace @machikane26/ts-contracts   # Schema による検証
```
