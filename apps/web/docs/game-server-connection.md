# 参加者 Web と Game Server の通信

Status: Draft（参加者 Web と Server の通信は両側とも実装済み。参加登録・Cookie 検証・観測・中謎・座標入力・重複接続は本物の Server で確認済み。Staff 操作・AR 通知を受けて段階を進める Server 側の処理は未実装）

通信仕様の正本は [`packages/protocol`](../../../packages/protocol/docs/message-catalog.md) です。ここには参加者 Web 側の作りと、仕様が未確定のために仮で済ませている部分だけを書きます。

## 1. 構成

```text
packages/ts-contracts/          protocol の JSON Schema から生成した型と受信検証（手で編集しない）
apps/web/src/
  lib/game-server/              参加者・スタッフで共用する通信の土台
    connection.ts               WebSocket 接続・再接続・Schema 検証・stateVersion・request の送り直し
    server-clock.ts             TIME_SYNC で測った Server の時計（停止波・締切の判断に使う）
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
- 参加者 Web は正解を持たない。正誤は Server（D1 の `game_puzzle_configs`。全回・全チーム共通の1行）だけが判定する。
- 環境変数 `NEXT_PUBLIC_GAME_SERVER_WS_URL` があれば本物の Server につなぐ。未設定の本番ビルドでは `/ws`、未設定の開発時はモックを使用する。明示的な空文字は本番でもモックになる。値は `/ws` までを書く。
  - `next dev` から別ポートの Server へ: `ws://localhost:8787/ws`
  - Web と Server が同じ Worker（本番の `machi26.gdgoc-osaka.jp`）: `/ws`（開いているページと同じホストの `ws:` / `wss:` になる）
- 接続時に `?role=PARTICIPANT_WEB` を付ける（`server-url.ts`）。session・team は Server が Cookie から決めるので付けない。
- 本番の参加者 Web は設定がなくても同一 Worker 内の実サーバーを使用する。接続先を明示する場合、この公開値は Next.js のビルド時にブラウザー向け JavaScript へ埋め込まれる。Cloudflare Worker の実行時変数を変更するだけでは、既存のビルドには反映されない。

## 2. 参加登録（QR → Cookie）

チームは QR の join code で決まる（protocol-design 3.2）。参加者は画面でチームを選ばない。

1. スタッフが配る QR は `https://machi26.gdgoc-osaka.jp/join?code=<join code>` を開く。
2. `/join` が join code を HTTP で Server に送り、参加者セッション Cookie（`machikane26_participant_access`、HttpOnly）を受け取る。
3. 応答の `teamId` のチームの待機画面（`/teamX/standby`）へ移り、WebSocket をつなぐ。Server は Cookie から session・team を決めて STATE_SYNC を返す。
4. URL のチームと Cookie のチームが違えば、`StageGuard` が STATE_SYNC のチームの画面へ移す。

### 参加登録の HTTP

Server の `apps/game-server/src/http/participant-join.ts` が受ける（詳細は Server の [authentication-boundary.md](../../game-server/docs/authentication-boundary.md)）。Web は `join.ts` で呼ぶ。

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

- 統合 Worker では `cloudflare/router.ts` がこのパスだけを Game Server へ回す。`next dev` は `/api/auth/participant/*` を Server へ中継する（`next.config.ts`）。
- Cookie の属性は `sessionCookieAttributes()`（本番 `Path=/; HttpOnly; SameSite=Lax; Secure`、host-only）。
- 同じ join code の交換は1回だけ行う（StrictMode で effect が2回走っても「使用済み」にしない）。「つながりません」のときだけやり直せる。
- 参加したチームは `localStorage` の `machikane26:joinedTeam` に覚える。QR 以外から `/setup` を開いたときに「チーム X の画面に戻る」を出すためだけに使い、どのチームの状態を見せるかは STATE_SYNC が正。
- `/setup` は、本物の Server につなぐときは「QRコードを読み取ってください」の案内になる。チームを選ぶ画面はモックのときだけ出す。

### つながらないとき

同じ Cookie で別のタブ・画面から接続すると、Server は古い接続を close code `4000` で閉じる（1チーム1端末。protocol-design 3.2）。閉じられた画面は自動で再接続せず（互いに閉じ合わないため）、「別の画面に切り替わりました」と「この画面で続ける」ボタンを出す。QR を読み直してチームの Cookie が発行し直されたときは、古い端末の接続は `4001` で閉じられ、「参加登録が切り替わりました」とスタッフへの声かけ（Staff 画面の再登録QR）を案内する（Cookie が失効しているので再接続しない）。

ブラウザからは WebSocket の接続失敗が「Server が落ちている」のか「Cookie が無い・失効した（401/403）」のか区別できない。一度も開けないまま 3 回続けて切れたとき、または Server に close code 1008（認証切れ）で切られたときは、接続状態を `unreachable` にして「研究室サーバーにつながりません。近くのスタッフに声をかけてください」を出す。再接続は続ける。

`unreachable` になったら `GET /api/auth/participant/session` でこの端末の参加登録を確かめる（`join.ts` の `checkParticipantRegistration`）。401 なら Cookie が無い・失効・期限切れなので、接続状態を `unregistered` にして「参加登録を確認できません」とスタッフへの声かけを案内する。AR の QR は使用済みなので読み直しても通らない。スタッフが「チーム状況」画面の「参加者端末の再登録」から、そのチーム用の QR（5分有効）を出す（apps/game-server/docs/authentication-boundary.md）。Server に届かないとき（Server 停止など）は `unreachable` の案内のまま。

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

制限時間（未知信号の警告から18分）は、Server が干渉開始時に締切（STATE_SYNC の `interferenceEndsAt`）を確定し、Web はそこから残り時間を数える。締切に達すると Server が `phase` を `FINAL_TRANSMISSION` に進めて `FINAL_TRANSMISSION_STARTED` を送るので、大謎が解けていないチームも transmission へ移る。Web のタイマーは表示だけで、0 秒になっても自分では画面を進めない（Server の event か、再接続時の STATE_SYNC で移る）。スタッフが締切を延長・短縮（`INTERFERENCE_DEADLINE_ADJUST_REQUESTED`）すると Server が STATE_SYNC を送り直すので、Web は新しい `interferenceEndsAt` で数え直す。バーの満タンとクリアタイムは数え始め（`interferenceStartedAt`、延長しても動かない）から数える。

締切や停止波の `startedAt` / `endsAt` は Server の時計で決まるので、`Date.now()` ではなく `serverNow()`（`@/features/participant`）と比べる。接続中は `connection.ts` が TIME_SYNC（message-catalog 2.7）で Server との時計差を測り続ける。つながった直後に 100ms おきに8回、その後は 30 秒ごと、画面が前面に戻ったときにも測る。測定が返るまでとモックでは端末の時計と同じ。

`StageGuard`（`[team]/layout.tsx`）が、段階が変わったら先頭の画面へ移し、段階に合わない画面を開いていたら戻す。STATE_SYNC を受け取るまでは動かさない。接続中・再接続中は URL を変えずに `ConnectionOverlay` を重ねる。

## 4. 送受信する message

| 画面 | 送る | 受け取って変わるもの |
|---|---|---|
| Mission1 | `OBSERVATION_SUBMITTED`（`pointId`・`yaw`）。Server が小謎の正解の角度と照合する | RESULT の `correct`（違えば角度を探し直すよう案内、正解なら解析待ち）。観測結果は他チームへ共有されない |
| Mission2 | `INTERFERENCE_SETTINGS_SUBMITTED`（両方選んだとき・選び直したとき） | RESULT の `interferenceCleared`（不一致ならその場で選び直しを案内、正解なら解除待ち）。`FINAL_PUZZLE_UNLOCKED` で大謎へ |
| Mission3 | — | `FINAL_PUZZLE_COMPLETION_CONFIRMED` で解析 100%・座標入力へ |
| 座標入力 | `COORDINATES_SUBMITTED`（整数の度数: RA 0〜359 / DEC −90〜90） | `COORDINATES_SUBMITTED_RESULT` の `correct`、`TEAM_READY` |
| 停止波 | なし（ボタンは Web 内だけの演出。送ったらクリア画面へ） | `FINAL_TRANSMISSION_STARTED`、`STOP_WAVE_EFFECT_STARTED`（全体演出は観測装置で見せ、Web はクリア画面にそろえる）、`GAME_CLEARED` |

送信が `ERROR` で返ったときは、`ERROR.message`（開発者向けの英語）ではなく `code` から参加者向けの文を出す（`client.ts` の `describeRequestError`）。

## 5. Server 側に残っている作業

参加者 Web からの通信（参加登録・Cookie 検証・観測・中謎・座標入力・重複接続）は Server 側も実装済み。次が入ると、本物の Server で最後まで通る。

| 作業 | いまの Server | 担当 |
|---|---|---|
| 進行の event（説明開始・解析・未知信号・最終送信・停止波・クリア）。Staff 操作を受ける handler | Staff の request は `INVALID_STATE` を返す。説明開始・解析開始は protocol でも未決（open-decisions 2.2） | Staff 担当と分担を相談中 |
| AR 通知（`INTERFERENCE_REMOVAL_PRESENTED` → `FINAL_PUZZLE_UNLOCKED`、`FINAL_PUZZLE_COMPLETED` → `FINAL_PUZZLE_COMPLETION_CONFIRMED`）の handler | `INVALID_STATE` を返す | 未定 |
| QR の join code の発行・再発行（Staff Web） | なし。ローカルは `npm run dev:join-codes`（apps/game-server） | Staff 担当 |
| 本番 D1 の問題設定（観測地点・正解）の登録と、本番の RA・DEC | ローカル用の Mock 値のみ | 未定（open-decisions 2.5） |

## 6. 仕様が未確定で、仮にしているもの

protocol 側で決まったら、ここに書いた場所だけを差し替える。

| 項目 | いまの扱い | 差し替える場所 |
|---|---|---|
| 観測地点の `pointId` | 1チーム1地点として `<team>-1` を送る | `content/participant/inputs.ts` の `observationPayload` |
| Analysis 開始の message（open-decisions 2.2） | モックは STATE_SYNC で代用 | `mock/mock-client.ts` |
| 大謎の途中経過（35% / 65%） | Server に届かないため「解析中」と表示し、完了時だけ 100% | `mission3/live-analysis.tsx` |
| ping 間隔・再接続の上限（open-decisions 5） | 再接続は 1 秒から倍々で最大 15 秒 | `lib/game-server/connection.ts` |

## 7. モックで確認する

`NEXT_PUBLIC_GAME_SERVER_WS_URL` を設定せずに `npm run dev` で起動し、`/setup` からチームを選ぶ。QR から入る流れは `/join?code=B`（`A`〜`D` または `teamA`〜`teamD`）で確かめられる。画面右上の **DEV** を押すと、スタッフや AR が行う操作（説明開始 → 解析 → 未知信号 → 中謎突破 → 大謎完了 → 停止波ボタン → 全体演出）を1つずつ起こせる。「切断を試す」で再接続、「最初に戻す」で最初から。

モックの正解（`mock/puzzle.ts`）: 波長 590 / 感度 High / RA 12・DEC 35。

## 8. 本物の Server で確認する（ローカル）

1. `apps/game-server` で `.dev.vars.example` を `.dev.vars` にコピーし、`npm run dev`（`ws://localhost:8787/ws`）。
2. 同じく `npm run dev:join-codes` で、ローカル D1 に回・チーム・正解を登録して参加用 URL を出す。
3. `apps/web/.env.local` に `NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://localhost:8787/ws` を書いて `npm run dev`。
4. 表示された `http://localhost:3000/join?code=...` を開く（1回だけ使える。もう一度試すときは 2 をやり直す）。

`next dev` は `/api/auth/participant/*` を `http://localhost:8787` へ中継する（`next.config.ts`）。Set-Cookie を `localhost:3000` で受け取るので、Cookie はポートの違う `ws://localhost:8787` にも届く。

Staff 操作の handler がまだないので、通常の Server では待機画面から先へ進まない。段階を進めて画面を確かめるときは、試験用の Server（`npm run dev:test`、ポート 8788）につなぎ、`POST /_test/sessions/<sessionId>/state`（ヘッダー `X-Test-Signal-Token: local-test-signal`）で status・phase・チームの状態を書き換えてから再読み込みする。発行は `npm run dev:join-codes -- --config tests/wrangler.jsonc --persist-to .wrangler/integration-tests`。詳しくは Server の [testing.md](../../game-server/docs/testing.md)。

スマホ実機から試すときは、Server の `.dev.vars` に `DEV_ALLOWED_ORIGINS=http://<PCのIP>:3000` を、Web の `.env.local` に `NEXT_DEV_ORIGINS=<PCのIP>` を書き、`dev:join-codes -- --web-origin http://<PCのIP>:3000` で発行する。Server は `npm run dev -- --ip 0.0.0.0` で起動し、`NEXT_PUBLIC_GAME_SERVER_WS_URL` も `ws://<PCのIP>:8787/ws` にする。

## 9. テスト

```bash
npm test --workspace @machikane26/web            # 状態反映・段階の判定・接続先 URL・参加登録の応答
npm test --workspace @machikane26/ts-contracts   # Schema による検証
```
