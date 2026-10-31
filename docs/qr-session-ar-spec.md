# QR・ゲームセッション・AR端末管理仕様

更新日: 2026-10-26
状態: 本番フローは採用済み。管理3メッセージはSchema・生成型・validatorを実装し、カタログにJSON例を追加済み。HTTP API・管理DO・管理入口・業務上の照合・AR動作は実装対象であり、この文書だけで実装済みとは扱わない。

## 0. 最初に読む: これから何を実装するか

スタッフが「次のセッションを準備・端末を切替」を操作すると、新しいゲーム枠を作り、登録済みAR端末の接続先を切り替え、それぞれに参加QRを表示する。固定チーム枠はA〜Dだが、端末の登録数は0〜4台を許容する。Staff画面は対象台数Nに対する「準備完了 k/N」を表示し、0台なら「AR端末なし」と表示する。

すでにあるDO初期化、#26の参加登録・Cookie発行、#34のQR発行・AR配信を利用する。追加する主な処理は、本番sessionの作成、端末割当の保存、切替指示、AR側の切替・描画、完了通知の確認である。

| 担当 | 作るもの | 大まかな着手順 |
|---|---|---|
| Web BE／Server・通信担当 | Staff認証、本番session作成API、端末管理DO、割当検証、切替指示・ACK処理、#34との接続 | 既存PRと確定済み契約を確認 → session準備 → 割当・切替 → QR発行との連携 → 4台の完了集計 |
| AR班 | 管理接続、旧sessionの解除、新sessionへの接続、QR待機画面、`CONNECTED`／`READY`通知 | 既存transport確認 → 固定sessionで#34のQR表示 → 管理指示による切替 → ACK・再接続 → 実機試験 |
| Staff Web担当 | 準備・一括切替ボタン、対象sessionの選択、QR発行要求の自動送信、端末別状況と再試行表示 | API接続 → 新sessionのStaff用WebSocket接続 → `CONNECTED`後のQR要求 → 進捗表示 |

実装は[共通の進め方](./session-preparation-and-ar-switch-guide.md)から確認し、[Web BE班の手順書](./session-preparation-web-be-guide.md)と[AR班の手順書](./session-preparation-ar-guide.md)に分かれて進める。人が担当範囲と順番を判断できる概要と、実装者・AIが判断を揃えるための詳細条件を分けて記載する。

予約・チケット販売、ゲーム中の正誤判定、説明開始などの全ゲーム進行処理は今回の追加実装の対象外。参加者によるQR読取とゲーム開始は、この準備フローの後に行う別の操作である。

## 1. 採用した7段階のフロー

1. スタッフが新sessionを準備し、一括切替を操作する。
2. Serverが希望割当を保存して、登録済みの対象端末（0〜4台）へ切替指示を送る。
3. ARが旧QR・旧ゲーム接続・旧処理を解除し、新sessionへ接続する。
4. ARが`CONNECTED`を返し、Serverも実際の接続・割当を確認する。
5. Staff Webが#34の`PARTICIPANT_JOIN_QR_REQUESTED`を送る。操作は自動で続けてよい。
6. ARが`PARTICIPANT_JOIN_QR_SET`を受けてQRを描画し、`READY`を返す。
7. Serverが割当世代と最新のQR発行IDを照合し、Staffへ「準備完了 k/N」と表示する。

`CONNECTED`は新ゲーム接続の認証・初回`STATE_SYNC`まで、`READY`は今回発行されたQRの表示までの通知。QR発行の成功RESULTを受けただけでは`READY`にしない。`READY`をQR発行の開始条件にすると循環待ちになるため、発行開始条件は検証済み`CONNECTED`とする。

「準備完了 k/N」はAR側の準備完了を表す。参加者4チームのログイン完了やゲーム開始を意味しない。参加者の参加状況は別に表示し、ゲーム開始は別のスタッフ操作で行う。対象は切替受付時の登録端末に固定し、未登録枠は待たない。対象が0台なら旧sessionの終了など切替処理が成功した時点で完了とし、ARなしでゲームを開始できる。1台以上なら対象端末すべてのREADYを待つ。以下の4台・4/4の例はN=4の場合を示す。

予約時に渡すチケットは予約枠・受付確認用とし、ゲーム参加QRとは分ける。受付後にスタッフがチームを案内し、各teamの代表スマートフォン1台がその場所のAR端末に出たQRを読む。AR端末はスタッフのゲーム開始までQR待機画面を表示し、読取だけを契機にAR体験へ切り替えない。

## 2. 既存実装と今回の追加範囲

2026-10-26に取得したmain・関連PRを基準とする。PRの実装済みとmainへのマージ済みは区別し、作業開始時に採用コミットを両班で揃える。

| 基盤・PR | 確認した範囲 | 再利用・追加の判断 |
|---|---|---|
| mainのGame Server | `GAME_STATE.getByName(sessionId)`による振り分け、DOのsession/team初期化、HELLO・STATE_SYNC、試験用`prepare` | DOの基盤は再利用。本番用の新session発行・D1登録・DO初期化をまとめたStaff APIは追加する |
| [#26](https://github.com/gdsc-osaka/machikane26/pull/26) `ce929213` | 参加code保存・交換、`POST /api/auth/participant/join`、参加Cookie検証。開発スクリプトはローカルD1にsession・A〜D・モック正解・codeを登録 | 参加APIは再利用。開発スクリプトを本番session作成APIとして実行しない |
| [#34](https://github.com/gdsc-osaka/machikane26/pull/34) `186cdcf2` | QR用Schema、Serverのcode発行・失効・対象AR配信。baseは#26。ARの枠切替・Staff UI・AR UI・本番Staffログインはスコープ外 | 発行・配信は再利用し、切替フローと表示完了確認を追加する |
| [#35](https://github.com/gdsc-osaka/machikane26/pull/35) `ba3ade5c` | 変更一覧にiOS実通信transport・本番セッション統合がある | AR班が既存実装と統合する。現在checkoutのMockだけを見て通信を一式作り直さない。QR・管理切替の対応済み範囲は別途コードで確認 |

#26・#34は説明と関連するServerコード、#35はPR情報・変更一覧を確認した。いずれも確認時点ではOPEN。実機試験完了や公開済みであることまではこの表から判断しない。

## 3. 接続と保存先

### 3.1 ゲーム接続と管理接続

- ARは管理用WebSocketとゲーム用WebSocketを持つ。管理用はsession非依存で接続先を固定し、切替中も維持する。
- 管理用の追加入口案は`/ws/device-control`。HTTP Upgrade後に端末を認証する。既存のゲーム用`/ws`とは別にルーティングし、接続先にゲームsessionIdを要求しない。
- ゲーム用は既存の`/ws?sessionId=…&teamId=…`を使い、切替時に閉じて新sessionへ接続する。新しい接続では`CLIENT_HELLO`と初回`STATE_SYNC`が必要。
- Staffのsession作成・切替要求・進捗取得はHTTP。#34のQR発行要求は、新sessionに接続したStaffのゲーム用WebSocketから送る。
- 1sessionにつきGameState DOは1つ。その中でA〜Dを管理する。会場単位に、sessionを跨いで存続する端末管理DOを1つ追加する。
- 既存の`GAME_STATE.getByName(sessionId)`の命名を維持する。prefixを付け直して別の保存領域へ切り替えない。Dashboardで個別DOを手作業作成する運用にはしない。

端末管理DOは切替の進行管理と管理接続を担当し、ゲームの正誤判定・進行状態を持たない。管理消息は新しい管理用入口で認証・検証し、ゲームsessionを必須とする既存ルーターへそのまま流さない。

### 3.2 保存先と正本

| 保存先 | 保持する情報 |
|---|---|
| D1の既存`game_sessions`・`session_teams`等 | sessionの静的情報、A〜D。正解は共通の `game_puzzle_configs` 1行 |
| D1の既存`managed_devices` | `client_id`、credential hash、失効、接続を許可するsession/teamの割当 |
| D1への追加設計 | 固定`teamSlot`、`assignmentVersion`、対応`switchId`、session準備の冪等性・進捗など既存列で足りない情報 |
| 端末管理DO Storage | 切替操作、4台分の希望割当、進捗、最後に適用・QR表示を確認した割当、QR発行ID・期限、処理済み要求 |
| GameState DO Storage | そのsessionのゲーム進行、team状態、処理済みゲームrequest |
| D1の既存参加認証テーブル | #26・#34のjoin code hash、参加Access。生code・完全なjoin URLを追加永続化しない |

端末identityと接続許可割当は既存D1を再利用し、別の端末台帳を作らない。管理DOの「希望割当」は切替操作の目標、「適用済み割当」は完了を確認した結果であり、D1と独立した接続認可の正本にはしない。

D1と複数DOをまたぐ処理は単一トランザクションではない。途中状態と要求IDを保存し、同じ操作の再実行で復旧する。管理DOが切替操作を保存 → D1の割当を更新 → 更新成功を確認して指示を配信、の順とし、保存前に指示を送らない。再開時はD1のversion・switchIdと照合し、二重更新しない。

## 4. identity・操作ID・状態

- `clientId`は既存protocolと同じ物理端末ID。別の`deviceId`を新設しない。サーバーが端末credentialと`managed_devices`を照合して確定する。
- 固定`teamSlot`はA〜D。通常のsession切替では変更しない。端末交換は旧credentialの失効と再登録を伴う別操作。
- `switchId`は一括切替の操作ID。`assignmentVersion`は端末ごとに割当を変えるたび単調増加する番号。同じ操作の再送・再試行では増やさない。
- `issueRequestId`は#34のQR発行requestのID。`switchId`・`assignmentVersion`・ゲームの`stateVersion`とは用途が異なる。

| 端末の切替状態 | 意味 |
|---|---|
| `PENDING` | 希望割当を保存したが、新sessionの接続確認が未完了 |
| `CONNECTED` | ARの通知とServer側の実接続・認証・初期同期の確認が揃った |
| `READY` | 現在の割当で、最新の成功発行IDのQRを描画した通知を検証済み |
| `FAILED` | 接続・認証・描画などが失敗。再試行条件と原因を表示する |

タイムアウトとオンライン状態は別の情報として保持する。過去の`READY`履歴は残してよいが、切断・期限切れ・新たなQR発行後も現在の準備完了として表示し続けない。現在有効な件数と、最後に完了した履歴を区別する。

session作成の進捗、端末切替状態、GameStateの`GameStatus`／`GamePhase`を混同しない。この準備処理のために既存ゲームenumへ`CONNECTED`／`READY`を追加しない。

## 5. 追加HTTP API案と確定済み管理契約

HTTP APIの詳細は以下の案を基に実装する。管理3メッセージは、JSON形式を[Schema](../packages/protocol/schemas/device-control.schema.json)、送信条件・受理条件・JSON例を[メッセージカタログ](../packages/protocol/docs/message-catalog.md)、認証・再送を[プロトコル設計](../packages/protocol/docs/protocol-design.md)に確定済み。両班はこれらを利用し、切替メッセージを再設計しない。既存の参加QR用契約も置き換えない。

### 5.1 Staff向けHTTP

| API案 | 入力・結果 |
|---|---|
| `POST /api/admin/sessions` | `requestId`を受け、共通正解が登録済みならServer発行の`sessionId`と準備状態を返す |
| `POST /api/admin/device-switches` | `requestId`・`targetSessionId`を受け、`switchId`を返す。HTTP成功は操作受付を表す |
| `GET /api/admin/device-switches/{switchId}` | 各端末の進捗・検証済み接続・QR発行状況・表示完了・エラー・現在の完了件数を返す |

Staff Cookie・Origin・必要なCSRF対策を既存の認証方針に合わせる。新規sessionは`WAITING`等の開始前状態で初期化し、試験用`prepareIntegrationSession`の`ACTIVE / ANALYSIS`を流用しない。同じ作成requestIdでは同じsessionを返す。

Staff画面の1操作で上記の作成→切替APIを順に呼び出してよい。session作成後に切替が失敗しても同じsessionで再試行し、ボタンの二重押しやHTTP再送で別sessionを増やさない。ゲーム進行中の旧sessionは先に終了・中止させる。会場の未完了切替中に別の切替を重ねない。

### 5.2 AR管理WebSocketの確定済みメッセージ

| 方向 | message | payloadの主要項目 |
|---|---|---|
| Server → AR | `AR_SESSION_ASSIGNMENT_SET` | `switchId`、`assignmentVersion`、`sessionId`、`teamId`。envelopeのrequestIdは禁止 |
| AR → Server | `AR_SESSION_SWITCH_STATUS` | `switchId`、`assignmentVersion`、`status`、`issueRequestId`。FAILEDだけ`errorCode`・`retryable`も必須。envelopeのrequestId必須 |
| Server → AR | `AR_SESSION_SWITCH_STATUS_RESULT` | `ok: true`、`switchId`、`assignmentVersion`。元報告のrequestIdを返す |

ARが送れるstatusはCONNECTED／READY／FAILED。issueRequestIdは常に項目必須で、CONNECTEDはnull、READYは今回の発行UUID、FAILEDはerrorCodeに応じてUUIDまたはnullとする。QR_UNAVAILABLEでは発行IDも失っていればnullを許可する。厳密な組合せはSchemaに従う。

3メッセージはenvelopeのsessionId・teamIdをnullに固定し、stateVersionは禁止する。端末IDは認証済み接続から確定する。管理接続の認証は既存CLIENT_HELLO／CLIENT_HELLO_RESULTを再利用し、最新の割当を通知する。公開管理入口とこの受信処理は後続実装。

管理接続が復帰したらServerは最新割当を再通知する。同じswitchId・versionではARは現在の進捗を照合し、不足する処理だけ再開・再報告する。旧versionは無視し、同じversionで異なるswitchId・割当が届いたら矛盾として拒否する。

ゲーム用eventとenvelopeは既存protocolを使う。管理状況の同じ報告の再送では同じrequestId・payloadを使い、状態が変わる報告は新しいIDにする。Serverは検証・保存後に受理RESULT、拒否は既存ERRORを返す。管理メッセージのために仮のゲームsessionを作らない。

## 6. 7段階を実装する際の条件

### 6.1 session準備と割当保存

Serverは一意なsessionIdを発行し、D1にsession・A〜D・本番設定を登録して、対象GameState DOのsession/teamを冪等に初期化する。完了前は切替を受け付けない。D1登録だけ、またはstubを取得しただけで「準備完了」にしない。

固定A〜Dと4端末の重複・欠落・失効を検証する。操作と希望割当を永続化し、D1の認可割当を更新してから、各端末の管理接続へ切替指示を送る。旧GameState側の端末権限・接続も無効化する。

### 6.2 AR切替とCONNECTED

ARは旧QRを先に消し、旧ゲーム接続、入力、timer、非同期タスク、購読、未送信ゲームrequestを解除する。管理接続は維持する。旧イベントを新sessionへ再送しない。

新ゲーム接続でHELLO認証と初回STATE_SYNCを終え、割当session/teamが一致したら`CONNECTED`を返す。Serverも認証済みclientId・session/team・割当version・実接続を確認する。ARの自己申告だけではQR発行可能にしない。Server側の接続通知とARの報告は到着順に依存せず照合する。

### 6.3 Staff Webから#34を呼ぶ

Staff Webは新sessionのStaff用WebSocketを開き、検証済み`CONNECTED`になったteamについて既存`PARTICIPANT_JOIN_QR_REQUESTED { teamId }`を送る。切替APIからARへ直接codeを発行・返却する別経路は作らない。

Serverは発行前に現在の操作・clientId・割当versionを対応付け、発行成功後に最新`issueRequestId`と`expiresAt`を管理側へ記録する。対象ARへの送信前にも割当が変わっていないことを確認する。現在の割当に対する記録が完了してから`PARTICIPANT_JOIN_QR_SET`を配信し、QR通知直後の`READY`を照合できるようにする。

Staffブラウザを閉じてもsessionと切替操作は残す。ブラウザ不在中は「AR接続済み・QR要求待ち」としてよく、Serverが自動でStaff requestを偽装する必要はない。画面復帰時は保存済み操作と発行IDを確認し、未送信だけを続ける。

### 6.4 描画とREADY

ARは現在のゲーム接続から来た`PARTICIPANT_JOIN_QR_SET`の`joinUrl`を加工せずQR化する。team名・参加案内・期限を表示し、描画が完了してから`READY`を返す。画像生成やメッセージ受信だけを表示完了としない。

Serverは次をすべて確認してから、その端末を準備完了に数える。

- 認証済みの現端末であり、現在の`switchId`・`assignmentVersion`・session/teamと一致する。
- 新GameStateへの認証・初期同期と、現在有効な接続が確認できる。
- `issueRequestId`が今回の割当で最新の成功発行IDである。
- 発行期限がServer時刻で有効であり、旧発行への失効・置換と矛盾しない。

同じACKを繰り返しても件数を加算せず、端末単位で集計する。対象N台が条件を満たしたときだけ「準備完了 N/N」を表示する。0台ならARのACKを待たず、旧session終了などの切替処理が成功した後に完了とする。ACK処理でゲームを開始しない。

## 7. #26・#34のQR契約と再試行

| 方向 | 既存message/API | 内容 |
|---|---|---|
| Staff → Server | `PARTICIPANT_JOIN_QR_REQUESTED` | payloadは`teamId`。requestIdで要求を識別 |
| Server → Staff | `PARTICIPANT_JOIN_QR_REQUESTED_RESULT` | 成功時は`ok`・`teamId`・`expiresAt`。code・URLは返さない |
| Server → 対象teamのAR | `PARTICIPANT_JOIN_QR_SET` | `issueRequestId`・`joinUrl`・`expiresAt` |
| Participant Web → Server | `POST /api/auth/participant/join` | `/join?code=…`のcodeを参加Cookieに交換 |

全envelope・失敗時payloadは#34の`packages/protocol/schemas/participant-join.schema.json`等を正本とする。この表はその要約。

#34で確認した既存の振る舞いは次のとおり。

- codeは25分・1回限り。D1にはhashだけを保存し、同じteamの未使用codeを新規発行時に失効させる。
- AR未接続なら発行せず`INVALID_STATE`。D1のteam未登録は`TEAM_NOT_FOUND`、session終了後は`INVALID_STATE`。
- 同じrequestIdの再送では保存済みRESULTだけを返し、QRは再発行・再配信しない。内容が違う再送は`CONFLICT`。
- 本番Staff Cookie照合は別途必要。Staff UIとARでのQR描画も#34には含まれない。

通信の再送は同じrequestId、QRを新しく出し直す操作は新しいrequestIdを使う。ARがURLを失ったとき、同じrequestIdの再送で復元できるとは扱わない。再発行成功後は旧`READY`をそのまま流用せず、新しい発行IDで表示を確認する。発行に失敗しただけで有効な旧QRを失効させる変更は加えない。

ARは有効なQRをメモリに保持してよいが、完全なURLをログ・分析・クラッシュ収集へ出さない。`expiresAt`を過ぎたら消す。再接続・アプリ再起動でQRを失った場合はStaff側の明示的な新規発行で復旧するのを初版の基本とする。既存の参加者Cookieの置換・旧接続切断は#26の仕様に従い、並行して複数の有効Accessを作らない。

## 8. 再接続・部分失敗・旧状態の遮断

| 状況 | 必要な処理 |
|---|---|
| 1台オフライン | 希望割当を残す。3台の完了と区別し、4/4にしない。復帰時に最新割当を配信 |
| 指示またはACKの再送 | 同じswitchId・versionのまま冪等に扱う。失敗端末だけ再試行 |
| AR切断 | 最終完了履歴と現在の疎通を分け、現在準備完了として数え続けない |
| 旧接続からの遅延event | ARは接続世代で破棄。Serverは失効した認可割当・接続からの更新を拒否 |
| 古いREADY | 旧version・旧switchId・旧issueRequestIdを拒否。古いCONNECTEDで新しいREADYを巻き戻さない |
| DO再起動 | 永続状態から復旧。同じsessionの状態や切替versionを初期値へ戻さない |
| Staff HTTPの再送・二重押し | 同じrequestIdでは同じsession・操作を返す |
| QR配信・Server記録の途中失敗 | 未完了として復旧する。生URLを追加保存して取り繕わず、必要なら新requestIdで再発行 |
| 準備後のQR期限切れ | ARが隠し、Staffにも期限切れを表示。参加者の参加済み状態とAR準備状況を分けて判断 |

ゲーム接続時はD1の最新認可割当を検証し、認証済みsocketにも対応versionを内部情報として保持する。切替時は旧接続の権限をServerでも無効化し、URLのteamIdやAR側の切断だけに依存しない。既存eventの重複排除はprotocolのrequestId等を使い、本書独自のeventId必須仕様を追加しない。

## 9. 今回の完了条件と後続への境界

- Staff操作で本番sessionが作られ、D1のA〜D登録とGameState DO初期化が揃う。
- 4台の固定ARが新sessionへ接続し、ServerがCONNECTEDを検証する。
- #34の既存メッセージで正しいteamのQRが表示され、最新発行IDのREADYが4台分揃う。
- Staff画面が端末別の進捗・失敗・再試行と現在の完了件数を示す。
- 重複・旧指示・旧ACK・途中失敗・1台切断で誤って4/4にならない。
- 実スマートフォンでQRを読み、#26のCookieにより正しいteamの待機画面へ入れる。

ゲーム開始通知、参加者全teamの参加を開始条件に含めるか、例外開始、中止・後日談の権限は後続のゲーム進行仕様と合わせる。準備完了で`ACTIVE`へ進めない。終了後も閲覧可能な後日談を、参加Cookieの一律失効で壊さない。

管理3メッセージの形式・認証方式の再利用・受理RESULT・失敗コードは確定済み。HTTPの詳細入力、管理DO・公開入口、具体的なtimeoutや再試行間隔は実装班が進める。今回採用した7段階、2つのAR接続、Staff HTTPと#34再利用の分担を再び未決扱いにしない。
