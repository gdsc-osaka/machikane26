# 参加者 Web と Game Server の通信

Status: Draft（Web 側は本物の Server 用の接続まで実装。Server 側の参加登録・Cookie 検証・参加者 request の処理は未実装。モックで通し動作を確認済み）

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
    client.ts                   ParticipantGameClient（画面から Server への唯一の出口）と、送信エラーの文言
    websocket-client.ts         本物の Server 用
    server-url.ts               接続先（NEXT_PUBLIC_GAME_SERVER_WS_URL）と WebSocket の URL
    join.ts                     QR の join code → 参加者 Cookie の交換
    mock/                       開発用の擬似 Server と、その正解（puzzle.ts）
    state.ts                    STATE_SYNC + イベント → 「あるべき状態」
    stage.ts                    状態 → いまの段階と、開いてよい画面
    provider.tsx                接続を1本保つ Provider と hooks
    components/                 StageGuard / ConnectionOverlay / DevPanel
  app/(participant)/join/       QR から開く参加登録（/join?code=...）
  app/(participant)/[team]/     画面。hooks（useParticipantState / useParticipantClient）だけを使う
```

- 画面は `@/features/participant` の hooks だけを使い、WebSocket やモックを直接触らない。
- 参加者 Web は正解を持たない。正誤は Server（D1 の `team_puzzle_configs`）だけが判定する。
- 環境変数 `NEXT_PUBLIC_GAME_SERVER_WS_URL` があれば本物の Server、なければモックにつなぐ。値は `/ws` までを書く。
  - `next dev` から別ポートの Server へ: `ws://localhost:8787/ws`
  - Web と Server が同じ Worker（本番の `machi26.gdgoc-osaka.jp`）: `/ws`（開いているページと同じホストの `ws:` / `wss:` になる）
- 接続時に `?role=PARTICIPANT_WEB` を付ける（`server-url.ts`）。session・team は Server が Cookie から決めるので付けない。
- 本番ビルドにはまだ設定していない（Server 側の参加登録ができるまでモックのまま）。切り替えるときは Cloudflare のビルド変数か `.env.production` に `NEXT_PUBLIC_GAME_SERVER_WS_URL=/ws` を書く。

## 2. 参加登録（QR → Cookie）

チームは QR の join code で決まる（protocol-design 3.2）。参加者は画面でチームを選ばない。

1. スタッフが配る QR は `https://machi26.gdgoc-osaka.jp/join?code=<join code>` を開く。
2. `/join` が join code を HTTP で Server に送り、参加者セッション Cookie（`machikane26_participant_access`、HttpOnly）を受け取る。
3. 応答の `teamId` のチームの待機画面（`/teamX/standby`）へ移り、WebSocket をつなぐ。Server は Cookie から session・team を決めて STATE_SYNC を返す。
4. URL のチームと Cookie のチームが違えば、`StageGuard` が STATE_SYNC のチームの画面へ移す。

### 参加登録の HTTP（Web 側の案。Server 未実装）

protocol は「HTTP で交換する」までしか決めていないので、Web は次の形で呼ぶ（`join.ts`）。Server 側で形を変えるときは `join.ts` だけを合わせる。

```http
POST /api/auth/participant/join
Content-Type: application/json

{ "joinCode": "..." }
```

| 応答 | 意味 | 画面 |
|---|---|---|
| `200 { "sessionId": "...", "teamId": "A" }` ＋ `Set-Cookie` | 交換できた | そのチームの待機画面へ |
| `401 { "error": "UNAUTHENTICATED" \| "REVOKED" }` | 存在しない・失効させた code | 「このQRコードは使えません」 |
| `401 { "error": "EXPIRED" }` | 発行から 25 分を過ぎた | 「有効期限が切れています」 |
| `409 { "error": "ALREADY_REDEEMED" }` | 使用済み | 「登録に使われています」。この端末で参加済みならチームの画面へ戻るボタン |
| それ以外（503・通信エラー・未実装の 404 など） | Server に届かない | 「つながりません」と、もう一度登録するボタン |

- `/api/auth/` は Game Server が予約している prefix（`apps/game-server/src/config/connection.ts` の `AUTH_HTTP_PREFIX`）。
- Cookie の属性は `sessionCookieAttributes()`（本番 `Path=/; HttpOnly; SameSite=Lax; Secure`、host-only）。
- 同じ join code の交換は1回だけ行う（StrictMode で effect が2回走っても「使用済み」にしない）。「つながりません」のときだけやり直せる。
- 参加したチームは `localStorage` の `machikane26:joinedTeam` に覚える。QR 以外から `/setup` を開いたときに「チーム X の画面に戻る」を出すためだけに使い、どのチームの状態を見せるかは STATE_SYNC が正。
- `/setup` は、本物の Server につなぐときは「QRコードを読み取ってください」の案内になる。チームを選ぶ画面はモックのときだけ出す。

### つながらないとき

ブラウザからは WebSocket の接続失敗が「Server が落ちている」のか「Cookie が無い・失効した（401/403）」のか区別できない。一度も開けないまま 3 回続けて切れたとき、または Server に close code 1008（認証切れ）で切られたときは、接続状態を `unreachable` にして「研究室サーバーにつながりません。近くのスタッフに声をかけてください」を出す。再接続は続ける。

## 3. 画面の切り替え

画面は Server の状態から決まる（`stage.ts`）。参加者 Web から次の段階へ進むボタンは置かない。

| 段階 | 条件（STATE_SYNC + イベント） | 開ける画面（先頭が移動先） |
|---|---|---|
| standby | `sessionStatus: WAITING` | standby |
| mission1 | `phase: OBSERVATION` | mission1, mission1/guide |
| analysis | `phase: ANALYSIS` | mission1/summary |
| mission2 | `phase: INTERFERENCE` かつ未解放 | mission2, mission2/settings, mission2/guide |
| mission3 | `finalPuzzleUnlocked` かつ座標未公開 | mission3, mission3/guide |
| target | `coordinatesRevealed` | mission3/target（と mismatch・説明・ガイド） |
| transmission | `phase: FINAL_TRANSMISSION` | stop-signal, complete（送信したら complete へ。全体演出の開始後は complete のみ） |
| clear | `gameClearedAt` / `FINISHED` | complete |

`StageGuard`（`[team]/layout.tsx`）が、段階が変わったら先頭の画面へ移し、段階に合わない画面を開いていたら戻す。STATE_SYNC を受け取るまでは動かさない。接続中・再接続中は URL を変えずに `ConnectionOverlay` を重ねる。

## 4. 送受信する message

| 画面 | 送る | 受け取って変わるもの |
|---|---|---|
| Mission1 | `OBSERVATION_SUBMITTED`（送り直し可。正誤判定なし） | `OBSERVATION_RECORDED` を全チーム分ためる |
| Mission2 | （未定義。下の 4 を参照） | `FINAL_PUZZLE_UNLOCKED` で大謎へ |
| Mission3 | — | `FINAL_PUZZLE_COMPLETION_CONFIRMED` で解析 100%・座標入力へ |
| 座標入力 | `COORDINATES_SUBMITTED`（RA 0〜23 / DEC 0〜90） | `COORDINATES_SUBMITTED_RESULT` の `correct`、`TEAM_READY` |
| 停止波 | なし（ボタンは Web 内だけの演出。送ったらクリア画面へ） | `FINAL_TRANSMISSION_STARTED`、`STOP_WAVE_EFFECT_STARTED`（全体演出は観測端末で見せ、Web はクリア画面にそろえる）、`GAME_CLEARED` |

送信が `ERROR` で返ったときは、`ERROR.message`（開発者向けの英語）ではなく `code` から参加者向けの文を出す（`client.ts` の `describeRequestError`）。

## 5. Server 側に残っている作業（2026-10-17 時点の main）

Web 側はこの形で待っている。Server 側で次が入ると、本物の通信で通る。

| 作業 | いまの Server | Web が使う場所 |
|---|---|---|
| 参加登録の HTTP（join code の1回限りの交換・Cookie 発行） | なし | `join.ts` |
| `/api/auth/*` を Game Server へ振り分ける | 統合 Worker（`cloudflare/router.ts`）は `/ws` だけを Server へ回し、`/api/*` は Next.js へ行く | `join.ts` |
| `WebSessionVerifier`（D1 の `participant_accesses` で Cookie を検証） | 既定は `unavailableWebSessionVerifier` で、正しい Cookie でも 503 | WebSocket 接続 |
| `OBSERVATION_SUBMITTED` の受付・`OBSERVATION_RECORDED` の配信 | `INVALID_STATE`（not available yet）を返す | Mission1 |
| `COORDINATES_SUBMITTED` の判定（`raCorrect`・`decCorrect` を含む RESULT）・`TEAM_READY` | `INVALID_STATE` を返す | 座標入力 |
| 進行の event（説明開始・解析・未知信号・大謎解放／完了・最終送信・停止波・クリア） | Staff 操作・AR 通知の handler が未実装 | `state.ts` / `stage.ts` |
| 同じ Cookie で新しく接続したら古い接続を閉じる（protocol-design 3.2）と、その close code | 未実装 | 閉じられた側が再接続し続けないよう、決まったら `connection.ts` で止める |
| 開発用 Origin（スマホ実機の LAN IP） | `localhost` / `127.0.0.1` の 3000 番だけ | 実機で本物の Server を試すとき |
## 6. 仕様が未確定で、仮にしているもの

protocol 側で決まったら、ここに書いた場所だけを差し替える。

| 項目 | いまの扱い | 差し替える場所 |
|---|---|---|
| Mission2 の wavelength・sensitivity を送る request（open-decisions 2.3） | モックでだけ動く。本物の Server では「送信方法が未定」と表示 | `websocket-client.ts` の `updateInterference` |
| Observation の `pointId`・`color`・`pattern`（open-decisions 2.1）、小謎の角度（Yaw）の項目 | protocol に Yaw の項目がないため、入力した角度（0〜360）を `pattern` に `yaw:210` の形で入れる。小謎の正解（210°）の判定は、`OBSERVATION_SUBMITTED_RESULT` に正誤の項目がないため未対応（#15 は画面内で判定）。`pointId` は `<team>-1`、`color` は `UNSPECIFIED` | `content/participant/inputs.ts` の `observationPayload` |
| QR の join code を Cookie に交換する HTTP の形 | 上の「参加登録の HTTP」の案で呼ぶ | `features/participant/join.ts` |
| Analysis 開始の message（open-decisions 2.2） | モックは STATE_SYNC で代用 | `mock/mock-client.ts` |
| 大謎の途中経過（35% / 65%） | Server に届かないため「解析中」と表示し、完了時だけ 100% | `mission3/live-analysis.tsx` |
| 残り時間 | 未知信号の警告を表示した時点から、Web 内で 20 分を数える（Server の時刻は STATE_SYNC にない） | `_components/mission-timer.tsx` |
| 送った座標の表示 | 手元の記憶だけ（本物の Server では再読み込みで消える） | `state.ts` の `submittedCoordinates` |
| ping 間隔・再接続の上限（open-decisions 5） | 再接続は 1 秒から倍々で最大 15 秒 | `lib/game-server/connection.ts` |

## 7. モックで確認する

`NEXT_PUBLIC_GAME_SERVER_WS_URL` を設定せずに `npm run dev` で起動し、`/setup` からチームを選ぶ。QR から入る流れは `/join?code=B`（`A`〜`D` または `teamA`〜`teamD`）で確かめられる。画面右上の **DEV** を押すと、スタッフや AR が行う操作（説明開始 → 解析 → 未知信号 → 中謎突破 → 大謎完了 → 停止波ボタン → 全体演出）を1つずつ起こせる。「切断を試す」で再接続、「最初に戻す」で最初から。

モックの正解（`mock/puzzle.ts`）: 波長 590 / 感度 High / RA 12・DEC 35。

## 8. 本物の Server で確認する（ローカル）

Server 側の参加登録と Cookie 検証ができてから使う。それまでは接続しても 401／503 で「つながりません」になる。

1. `apps/game-server` で `npm run dev`（`ws://localhost:8787/ws`）。
2. `apps/web/.env.local` に `NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://localhost:8787/ws` を書いて `npm run dev`。
3. `http://localhost:3000/join?code=<発行した join code>` を開く。

`next dev` は `/api/auth/*` を `http://localhost:8787` へ中継する（`next.config.ts`）。Set-Cookie を `localhost:3000` で受け取るので、Cookie はポートの違う `ws://localhost:8787` にも届く。

## 9. テスト

```bash
npm test --workspace @machikane26/web            # 状態反映・段階の判定・接続先 URL・参加登録の応答
npm test --workspace @machikane26/ts-contracts   # Schema による検証
```
