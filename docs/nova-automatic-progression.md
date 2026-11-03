# NOVAの自動進行

運営スタッフ向けの手順は[操作ガイド](nova-operation-guide.md)を参照。この文書はStaff Webへの組み込み担当向けに、自動進行条件と通信の対応を記載する。

スタッフが自動進行マスターを有効にすると、Serverの状態と台詞の完了に応じて次へ進む。参加者の操作待ちや会場確認の必要な場所では待機する。NOVAからServerへ送る進行要求は、Q02に合わせた「解析開始」と「未知信号」の2つだけ（下の「NOVAから送る進行要求」）。

| 台詞 | 開始条件 | 操作 |
|---|---|---|
| Q01_INTRO | ServerがACTIVE・OBSERVATION（進行の「ゲーム開始」） | 自動 |
| Q01_FILTER / POSITION / REPORT | フィルター選択、移動、回答の案内 | 各台詞を手動開始 |
| Q02_ANALYSIS | Q1完了、全4チームの最新観測が正解。またはServerがANALYSIS（進行の「解析開始」。Q1の残りは待たない） | 自動。流し始めると「解析開始」を送る |
| Q03_WARNING | Q2完了、ServerがINTERFERENCE | 自動。Q2を流し終えると「未知信号」を送る |
| Q03_REPAIR | Q3警告の再生完了 | 自動で連続再生 |
| Q04_TRACE | Q3復旧案内完了、1チーム以上のfinalPuzzleUnlocked | 自動 |
| Q05_SOURCE | Q4完了、全4チームのcoordinatesRevealed | 自動。座標READYとは区別 |
| Q05_SEND_GUIDE | 信号源の説明完了、FINAL_TRANSMISSION（全チームREADYで自動、または進行の「停止波ボタン表示」） | 自動。「送信ボタンを押してください。」で止まる |
| Q05_COUNTDOWN | 送信案内完了、Serverが停止波を予約（進行の「停止波演出」）、開始時刻の前 | 自動。「停止波の送信を開始します。3、2、1……送信！」の「送信！」を開始時刻に合わせる |
| Q05_EFFECT | ServerのstartedAt～endsAt | 既存の時刻同期。無言 |
| Q05_SUCCESS | 送信案内完了、ServerのgameClearedAt（停止波演出の終了） | 自動 |
| Q06_ENDING | 完了台詞の再生完了 | 自動で連続再生 |

送信案内（Q05_2_transmit）は「…送信ボタンを押してください。」の直後（7.37秒）で2つに分ける。前半のQ05_SEND_GUIDEのあとNOVAは待機し、参加者がスマホを開くのを待つ。スタッフが進行の「停止波演出」を押すと、Serverは7秒後の開始時刻（`STOP_WAVE_EFFECT_START_DELAY_MS`）を予約する。上映画面はServer時刻で残りを数え、後半Q05_COUNTDOWNの「送信！」（後半の頭から5.895秒、マニフェストの`sendMarkerMs`）が開始時刻に重なるよう、余りの時間だけ待ってから喋り出す。届くのが遅れて頭から流すと間に合わないときは、間に合う台詞（「3」など）の頭から流す。言葉の途中からは喋らせない。予約を受け取った時点で開始時刻を過ぎていれば、カウントダウンは自動では流さない。

参加者のスマホは、開始時刻までは停止波の送信画面のまま操作できる。参加者は「送信！」に合わせてスワイプし、開始時刻から停止波の演出が画面を覆う。

停止波の実映像は [Nova上映画面の停止波](../apps/web/docs/nova-stop-wave.md) に従う。既存の参加者Web素材の横長fixtureをOutputへ重ね、開始・終了は補正したServer時刻で判断する。発話AUTOとは独立した無音レーンで、終了後の成功発話ゲートは維持する。

## 操作

1. 上映画面で実NOVAの3D・音声を準備する。
2. ゲーム開始の前に自動進行マスターを有効にする。対象の個別AUTOは初期値ON。必要な台詞だけ個別OFFにもできる。
3. 進行の「ゲーム開始」でQ1導入が自動で始まる。フィルター選択・移動・登録の案内は、参加者の様子を見てスタッフが進める。
4. Q2を流し始めると「解析開始」、流し終えると「未知信号」をNOVA操作がServerへ送る。進行タブで先に押した場合も、そのまま追従する。
5. 全チームが座標を入力すると、Serverが最終送信へ進め、送信案内（前半）が自動で始まる。揃わないときは進行の「停止波ボタン表示」で進める。
6. 送信案内のあと、参加者がスマホを開いたのを確かめて進行の「停止波演出」を押す。カウントダウン→停止波→完了台詞→エンディングまで自動で続く。

一時停止中は次の台詞へ進まない。停止・Escは自動進行も解除する。手動再生・再演・スキップは引き続き利用できる。

起動・再読み込み・セッション切替ではマスターをOFFにする。最新のServer状態を取得しても、その操作だけで過去の台詞をまとめて再生しない。進行を確認し、必要ならスキップしてから有効にする。通信の切断・再接続ではOFFにしない（下の「AUTO保留」）。

同じsnapshotや完了通知が重複しても消化済みの台詞を再生しない。再演はスタッフの明示操作で行う。再生中に次の条件が成立しても割り込まず、現在の台詞の終了後に判断する。

最終送信への移行と停止波は、Serverの自動遷移かスタッフの進行操作が担当する。Q3やQ5を手動で喋らせただけではServerのphaseは変わらない。

### NOVAから送る進行要求

NOVA操作画面は、上映画面から届く再生状態を見て、次の2つだけをStaff WebSocketでServerへ送る（`features/nova/auto-progression.ts`）。

| 再生状態 | Serverのphase | 送る要求 |
|---|---|---|
| Q02_ANALYSISの最後の再生が再生中または完了 | OBSERVATION | `ANALYSIS_START_REQUESTED`（解析開始） |
| Q02_ANALYSISの最後の再生が完了 | ANALYSIS | `INTERFERENCE_START_REQUESTED`（未知信号） |

送るのは、AUTOマスターとQ02の個別AUTOがONで、AUTO保留が無く、対象セッションが一致するときだけ。手動でQ02を流したときも送る。SKIP・中断・失敗したQ02では送らない。同じ再生について送るのは1回だけで、失敗すると操作画面に表示する。そのときは進行タブから押す。Serverの要求は再送しても1回分しか効かず、phaseが進んでいれば何も送らない。Q02の自動進行だけを止めたいときは、Q02の個別AUTOをOFFにする。

### 全チームREADYでの最終送信

Serverは、参加しているチーム（QRで入場したチーム。誰も入場していなければA〜Dの4チーム）が全て座標を入力し終えると（`ready`）、干渉中のセッションを最終送信へ進める。理由は`finalTransmissionReason: "ALL_READY"`として残る。最後の座標入力・スタッフの「正解扱い」の直後と、次のAlarm・要求の処理で判定する（`storage/game-deadlines.ts`）。揃う前でも、進行の「停止波ボタン表示」で進められる。

## 通信・内部イベントと自動再生の対応

NOVAは原則として **Staff向け`STATE_SYNC`を正本として判定する**。下表の「起点」は、その状態を変える既存の要求・出来事を示す。各要求やイベントが、すべてNOVAの接続にも直接配信されるという意味ではない。NOVA専用の発話イベントは追加していない。

| 起点となる通信・出来事 | NOVAが見る状態/イベント | 自動開始する台詞 | 追加の条件 |
|---|---|---|---|
| 参加者→Server: `OBSERVATION_SUBMITTED` | Staff `STATE_SYNC`の`teams[].observation.correct`がA〜Dすべてtrue | `Q02_ANALYSIS` | sessionStatus=ACTIVE、phase=OBSERVATION、Q1完了 |
| Staff→Server: `ANALYSIS_START_REQUESTED`（進行の「解析開始」） | Staff `STATE_SYNC.phase === "ANALYSIS"` | `Q02_ANALYSIS` | Q1の残りと全チーム正解は待たない |
| Staff→Server: `GAME_START_REQUESTED`。Serverがゲームを開始 | Staff `STATE_SYNC.sessionStatus === "ACTIVE"` かつ `phase === "OBSERVATION"` | `Q01_INTRO` | 開始前（WAITING）は流さない。手動再生は条件を見ない |
| Staff→Server: `INTERFERENCE_START_REQUESTED`（Q2の終了でNOVA操作が送る、または進行の「未知信号」）。Serverが干渉開始（`INTERFERENCE_STARTED`） | Staff `STATE_SYNC.phase === "INTERFERENCE"` | `Q03_WARNING` | Q2完了。旧Q3警告確認チェックは不要 |
| Q3警告の再生終了 | 上映画面内部の`MEDIA_ENDED` | `Q03_REPAIR` | Q3警告完了。追加のServerイベント不要 |
| 参加者の`INTERFERENCE_SETTINGS_SUBMITTED`後、AR→Server: `INTERFERENCE_REMOVAL_PRESENTED` | Staff `STATE_SYNC.teams[]`に`finalPuzzleUnlocked === true`が1チーム以上 | `Q04_TRACE` | phase=INTERFERENCE、Q3復旧案内完了。設定正解・`INTERFERENCE_CLEARED`だけでは不足 |
| AR→Server: 各チームの`FINAL_PUZZLE_COMPLETED` | Staff `STATE_SYNC.teams[]`でA〜D全4チームの`coordinatesRevealed === true` | `Q05_SOURCE` | phase=INTERFERENCE/FINAL_TRANSMISSION、Q4完了。`ready`の件数で代用しない |
| 全チームの`COORDINATES_SUBMITTED`（正解）または Staff→Server: `FINAL_TRANSMISSION_REQUESTED`。Serverが最終送信へ移行 | Staff `STATE_SYNC.phase === "FINAL_TRANSMISSION"` | `Q05_SEND_GUIDE` | 信号源説明完了。会場確認用のチェックは不要 |
| Staff→Server: `STOP_WAVE_EFFECT_REQUESTED`。Serverが`STOP_WAVE_EFFECT_STARTED`を通知 | Staff `STATE_SYNC`の`stopWaveEffectStarted` / `stopWaveEffectStartedAt` | `Q05_COUNTDOWN` | 送信案内完了、Server時刻で開始時刻の前。「送信！」を開始時刻に合わせる |
| 同上 | Staff `STATE_SYNC`の`stopWaveEffectStartedAt` / `stopWaveEffectEndsAt` | 停止波の時刻追従（無言） | 通常の発話AUTOとは別枠。受信した瞬間から15秒を数え直さない |
| Serverが停止波完了を確定（`GAME_CLEARED`） | Staff `STATE_SYNC.gameClearedAt !== null` | `Q05_SUCCESS` | 送信案内完了。会場の確認チェックは不要。ローカルタイマー終了や`endsAt`到達だけでは開始せず、Serverの確定を待つ |
| 完了台詞の再生終了 | 上映画面内部の`MEDIA_ENDED` | `Q06_ENDING` | 完了台詞終了。追加のServerイベント不要 |

通常の自動発話は、上記に加えてマスターARMED、対象の個別AUTO:ON、素材準備、AUTO保留なし、次の候補、未消化/未中断が必要。直前の台詞は完了またはスタッフによるSKIPを確認する。通常は再生中・一時停止中に割り込まない。

例外として、Serverが18分の時間切れで `FINAL_TRANSMISSION` へ移り、Staff `STATE_SYNC.finalTransmissionReason` が `TIMEOUT` になったときは、大謎・Q04の完了を待たず `Q05_SOURCE` を開始する。Q01〜Q04を再生・準備中なら、その再生を中断してQ05へ進む。AUTOマスター・Q05_SOURCEの個別AUTOがOFFの場合、一時停止中、通信断などの保留中は勝手に開始しない。Q05を既に完了・SKIP・中断している場合も自動再演しない。時間切れ後は、Q05_SOURCEの終了後に送信案内（Q05_SEND_GUIDE）へ自動でつながる。会場の状況によって案内を止めたい場合は、Q05_SEND_GUIDEの個別AUTOをOFFにするか、AUTOマスターを解除する。停止波演出やカウントダウンは時間切れだけでは開始しない。

受信したbroadcast eventは再同期のきっかけにし、`STATE_SYNC_REQUESTED`で取り直した状態から判定する。Q2の回答更新はstateVersionが同じでも内容が変わるため、同一versionを破棄しない。

Q4待機中は、Staff接続OPEN・phase=INTERFERENCE・Q4未消化・再生IDLEに限り、2秒間隔で`STATE_SYNC_REQUESTED`を送る。ARの除去完了通知がNOVAへ直接届くことには依存しない。取得要求は重複させない。

初回接続・再接続・Output再接続では最新snapshotを取得し、通常の同期と同じに判定する。

Staff WebSocketが切れたら、認証切れ（close code 1008 / 4401 / 4403）でない限り張り直し続ける（`features/nova/server-adapter.ts`）。間隔は1秒から倍にしていき、最長5秒。次の接続も切れたものとみなして捨て、張り直す。

- 5秒以内に開かない試行。通信が途切れている間に始めた試行は、パケットが落ちると開きも閉じもしないまま残る（Chromiumは最大240秒待つ）。その間は通信が戻っても張り直さないため、瞬断のあと `DISCONNECTED` のまま4分ほどAUTOが止まっていた。
- 状態の要求に5秒以内に応答しない接続。ブラウザが切断に気づいていない接続を見つけるため、20秒なにも受信しなければ状態を取り直す。

ブラウザが通信の復帰（`online`）や画面の再表示を知らせたときは、待たずにすぐ張り直す。開いている接続は状態を取り直して確かめる。瞬断なら、通信が戻ってから10秒以内に `DISCONNECTED` が外れて自動発話が再開する。ブラウザでの確認は `node apps/web/e2e/nova-network-blip.browser.mjs`（Next devを `NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://127.0.0.1:8798/ws` 付きで `127.0.0.1:8797` に起動しておく。テストが8798番でつなぎ先のproxyを立て、切断・無応答を再現する）。

AUTO保留は2種類ある（`features/nova/engine.ts` の `CONFIRMATION_HOLD_REASONS`）。

| 種類 | 保留理由 | 付くとき | マスター | 外れるとき |
|---|---|---|---|---|
| 確認が要る保留 | `INITIAL_OR_RECONNECTED` | 上映画面の読み込み・セッション切替 | OFFにする | マスターを手でONにしたとき |
| 確認が要る保留 | `MANIFEST_CHANGED` | 素材の版が再生履歴と違う | OFFにする | マスターを手でONにしたとき |
| 一時的な保留 | `DISCONNECTED` / `SYNC_TIMEOUT` / `AUTH_EXPIRED` / `CONTROLLER_MISSING` / `STORAGE_ERROR` / `SESSION_SWITCH_PENDING` | 通信断・同期の時間切れ・認証切れ・操作画面不在・保存失敗・対象セッション不一致 | ARMEDのまま | 原因が解消したとき（`STORAGE_ERROR` は上映画面を開き直すまで外れない） |

一時的な保留の間は自動発話を止めるだけで、解消すると次のServer同期を待たずに再開する（`applyHoldReason`）。止まっている間に条件が揃った台詞は、その時点で次の候補から1つずつ順に再生する。過ぎたフェーズの台詞は `EXPIRED` になり再生しない。一時的な保留でマスターをOFFにすると、通信の瞬断のたびにスタッフが再度ONにする必要があり、気づかないまま自動進行が止まるためである。

両画面は、Staff Webが2秒ごとに取得する `/api/admin/session-management` の現在sessionIdを対象にする。取得が一時的に失敗しても、最後に確認したsessionIdを最大30秒保つ（`features/nova/target-session.ts`）。対象を外すと上映画面が `SESSION_SWITCH_PENDING` を付けて自動発話を止め、操作画面もStaff WebSocketを張り直すためである。ログアウトしたとき・Serverが別の回や対象なしを返したときはすぐに、確認できない状態が30秒を超えたときはその時点で対象を外す。対象を外してもマスターはOFFにせず、同じ回を再び確認できれば自動発話を再開する。ブラウザでの確認は `node apps/web/e2e/nova-master-auto.browser.mjs`（Next devを `127.0.0.1:8796` で起動しておく）。

## Staff Webへの組み込み（Issue #68）

| 項目 | 組み込み後の動作 | 運用時の注意 |
|---|---|---|
| ページ | Staffナビゲーションから`/staff/nova/control`へ移動し、`/staff/nova/output`を別窓で開く | 上映画面にStaffナビゲーションは表示しない |
| 認証 | 両画面とも既存のStaffログインとServerのStaff Cookieを使う | 失効後の再ログインでは元のNOVA画面へ戻る |
| 接続先 | CueとNOVAが`NEXT_PUBLIC_GAME_SERVER_WS_URL`、次に`NEXT_PUBLIC_GAME_SERVER_URL`、最後に同一originの`/ws`を使う | readonly tokenの追加入力は不要 |
| セッション | 管理APIの現在sessionIdを接続URLへ上書きし、NOVA Runも同じIDへ切り替える。保存済み履歴を優先して復元する | 「新規Run」はNOVAの再生履歴のみ作り直す。Serverはリセットしない |
| 上映画面との連携 | 同一origin・ブラウザプロファイルの`BroadcastChannel`。Web Locksで各画面の重複操作を抑止 | 同じPCの専用タブ/別窓で運用。別PCへの遠隔操作は今回の構成に含めない |
| 操作画面の寿命 | ControlがStaff WebSocketを保持する | 上映中は操作タブを維持し、進行は別タブで開く |
| ゲーム進行 | NOVAは`STATE_SYNC_REQUESTED`と、Q02に合わせた解析開始・干渉開始を送信 | 最終送信・停止波は進行操作（最終送信は全チームREADYでServerが自動）。進行要求は操作画面だけが送り、上映画面の再生処理とは分離 |
| ヘルプ | 「操作方法」から`/staff/nova/guide`を開く。AUTO条件と待機理由を操作画面に表示 | [操作ガイド](nova-operation-guide.md)も参照 |

Q1観測案内の手動待ち、停止・再読み込み・セッション切替時のAUTO解除、二重再生抑止を維持する。

参照実装: [条件判定](../apps/web/src/features/nova/conditions.ts)、[再生エンジン](../apps/web/src/features/nova/engine.ts)、[Staff通信アダプタ](../apps/web/src/features/nova/server-adapter.ts)、[操作画面](../apps/web/src/app/staff/nova/control/page.tsx)、[上映画面](../apps/web/src/app/staff/nova/output/page.tsx)。

## 検証（2026-10-30）

Issue #68の組み込み後には、ローカル統合WorkerのStaff Cookie・管理API・Staff WebSocketで対象セッションへの同期を確認した。実NOVAの3D表示と音声素材でQ1の手動再生、別窓上映、Esc停止とAUTO解除をブラウザで確認した。会場機材での投影・音声・AR/Hardware連動は別途確認する。

- Web自動テスト41件、typecheck、lint、本番buildが成功。
- ローカル実Serverとの通し試験13項目成功。新規セッションで実Staffログイン・参加者4チームのQR認証を行い、回答・AR除去完了・大謎完了・停止波は実際のWebSocketメッセージを送信した。再生には既存の高速試験素材を使用。Q3連続再生、一時停止、Q5の確認待ち、Q6連続再生、重複通知、再接続時AUTO解除を確認。
- Edgeで実NOVAの3D・音声モードも検証。セッション `nova-auto-live-20261030` でQ2→Q3警告→Q3復旧案内→Q4→Q5信号源の再生状態を確認。Q4/Q5の条件が先に成立しても現在の台詞に割り込まない。
- ServerのgameClearedAt確定後も正常復帰未確認ならIDLEに止まることを実NOVAで確認。（送信案内の「会場準備」チェックは2026-11-02に廃止。最終送信への移行で自動開始する。）
- 正常復帰の確認操作後、実NOVAがQ05_SUCCESSを自動再生し、その終了後にQ06_ENDINGへ自動でつながることを確認した。（正常復帰チェックは2026-11-03に廃止。gameClearedAtの確定で自動開始する。Q01_INTROもゲーム開始で自動開始するよう変更した。いずれも実NOVAでは未確認。）
- Serverは `d21266c4e3201b410323b6dba28a3743c5cad110`。Serverコード・共通protocol・時間設定は変更していない。
- 2026-11-03: Q02に合わせた解析開始・未知信号の自動送信、全チームREADYでの最終送信（`ALL_READY`）、送信案内の分割と「送信！」の開始時刻合わせ、停止波の開始猶予7秒を追加した。自動テストとブラウザ試験で確認。実NOVAの3D・音声、会場の音響・LED・ARとの「送信！」のずれは未確認。

会場確認ゲートはローカル試験操作として通過させた。iPad/Hardware/会場照明の実機確認を意味しない。物理スピーカーの聞こえ方や会場での投影は別途確認する。
