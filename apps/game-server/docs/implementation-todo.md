# Game Server 実装TODO

更新日: 2026-10-17

後続のServer実装者向け。通信の正本は `packages/protocol`、座標契約は#19に合わせる。ARの固定RA・DECと、D1のWeb入力判定用 `correct_ra`・`correct_dec` は一致させる。

## 0. 現在の最優先目標: 実ARとの最小結合

**実AR → Server、Server → 実ARのWebSocket通信を確認する。全信号・全ゲーム進行・Hardwareの完成は今回の合格条件ではない。**

AR向けの実装範囲・JSON例・R-0〜R-3のチェックリストは [最小WebSocket接続ガイド](./real-ar-integration.md)、Server担当のマージ・公開状況・Secret管理は [公開・運用手順](./cloud-deployment.md) を正本とする。本書はゲーム全体の後続TODOを扱う。

1. **R-0**: 実ARの端末・アプリ・対象ブランチと接続環境を決める。
2. **R-1／R-2**: 既存Serverを実端末から到達可能にし、AR担当がMockではないWebSocket通信を最小実装する。
3. **R-3**: 実ARで `CLIENT_HELLO` → `CLIENT_HELLO_RESULT`・初回 `STATE_SYNC`、続いて `STATE_SYNC_REQUESTED` → 追加 `STATE_SYNC` を通し、実機の送受信記録を残す。

Serverの必要な受付・返信処理は実装済み。次は実ARとの接続作業を優先し、A-3〜A-7の全実装を前提にしない。模擬クライアントのPASSと実AR結合のPASSは区別する。Server起点event・演出の確認は追加項目とし、最小結合の前提にしない。

このブランチは新Schemaでの再公開待ち。実AR端末との結合は未確認。URL・公開版の記録は上記の文書へ集約する。

## 1. 目的と今回の範囲

完成までに必要な作業を、先に進める通信・永続化、WebのBE、クライアント連携、仕様決定に分ける。チェックは、この文書を作成した時点の実装状況を表す。クラウド上の適用状況や実機での動作を確認済みという意味ではない。

最終的なサーバー実装対象は、Web・AR・Hardwareとの双方向WebSocket通信基盤、Durable Object（DO）の接続・状態管理、DO Storage、D1の保存層、ARから受け取る確定済み通知の受理、および各クライアントへの結果・イベント配信とする。直近は上記Rの実AR最小結合に絞る。**WebのBEに当たるログイン・QR参加・管理HTTP API、Web入力の正誤判定・進行操作は別担当／後続作業**とする。この文書では全体完成に必要なため、それらもTODOとして記載する。

WebSocketの接続・検証・配信は通信基盤、`INTERFERENCE_START_REQUESTED` を受けてゲームを進める処理はゲーム機能、StaffがログインしてCookieを得る処理はWebのBE、という分担で考える。物理的にどのアプリへ置くかとは別の責務の区切りであり、WebのBEをすべて `apps/web` に置くと決めたものではない。

| 区分 | 担当する内容 | 着手時期 |
|---|---|---|
| R: 現在の最優先 | 実ARのHELLO・再同期による最小双方向通信 | 現在。実ARと結合する |
| A: 本番基盤 | 共通通信、DO／D1、端末認証、確定済みAR通知の受理 | A-1／A-2の必要部分は実装済み。残りはR達成後を基本とし、結合を妨げる不具合のみ先に直す |
| B: Web BE・ゲーム機能 | ログイン、QR参加、管理API、Web入力判定、Staff進行操作 | 別担当／後続。Aとの接続契約は先に合わせる |
| C: AR／Hardware連携 | 各アプリの接続、イベントからの演出、実機試験 | ARの最小通信をRとして先行。Hardware・全演出は後続 |
| D: 仕様確定 | 未定義message、共有Hardwareの接続経路、運用値 | 関係する実装の前に決める。全項目が決まるまでA全体を止めない |

参照する正本:

- [通信設計](../../../packages/protocol/docs/protocol-design.md)
- [メッセージカタログ](../../../packages/protocol/docs/message-catalog.md)
- [ゲーム進行](../../../docs/game-flow.md)
- [JSON Schema](../../../packages/protocol/schemas/README.md)
- [未決事項](../../../packages/protocol/docs/open-decisions.md)
- [DB設計](./database-design.md)

## 2. 現状の到達点

| 領域 | 実装されているもの | 本番に向けて残るもの |
|---|---|---|
| Wrangler | ルートの統合Worker設定、既存D1、SQLite-backed DOのbindingとDO class migration。`cloudflare/worker.ts` がWeb／`/ws`を振り分ける | 統合先 `machikane26` のSecret登録・ビルド設定・公開確認。手順は `cloudflare/README.md` |
| D1 | `migrations/0000`〜`0001`（設計上の10テーブルとindex、`correct_sensitivity` への改名）。参加登録・Participant Access・Observation・正解設定の参照（`src/storage/`）。ローカル用の登録・発行スクリプト `npm run dev:join-codes` | remote適用確認、端末・監査ログのrepository、本番の正解設定・観測地点のseed |
| DO Storage | `storage.get/put` でsession・teamを最小保存 | 設計書のSQLテーブル、全項目、transaction、処理済みrequest、二重処理防止 |
| WebSocket | `/ws`、Hibernation API、attachment、AR／HardwareのHELLO、Web検証関数の差し替え、Schema・role／対象検証 | 実AR結合、D1に基づく端末認証・割り当て、Web本番認証との結合、共有Hardwareの本番経路 |
| 状態同期 | AR／Hardware向けの部分的な `STATE_SYNC`。ARに座標値は送らない | 保存状態からの完全なsnapshot。停止波未開始、`activeEffects: []` など固定値を置き換える |
| 信号テスト | 模擬クライアントのHELLO・再同期・ `INTERFERENCE_STARTED` 配信、Schema・権限・HELLO期限・サイズ上限の回帰試験 | Rでの実AR双方向通信。保存障害・全ゲーム信号・実機演出の確認は別途必要 |
| Web | Participant Webとの通信（QR参加登録・Cookie照合・観測・中謎・座標・重複接続） | Staff Webの認証・操作（別担当）。Staff操作・AR通知のhandlerがないため、本物のServerでは参加者の段階は待機のまま進まない |
| AR | このブランチはREADMEのみ | 対象ARブランチの確定、実WebSocket／JSON codec／HELLO、Rの実機確認。別ブランチのMockに座標受信前提が残る場合も新契約へ合わせる |
| Hardware | C#の音源再生コード | WebSocket、protocolのeventとの対応、LED制御。現コードの `UNKNOWN_SIGNAL_RECEIVED` 等はprotocolのtype名と異なる |

現在の端末tokenはroleごとの環境変数で照合し、session・teamはURLから受け取っている。これは疎通確認用であり、本番の端末別credential・Staff割り当ての代わりにはしない。端末のゲーム状態初期化はHELLO認証成功後に行う。存在するsessionのD1確認は未実装で、本番化時に追加する。

## 3. A: 本番基盤のTODO（Rの最小結合とは別）

### A-1. 通信とWeb BEの受け渡しを決める

- [x] 認証済み接続情報の共通型を定義する。role、client／access／staff session識別子、許可されたsession・teamを持たせ、クライアント申告値と分ける。
- [x] Cookieの検証結果・失効・期限をWebSocket入口へ渡す契約を定義する。検証関数と内部DO bindingを使用し、外部から送られた認証用headerを信用しない。Web BEへの本物の検証処理の接続は後続作業。
- [x] 本番は同じ公開ホスト `machi26.gdgoc-osaka.jp`、通信は `/ws`、Cookieはhost-only、許可Originは本番Webのみとする。公開時のWorkers／Pages・DNS／Route設定は別途確認する。
- [x] テストでは認証済みidentityを検証関数の差し替えで注入する。本番entryには認証迂回を追加せず、ローカル専用WorkerでWeb BEの完成を待たずに通信を検証する。
- [x] `index.ts` からWorker入口、認証、接続情報、DOを切り出す。DOの最小保存処理はDOクラス内に保ち、SQL repositoryへの分離はA-4／A-5で行う。

接続契約は [認証とWebSocketの接続境界](./authentication-boundary.md)、回帰試験の実行方法は [Serverテスト](./testing.md) を参照。Web本番認証・実AR結合は別途必要。

完了条件: Webのログイン実装がなくても、テストidentityでrole／team／sessionの配信試験ができ、後から本物の認証へ接続できる。

### A-2. JSON Schemaに基づく共通通信

- [x] protocolのJSON SchemaからTypeScript型を生成／同期し、必要な実行時validatorを用意する。JSON Schemaを正本とし、独立した手書き型を増やさない。
- [x] 受信・送信をSchema検証する。typeごとのEnvelope、payload、UUIDのrequestId、timestamp、protocolVersion、stateVersion、未知fieldも対象にする。
- [x] roleごとに送信可能なtypeを制限し、認証済みidentity・割り当てとmessageのsession・teamが一致することを検証する。
- [x] resultを元のrequestIdへ対応させ、共通 `ERROR` のcode・retryableをSchemaへ合わせる。未知type、不正JSON、権限不足、無効phaseを区別する。
- [x] HELLO未完了の接続を時間制限付きで管理し、認証前にゲーム状態を作成・更新・配信しないようにする。
- [x] 切断・送信失敗・不正messageを処理し、1接続への送信失敗で他の配信を止めない。
- [ ] messageサイズ、接続監視、再接続の推奨値を設定化し、Dの実機試験で調整できるようにする。

2026-10-17: 33種類のmessage型と事前コンパイルvalidatorを生成し、`npm test` で生成物の同期を検査する。運用値は `src/config/transport.ts` に集約（64 KiB、HELLO 10秒、再接続1〜30秒＋jitter）。接続監視の方式・間隔・切断判定時間は未確定で、最後の項目は未完了。JSONのPING/PONGは追加していない。

`CLIENT_HELLO_RESULT` は元requestId、`ERROR` は有効な元requestIdが取得できる場合だけ同じ値を返す。`STATE_SYNC` はSchemaどおりrequestIdを持たない。既知だが未実装のゲーム操作は `INVALID_STATE` で拒否し、成功resultを偽造しない。実際のゲームphase条件はA-7／Bのhandler実装時に追加する。

HELLO期限はattachmentへ保存し、DO Alarmで無通信の未認証接続も切断する。今後ゲーム用Alarmを追加する際は同じ `alarm()` で期限を統合管理し、HELLO用Alarmを上書きしない。D1照合・端末割り当てはA-3以降。

完了条件: 正常messageがSchemaを通り、他role・他team・他sessionの操作が状態変更前に拒否される。

### A-3. 本番の接続経路と配信先管理

- [ ] `CLIENT_HELLO` のclientIdとcredential hashをD1の `managed_devices` で照合する。roleごとの共通tokenと、URLだけによる割り当てをテスト用途から置き換える。
- [ ] 未割り当てARも接続でき、Staffによる割り当て後に正しいsession・teamの状態を受け取れる構成を決める。
- [ ] **session非依存Hardwareへの接続経路を決める。** 現在はHardwareにも `/ws?sessionId=...` が必要。1台の接続を複数sessionのDOからどう参照・配信するかを定義する。
- [ ] 接続を保持するDOの配置、セッションDOとの内部連携、StaffによるAR再割り当てをまとめて設計する。DOのWebSocketを別DOへそのまま移せる前提にせず、接続維持か再接続かをprotocolと合わせる。
- [ ] direct／team／session／共有Hardwareへの配信関数を用意し、各messageの対象roleをカタログに従って指定する。
- [ ] credential失効・期限・端末交換・重複接続時の扱いを決める。Participantの同じCookieでの再接続で古い接続を閉じる処理（close code 4000）は実装済み。
- [ ] 接続情報をHibernation対応attachment等から復元する。プロセスのメモリだけを端末割り当てやゲーム状態の正本にしない。

完了条件: 別sessionへの誤配信がなく、未割り当てARと共有Hardwareを扱える。Hardwareのidentityにsession・team割り当てを追加して仕様を回避しない。

### A-4. DO Storageの本実装

- [x] DO StorageはSQLite-backed DOのKey-Value APIを正式に採用する（DB設計 3）。SQLテーブルへの移行は行わない。各keyの項目定義はDB設計 3.1〜3.4。
- [x] Participantの回答: session状態・team状態・処理済みrequest・最後の送信（`participant_progress`）を同じtransactionで更新し、保存後にresult・eventを送る。D1との照合（観測の再送）も実装済み。
- [ ] 初期化時にD1のsessionとteam集合を確認する。接続URLから任意sessionを作らず、A〜Dを一貫して初期化し、保存済みsessionIdとの不一致を拒否する。
- [ ] 開始／終了日時、停止波開始・終了日時、クリア確定時刻など、現在の型に不足する保存項目と制約を実装する。
- [ ] session状態、team状態、stateVersion、処理済みrequestを同一transactionで更新する保存インターフェースを作る。
- [ ] requestHashをtype、正規化payload、操作主体・対象などを含む定義に合わせて算出する。同じrequestId・同じ内容は保存済みresult、異なる内容は `CONFLICT` とする。
- [ ] 同じrequestIdに限らず、別requestIdで同じ完了通知が来ても状態遷移の条件で重複eventを抑止する。
- [ ] 保存成功後にresult／eventを送る順序を統一する。transactionの再実行中に送信しない。
- [ ] DO再生成・休止後も保存済み状態から再開する。古いkey/value保存データを残す場合は移行方針を用意し、開発データを破棄する場合は対象を明示する。

完了条件: 保存失敗では成功通知を出さず、並行request・再送・再起動で進行やeventが重複しない。DOが単一threadでも外部I/Oのawaitや複数保存の整合性をtransactionなしで保証できると考えない。

### A-5. D1 migration・repository

- [ ] 既存migrationをDB設計と照合し、PK／FK／CHECK／UNIQUE／indexをローカルD1で検証する。初期データが未投入であること自体は問題扱いしない。
- [ ] local／development／productionそれぞれのmigration適用状況を確認する。SQLファイルやbindingの存在だけで適用済みと判断しない。共有環境への適用は運用手順に従う。
- [ ] session・team・問題設定を取得するrepositoryを作る。正解値をParticipantのsnapshotや通常ログへ含めない。
- [ ] `managed_devices` の照合・割り当て取得・失効確認を実装する。端末credentialの発行・管理HTTP APIはBに分ける。
- [ ] Observationの追記・最新値・履歴取得を実装する。入力requestの処理はB。`(session_id, request_id)` の重複は同じ入力か照合できるようにする。
- [ ] 監査ログのrequest要約・重要event保存と秘密情報の除去を実装する。監査ログ失敗は構造化ログへ残し、確定済みDO状態を巻き戻さない。
- [ ] D1への入力保存とDOの処理済みrequest保存をまたぐ処理の再試行・復旧手順を決める。両者を単一transactionにはできないため、D1保存直後の停止でも入力を二重登録しない。
- [ ] Web認証用3テーブルの取得・発行・失効を保存層へ置く場合は、B担当と責務を合わせる。1回限りのjoin code交換、旧Access失効、新Access発行の整合性も契約に含める。
- [ ] テスト用session・team・問題設定・端末を再現できるfixtureを用意する。本番用の具体的な正解データは制作確定後に登録する。

完了条件: mockを介さずlocal D1で設定取得・端末照合・履歴・ログ保存を確認でき、Web BE担当はHTTP処理から共通保存層を利用できる。

### A-6. 完全なSTATE_SYNCと復旧

- [ ] AR／Hardwareのsnapshotを固定値から実際のDO／D1状態へ置き換える。未割り当てARのnullable項目もSchemaへ合わせる。
- [ ] Participant／Staff向けsnapshotの組み立て・配信基盤を用意する。実際のCookie認証との結合はBの完成後に行う。
- [ ] ARには `coordinatesRevealed` で完了・表示解禁状態だけを返す。ARは事前保持した固定RA・DECを表示する。D1の座標値をAR・Participant向けsnapshotへ含めない。
- [ ] Hardwareには継続中の演出だけを復元する。一度限りの成功音・過去の強制Step指示を、再接続だけで再送しない。
- [ ] 保存とevent配信の間に切断・停止が起きた場合は、再同期で状態を復旧する。切断中の成功音まで必ず4回鳴るという保証は現protocolにはないことを共有する。

完了条件: イベントを取り逃しても現在状態に戻れ、過去の一度限りの演出を勝手に再生しない。

### A-7. 確定済みAR通知のサーバー処理

- [ ] `INTERFERENCE_REMOVAL_PRESENTED` を受理する。認証・割り当て・phase・中謎正解済みを確認してから大謎を解放し、resultと `FINAL_PUZZLE_UNLOCKED` を返す。
- [ ] teamの初回完了で共有Hardwareへ `INTERFERENCE_COMPLETED` を1回送り、全team初回完了で `INTERFERENCE_ALL_TEAMS_COMPLETED` を1回送る。完了teamの判定はARの表示完了受理まで含め、正解判定だけで暗くしない。
- [ ] `FINAL_PUZZLE_COMPLETED` を受理する。解放済みを確認し、表示解禁状態を保存してARへ `FINAL_PUZZLE_COMPLETED_RESULT`（payloadは `accepted: true` のみ）、Participant／Staffへ `FINAL_PUZZLE_COMPLETION_CONFIRMED` を返す。座標値は返さない。
- [ ] Webの中謎入力・判定が未実装の間は、テストfixtureで正解済み状態を準備する。外部から自由に正解済みにできる本番APIは作らない。
- [ ] 大謎途中Step・filter判定・角度判定をサーバーへ追加しない。これらはAR内で実装する。

完了条件: ARの代わりのテストクライアントで、4team完了通知・重複通知・全team完了通知・大謎完了を検証できる。正常接続中は成功音用eventが4回、その後に減光用eventが1回届く。

### A-8. Alarmによる停止波終了の基盤

- [ ] 保存済み `stop_wave_effect_ends_at` に基づいてAlarmを予約し、クリア確定を一度だけ行う共通処理を実装する。
- [ ] 演出開始状態の保存後にAlarm予約が中断した場合、再送・次回処理・復旧時に同じ終了時刻で再予約する。終了時刻を過ぎていればその場で確定する。
- [ ] Alarmの再実行でもクリアを二重確定せず、開始eventを再送しない。開始時刻・終了時刻を再試行で延長しない。
- [ ] 演出秒数とteam結果確定ルールはDで確定し、開始requestの処理はBでつなぐ。基盤はテスト値で先に検証する。

完了条件: Webから演出完了通知を集めず、DOが休止・再起動しても終了時刻を基準にクリア状態へ復旧できる。

### A-9. テスト・Wrangler運用

- [ ] Schemaの正常／異常fixture、保存制約、並行更新、同一／別requestIdの重複、権限・配信範囲を自動検証する。
- [ ] 2session・各4team・共有Hardwareの構成で誤配信と重複演出通知を検証する。
- [ ] D1保存後の停止、監査ログ失敗、WebSocket配信失敗、DO再起動、Alarm再実行の復旧を検証する。
- [ ] [WebSocket回帰試験](./testing.md) を複数イベント・再接続へ拡張し、送受信JSON全体もSchemaで確認する。
- [x] テスト用HTTP入口と状態操作をテスト専用entry・DOへ分離する。通常Serverにはテスト用flag・HTTP操作を持ち込まない。
- [ ] Cloudflare Workerは単一とし、試験用session IDを通常運用と分ける。コード・secret・binding変更は全sessionへ影響する前提で確認し、binding変更後の型生成を手順化する。ローカル開発はWranglerのlocal storageを使う。
- [ ] workspaceの依存関係・lockfile管理と検証commandを統一する。game-serverのtypecheck／testがルートからも実行されるようにする。
- [ ] requestId・sessionId・stateVersionで追える構造化ログと、接続・配信・保存・Alarm失敗を調べる手順を用意する。
- [ ] README／DB設計の「実装なし」「migrationなし」など、実装に追いついていない記述を更新する。

完了条件: 新しい開発環境で起動・migration・疎通試験を再現でき、本番へテスト用設定を持ち込まずにデプロイできる。

## 4. B: 全体完成には必要だが、今回実装しないWeb BE・ゲーム機能

ここにはWebのBEと、Web起点の判定・進行処理をまとめる。すべてAR／Hardware完成待ちではなく、仕様が確定している機能は別担当がAと並行実装できる。

| TODO | 通信元 → サーバー → 通信先 | Aから提供するもの／残る前提 |
|---|---|---|
| [ ] Staffログイン・ログアウト、Cookie発行・検証・10時間失効 | Staff Web → HTTP → Web BE | D1保存層、WebSocketへの認証情報受け渡し |
| [ ] QR発行・再発行、join codeの1回限り交換、Participant Accessの発行・失効・後日談期限 | Staff／Participant Web → HTTP → Web BE | 交換（`POST /api/auth/participant/join`）・Access発行と旧Access失効・Cookie照合・Staffの `PARTICIPANT_JOIN_QR_REQUESTED` による発行・再発行とARへのQR表示指示は実装済み。Staffログイン・Cookie照合、session準備API、AR端末の登録・切替・CONNECTED/READYの照合（[session-switch.md](./session-switch.md)）も実装済み。Staff Webの画面とARの描画・報告が残る |
| [ ] session作成・一覧・選択、端末登録・credential発行／失効・AR割り当ての管理機能 | Staff Web → 管理HTTP API等 → D1／接続管理 | API形式は担当間で確定。保存・接続管理はA |
| [x] 観測の入力受理、保存成功後のresult | Participant Web → Server → 送信元のParticipant Web | 受理・小謎の角度の判定（`correct`）・D1保存・再送は実装済み。観測結果はteam間で共有しない。許容幅は正解Yawを中心に角度の最短距離（0°と360°を同一視）で±10°（境界含む）を許容 |
| [ ] Observation終了／Analysis開始、通常の開始・終了条件 | Staff Web → Server → 確定した対象role | 条件とmessageがDで未決 |
| [ ] `INTERFERENCE_START_REQUESTED`、result、`INTERFERENCE_STARTED` | Staff Web → Server → 同sessionのWeb／割り当て済みAR・共有Hardware | 正常な前phaseの検証、DO transaction、共通配信。テスト入口を本番handlerと同一視しない |
| [x] 波長・感度の更新受理、正誤判定、正解後ロック、初回 `INTERFERENCE_CLEARED` | Participant Web → Server → 対象teamのAR | `INTERFERENCE_SETTINGS_SUBMITTED`／RESULT をprotocolへ追加して実装 |
| [ ] `FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED` とresult、`FINAL_PUZZLE_STEP_SET` | Staff Web → Server → 接続中の対象AR | 未接続拒否、overrideRequestId。全Stepで座標値なし。Step 3のみ表示解禁・Web完了通知、過去指示をsnapshotへ保存しない |
| [x] `COORDINATES_SUBMITTED` とresult、正解時の `TEAM_READY` | Participant Web → Server → 該当teamのParticipant／Staff Web | 実装済み。本番のcorrect_ra／correct_decはARの固定値と一致させて登録する（未確定） |
| [ ] `FINAL_TRANSMISSION_REQUESTED` とresult、`FINAL_TRANSMISSION_STARTED` | Staff Web → Server → 同sessionのParticipant／Staff Web | 停止波ボタン画面への遷移。全team READYは必須条件にしない |
| [ ] `STOP_WAVE_EFFECT_REQUESTED` とresult、`STOP_WAVE_EFFECT_STARTED` | Staff Web → Server → 同sessionのWeb／AR・共有Hardware | 開始・終了時刻の保存、AのAlarm。Participantのボタン押下を条件にしない |
| [ ] session終了・次sessionへの切り替え、team結果、旧参加者の読み取り制限 | Staff Web → Server → 対象クライアント | Dのpayload・結果ルール、AR割り当て更新、共有Hardwareのリセット方針 |

Participantの停止波ボタン押下はWeb内の演出であり、その押下報告API・message・DB保存は作らない。D1とDOの間にも公開WebSocket APIは作らず、Worker内のbinding／保存処理を使う。

## 5. C: AR／Hardwareの実装と合わせて進めるTODO

### C-1. 最小クライアントは先に作れる

- [ ] AR担当: R-0〜R-3に従い、対象の実ARでWebSocket接続、HELLO、STATE_SYNC_REQUESTED、STATE_SYNCの送受信ログを確認する。最小結合は全event対応や自動再接続を前提にしない。
- [ ] 最小結合後、ARの自動再接続・完全STATE_SYNC適用・各eventの演出接続を進める。別OSのARを提供する場合は同じSchemaで互換性を確認する。
- [ ] Hardware担当: C#のWebSocketクライアントでHELLO、STATE_SYNC、eventのログ表示、再接続を実装する。
- [ ] 共通の接続URL・protocolVersion・Schemaに合うfixture・エラー例・credential設定方法を各担当へ共有する。
- [ ] 通信層から `startInterference`、`playSuccessSound`、`dimLight` 等の演出処理を呼ぶ境界を作る。最初はログ、後から実演出へ接続できるようにする。

直近の完了条件はR-3の実AR双方向通信。Hardware側の最小接続確認は別の後続チェックとし、AR結合の合格を待たせない。

### C-2. ARの演出・完了通知

- [ ] `INTERFERENCE_STARTED` でノイズを開始し、対象teamへの `INTERFERENCE_CLEARED` で除去する。
- [ ] ノイズ除去後の表示が完了した時点で `INTERFERENCE_REMOVAL_PRESENTED` を送る。切断後の再送には元のrequestIdを使う。
- [ ] 大謎のfilter認識・角度判定・3 Step進行・妨害線除去をローカル実装し、完了時だけ `FINAL_PUZZLE_COMPLETED` を送る。
- [ ] ARに固定RA・DECを事前保持し、通常完了resultの `accepted: true`、Staffの `step: 3`、再同期の `coordinatesRevealed: true` で共通星座演出・座標表示を解禁する。座標値は受信しない。通信再接続で途中Stepを維持し、アプリ再起動時は未完了のみStep 0へ戻す。
- [ ] `FINAL_PUZZLE_STEP_SET` をoverrideRequestIdで一度だけ適用する。未接続時・切断直後のStaff再操作とStep 3復旧を確認する。
- [ ] `STOP_WAVE_EFFECT_STARTED` を開始・終了時刻に合わせて実行する。session再割り当てで旧teamの状態を破棄する。

### C-3. Hardwareの音・光

- [ ] C#内の独自event名とprotocolのtype名の対応を整理し、protocolのtypeで受信できるようにする。
- [ ] `INTERFERENCE_STARTED` を警告演出へ、`INTERFERENCE_COMPLETED` を成功音へ、`INTERFERENCE_ALL_TEAMS_COMPLETED` を減光へ結び付ける。
- [ ] 4teamが連続・ほぼ同時に完了したときの成功音をキュー再生するか重ねるか決める。4件受信しても再生処理の上書きで音が消えないようにする。
- [ ] 4件目の成功音と減光の実行順を確認する。「成功音を鳴らし始めてから暗くする」か「再生し終えてから暗くする」かを合わせる。eventの送信順だけでは再生完了待ちを保証しない。
- [ ] LEDの接続方式、明るさ、フェード時間、通常時への復帰、機器リセットを実機で決める。これらの値は演出側の設定として調整できるようにする。
- [ ] `STOP_WAVE_EFFECT_STARTED` の時刻同期、再接続時の継続演出、過去の成功音を再生しない動作を確認する。

### C-4. 結合・現地試験

- [ ] Staff操作→警告画面・ARノイズ・Hardware警告音を通して確認する。
- [ ] 4teamが異なる順番で中謎完了→成功音用通知4回→全team完了後の減光を確認する。
- [ ] AR大謎完了→座標表示→Web入力→READY→最終送信→停止波→クリアを通して確認する。
- [ ] Wi-Fi切断、端末スリープ、ARアプリ再起動、Hardware再起動、Worker更新、次session切り替えを実機で確認する。
- [ ] 会場ネットワーク上でwss接続、遅延、音声再生待ち、時計差、再接続の実測を行い、運用値へ反映する。

## 6. D: 先に整理する仕様と、実機で調整する仕様

| TODO | 必要になるタイミング | 現状と扱い |
|---|---|---|
| [ ] 決定済みの中謎正解590 nm／Highをサーバーの問題設定へ登録 | 中謎の判定実装時 | 正解は全team共通。現在のブランチに選択肢・sensitivity改名・Yaw 90°／135°／210°・仰角45°の決定が反映されているか、関連実装前に正本と照合する。本番RA/DECの決定と実機での角度検証は別途必要 |
| [x] 中謎の更新request／resultと正解後の操作ルールを確定 | Bの中謎入力とAの関連validator実装前 | `INTERFERENCE_SETTINGS_SUBMITTED`／RESULT（message-catalog 4.2）。正解後は `INVALID_STATE` |
| [ ] session非依存Hardware／未割り当てARの接続先とDO間配信を決める | A-3の本番接続実装前 | 接続系のsessionIdはnullable。ゲームeventのsessionIdは非nullという現Schemaとの整合も確認し、現在のテストURLを本番仕様として固定しない |
| [ ] DIM_LIGHTと `activeEffects` の関係、切断中の演出の扱いを決める | A-6のHardware同期を完成させる前 | 現仕様では完了eventは再送しない。減光状態を継続演出として復元するか、再起動時にどう合わせるかを明示する。WebSocketだけで物理演出の必達・exactly-onceは保証されない |
| [ ] 警告音などの追加演出、effect識別、必要なら演出完了通知を定義 | Cの実演出結合時 | `SUCCESS_SOUND`／`DIM_LIGHT` は確定済み。ACKや再送が必要なら先にprotocolへ追加する |
| [ ] 観測の選択肢・履歴取得経路・Staff配信、Analysis開始条件とmessageを決める | Bの観測・Analysis実装前 | [未決事項](../../../packages/protocol/docs/open-decisions.md) の対象 |
| [ ] 停止波の長さ、team結果確定、session切り替えmessageとAR割り当て方法を決める | Bの停止波・終了機能完成前 | Aの保存・Alarm・復旧基盤はテスト値で先行可能 |
| [ ] 既存ドキュメント・Schema間の型／nullable／ID制約の不一致を解消 | 関連validator・migration実装前 | 例: ID形式は共通Schemaに定義がある一方、DB設計には未決記述が残る。判明分だけ正本へ合わせる |
| [ ] ping・切断判定・backoff・messageサイズ・credential保持／失効確認方法を確定 | 初期値はA、最終調整はCの接続試験後 | Cloudflareの仕様と会場実測に合わせ、各言語で同じ運用にする |
| [ ] ログ・processed requestの保持期間、バックアップ・復旧、緊急credential交換の手順を決める | 本番運用開始前 | session中の重複排除に必要な記録を途中で消さない |

## 7. 推奨順序と完成判定

1. **R-0〜R-3（現在）**: 実ARの対象と接続先を決め、既存ServerのHELLO・再同期を実アプリから通して記録する。A-3〜A-7の全完成を待たない。
2. **最小結合後にA-2残項目〜A-5**: 接続監視、端末別認証・本番接続経路、配信基盤、DO SQLとtransaction、D1 repositoryを実装する。共有Hardwareと未割り当てARの経路もここで整理する。
3. **A-6〜A-9**: snapshot、AR通知、全team完了、Alarm、障害・再送テストを完成させる。Cの実クライアントで対応信号を順次結合する。
4. **Bの結合**: 別担当のWeb認証・管理API・ゲーム入力／Staff操作を共通基盤へ接続する。テスト用HTTP操作に依存しない本番経路で通す。
5. **C-2〜C-4とDの残項目**: 本物の演出・現地通信・session入れ替えを試験し、本番設定と運用を確定する。

- [ ] **現在の目標の完成**: R-3の実AR→Server／Server→実ARのWebSocket通信を、実アプリの送受信記録付きで確認した。模擬試験だけではチェックしない。
- [ ] 本番基盤の担当範囲の完成: Web BEを除いたAの保存・通信・AR通知処理が、模擬クライアントとlocal D1／DOで検証済み。Bへ渡す契約と未実装範囲が明確になっている。Rの最小結合とは別の判定。
- [ ] システム全体の完成: Bを含む本番経路、実AR、共有Hardware、4teamのゲーム進行、切断復旧、session切り替えが通り、本番環境でmigration・設定・運用手順を確認済み。

## 8. Cloudflare実装時の参照

- [Rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/): ゲームsession単位の状態管理と永続化を設計する際の参照。
- [WebSocket Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/): 接続とattachmentの復元を実装する際の参照。
- [SQLite-backed DO Storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/): SQL、transaction、Alarmを実装する際の参照。
- [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/): 番号付きmigrationと適用状況を管理する際の参照。
