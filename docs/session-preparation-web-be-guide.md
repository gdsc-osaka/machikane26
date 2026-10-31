# Web BE班: 本番session準備・AR一括切替の実装手順書

更新日: 2026-10-26
前提: [共通仕様](./qr-session-ar-spec.md)の7段階を採用。ARアプリの実装手順は[別冊](./session-preparation-ar-guide.md)に置く。

## 0. 最初に読む: 作るもの・作らないもの・順番

担当するのは、スタッフが次のゲーム枠を用意し、登録済みARをその枠へ接続させ、正しい参加QRの表示まで確認できるServer側の仕組みである。

切替対象は受付時に登録済みの0〜4台。未登録枠は切替・ゲーム開始を妨げない。1台以上なら対象台数NすべてのREADYで切替完了となり、0台なら旧session終了などの切替処理完了後にゲーム開始可能となる。本文の4台・4/4はN=4の場合の例として読む。対象台数は切替ごとに固定し、後から登録した端末を自動追加しない。

追加する中心は「本番session作成」「端末割当・切替の管理」「CONNECTED／READYの検証」。QR発行・配信と参加Cookie発行は#26・#34を利用する。DOクラスや参加認証をゼロから作り直す作業ではない。

| 順番 | 大まかな実装内容 | できるようになること |
|---|---|---|
| 1 | #26・#34とmainの統合、確定済み管理契約の共有 | 両班が同じmessage・APIで実装できる |
| 2 | Staff認証と本番session準備API | 新sessionをD1に登録し、対象DOのA〜Dを初期化できる |
| 3 | 端末管理DO・D1割当・切替HTTP API | 4台へ切替を要求し、途中状態を保存できる |
| 4 | 管理WSとゲーム接続検証 | 実際に新sessionへつながった端末をCONNECTEDと判定できる |
| 5 | #34への発行ID記録・READY照合の接続 | 今回のQRを表示した端末だけを完了にできる |
| 6 | Staff UI接続と4台結合 | 自動QR発行、進捗・再試行、準備完了4/4を運営が使える |

Staff Webの画面実装はWeb FE担当と分担する。管理接続・protocolはWeb BE側のServer／通信窓口がAR班と合意して進める。この窓口を曖昧にしたまま、両班で別々のSchemaを作らない。

予約・チケット販売、ARの描画・ゲーム演出、ゲーム開始後の全進行ロジックは本手順の対象外。「準備完了4/4」でゲームを自動開始しない。

## 1. 既存実装を取り込む

[共通仕様の既存実装表](./qr-session-ar-spec.md#2-既存実装と今回の追加範囲)で確認コミットを参照し、実装開始時の統合先を固定する。

- mainの`GAME_STATE.getByName(sessionId)`、session/team初期化、HELLO・STATE_SYNCを再利用する。既存の試験用operator APIも統合時に消さない。
- #26のD1 migration、参加Cookie検証、`POST /api/auth/participant/join`、重複Access・接続の扱いを再利用する。
- #34の`participant-join.schema.json`、QR発行・未使用code失効・対象AR配信・処理済みrequestを再利用する。
- #26の`scripts/dev-issue-join-codes.mjs`はローカルD1用。登録SQLの構造は参照してよいが、Mock正解や`--local`の処理を本番作成APIへ持ち込まない。
- [現行DB設計](../apps/game-server/docs/database-design.md)と[初期migration](../apps/game-server/migrations/0000_create_initial_schema.sql)の`game_sessions`、`session_teams`、`managed_devices`、`staff_sessions`を確認する。

完了条件: 同じ統合コミットをAR／Staff Web担当へ共有し、QR要求・配信・参加APIの正本が特定できている。

## 2. 確定済み契約をAR・Staff Web担当と共有する

共通仕様5章のHTTP APIは実装時に具体化する。管理3メッセージは[Schema](../packages/protocol/schemas/device-control.schema.json)と[メッセージカタログのJSON例・条件](../packages/protocol/docs/message-catalog.md)として確定済み。認証・再送は[プロトコル設計](../packages/protocol/docs/protocol-design.md)に従う。AR_SESSION_ASSIGNMENT_SET、AR_SESSION_SWITCH_STATUS、そのRESULTを再定義しない。

- `clientId`は既存IDを使い、対象session/teamはServerの割当から確定する。
- CONNECTED／READY／FAILEDの条件、常に必須のissueRequestIdのnull条件、FAILEDのerrorCode・retryableはSchemaを使う。
- 管理messageはsession非依存の経路で受ける。envelopeのsessionId・teamIdはnull、stateVersionは禁止、世代はassignmentVersionとする。
- HTTPのrequestId・入力Schema・認証・エラー・操作進捗応答も共有する。
- 正式Schemaと生成物・成功／失敗JSON例を共有する。game-serverの生成処理は管理RESULTをServer送信として分類済み。#26の共有TS生成packageを統合する際も同じmetadata・Schemaを取り込み、生成済みコードを直接修正しない。
- 新しいゲーム接続ではHELLO・初回STATE_SYNCが必要であることを既存protocol文書と揃える。

既存のauthorizeDeviceControlMessageは管理経路のidentity・送信方向だけを検証する。既存ゲーム経路では管理報告を拒否する。管理DO側で現在の割当・実接続・発行ID・期限を照合する処理は別途実装する。

AR班は確定済みJSON例で管理受信を進められ、固定sessionの#34 QR表示も先行できる。

完了条件: AR班がJSON例で送受信を実装でき、Staff Web担当がHTTPとQR要求の接続先を把握している。

## 3. Staff認証とHTTPルーティング

- 既存方針のStaffログイン・D1のStaffセッション・Cookie検証を接続する。#26のParticipant Cookie検証だけではStaff操作はできない。
- `WebSessionVerifier`のStaff照合を実装し、HTTPとStaffゲーム用WSの両方で未認証・期限切れ・失効を拒否する。
- 統合Workerから追加`/api/admin/*`と管理WSを正しいServer入口へ回す。既存`/api/auth/participant/join`を維持し、他のNext.js向け認証ルートをまとめて横取りしない。
- Cookieの変更操作はOrigin等を検証し、管理応答は`Cache-Control: no-store`とする。
- operator tokenは試験用のままとし、本番スタッフ認証の代わりに使わない。

完了条件: 本番相当のStaff Cookieで対象sessionのStaff WSと管理HTTPが使え、権限のない要求は状態を変更しない。

## 4. 本番sessionを作成・初期化する

`POST /api/admin/sessions`のユースケースを実装する。

1. requestIdを検証し、共通正解 `game_puzzle_configs` が登録済みか確認する。予約slotとゲームsessionIdは混同しない。
2. ServerがsessionIdを発行し、D1にsession・A〜Dと作成要求の対応を保存する。正解はsessionへ複製しない。
3. そのsessionIdのGameState DOを呼び、sessionと全teamを冪等に初期化する。新sessionのゲーム状態は開始前とする。
4. D1とDOの両方が準備できたことを記録し、sessionIdを返す。途中失敗時は同じrequestId・同じsessionIdで再開する。

Dashboardで個別DOを作る処理は不要。試験用`prepareIntegrationSession`の`ACTIVE / ANALYSIS`を流用せず、既存の通常初期化を利用する。既存sessionの状態を消して次のゲームへ再利用しない。

D1登録とDO初期化は単一トランザクションではない。`CREATING`／`PREPARED`等の準備進捗を運用情報として設計し、GameStatus／GamePhaseを置き換えない。D1だけ登録済み・DOだけ初期化済みの中間状態を準備完了として公開しない。

完了条件: 同じ要求の再送で別sessionが増えず、2つのsessionでD1設定・DO状態が混ざらない。

## 5. 端末登録・割当と端末管理DO

- D1の`managed_devices`を再利用し、`client_id`とcredential hash・失効情報から物理端末を認証する。固定teamSlotとversion・switchId等は必要なmigrationを追加する。
- 会場単位の端末管理DOを追加し、管理socket、切替操作、4台分の希望割当・進捗・表示ACKを管理する。永続情報はDO Storageへ保存する。
- D1の割当は接続認可の正本、管理DOの希望割当は操作目標、適用済み割当は完了履歴として区別する。独立した2つの認可台帳を作らない。
- 登録・変更を通す窓口を揃え、通常はA〜Dの固定slotをsession切替だけで変更しない。端末credentialはjoin code・Staff Cookie・試験用共通tokenと分離する。
- domainには割当・切替状態と判定を置き、HTTP Request、WebSocket envelope、D1／DO APIはtransport・storage側に置く。既存構成に合わせ、不要な抽象層は増やさない。

完了条件: DO再起動後も操作・希望割当・versionが復元し、失効端末・別端末を名乗る接続を拒否できる。

## 6. 切替要求と管理WS配信

`POST /api/admin/device-switches`で、準備済みtargetSessionIdとrequestIdを受ける。

1. targetの準備、4端末の固定割当・失効、旧sessionの終了、他の未完了切替がないことを検証する。
2. switchIdと各端末の次versionを決め、操作と希望割当を永続化する。
3. D1の認可割当・version・switchIdを更新する。旧GameState側の端末権限・socketも無効化する。
4. 更新が揃った端末へ管理WSで割当指示を送る。オフライン端末にも希望割当を残す。
5. HTTPには操作IDを返す。配信できたことを切替完了とは扱わない。

D1更新と管理DO記録の間で失敗しても、同じ操作を既存のswitchId・versionと照合して再開する。再送だけでversionを増やさない。別操作を並行して上書きせず、途中状態は進捗APIに出す。

管理WSは端末認証後に最新割当を通知する。旧管理socketからの遅延報告や、同一clientIdの古いゲームsocketを現在の接続として採用しない。

完了条件: 切断中の端末が復帰すると最新割当を受信し、旧versionの通知で新しい操作が巻き戻らない。

## 7. CONNECTEDの検証と#34への接続

新ゲームWSの認証時に、D1の割当・失効を照合する。認証済みsocketの内部情報へclientId・session/team・versionを結び付け、GameState側から管理側へ実接続・初回同期の情報を渡す。

ARのCONNECTED報告とServer側の実接続情報が一致したら、そのteamのQR要求を許可する。通知順が前後しても照合できるようにし、ARの報告だけで許可しない。

#34のQR要求処理に次の連携を追加する。

- 発行前に対象の現在のswitchId・clientId・versionを特定し、実接続と一致することを確認する。
- 発行・失効・RESULT・AR配信は既存処理を使う。新しいcode発行APIを並行して作らない。
- 発行成功後、現在の割当に対応する最新issueRequestId・expiresAtを管理側へ記録し、対象が変わっていないことを確認してからARへ配信する。
- #34の同じrequestIdの再送ではRESULTだけ返す仕様を維持する。新しいcodeが必要な再試行は別requestIdとする。
- 発行失敗で有効な旧QRを勝手に失効させず、再発行成功後は新しい発行IDのREADYを待つ。
- 記録・配信の途中失敗を検知し、未完了としてStaffへ出す。生codeの永続化を追加しない。

完了条件: 初回同期前・割当不一致・AR不在では発行可能にならず、正しいARへ送ったQR発行IDを管理側で追跡できる。

## 8. READYの検証と進捗API

READYは共通仕様6.4の全条件で検証する。認証済み端末、現在のswitchId・version、実ゲーム接続、最新の成功発行ID、Server時刻での期限を照合する。

- 完了は4端末の状態として集計する。ACK受信数をカウンターへ足さない。
- 重複READYは同じ結果とし、古いCONNECTED・旧発行IDのREADYで状態を巻き戻さない。
- 切断・期限切れ・新規発行の後も過去のREADYを現在の完了として表示し続けない。
- `GET /api/admin/device-switches/{switchId}`に、端末別状態、現在の接続、QR要求可否、最新成功発行ID・期限、エラー、現在のreadyCountと過去の完了履歴を返す。
- 完全なjoin URLやcodeはStaff向け進捗応答へ含めない。
- READY受理でGameStatus・GamePhaseを進めたり、参加者のCookieを発行したりしない。

完了条件: 1台だけ失敗・切断・期限切れなら現在の4/4表示にならず、古いREADYを再送しても復元できない。

## 9. Staff Web担当と接続する

画面側には次の動作を依頼し、Web BEと一緒に確認する。

1. 「次のセッションを準備・端末を切替」から作成HTTP → 切替HTTPを実行する。中間sessionIdと各要求IDを保持する。
2. 新sessionのStaffゲーム用WSを開く。旧sessionの接続でQRを発行しない。
3. 進捗を取得し、検証済みCONNECTEDかつ未要求のteamについて自動で#34の要求を送る。
4. 同じ接続更新やポーリングで何度も新requestIdを作らない。送信前に要求IDを保持し、通信再送は同じIDとする。
5. ブラウザ復帰時はServerの操作・発行記録を読んで再開する。発行済みなら毎回自動再発行せず、表示確認または明示的な「QRを出し直す」へ進める。
6. 発行失敗・表示待ち・切替失敗・現在の4/4を分け、失敗端末だけ再試行できるようにする。

HTTPの操作受付、検証済みCONNECTED、QR発行成功、ARのREADYを4つの別段階として表示する。参加者ログイン状況や「ゲーム開始」は別表示・別操作とする。

## 10. 必要な検証と完了条件

| 検証 | 確認すること |
|---|---|
| session準備 | 同request再送、D1成功後のDO失敗、共通正解未登録で二重作成や不完全な公開が起きない |
| 認証・割当 | Staff未認証、端末失効、clientId偽装、別team/session、旧接続を拒否する |
| 保存と再開 | 指示前の永続化、D1／管理DO間の途中失敗、DO再起動、未接続端末の復帰を復旧できる |
| QR連携 | #34の既存再送・失効・AR未接続の仕様を壊さず、最新発行IDとACKを照合できる |
| 完了集計 | 重複ACK、古いversion／発行ID、期限切れ、3台成功・1台失敗で誤って4/4にならない |
| 本番経路 | 統合Workerのルート・binding・migrationでStaff操作からAR表示まで通る |

AR班との最終確認は[共通の進め方](./session-preparation-and-ar-switch-guide.md#5-結合試験の完了条件)を使う。#26・#34の既存テストも回帰確認し、本番用Staff認証をテスト専用verifierで代用した結果を本番フロー完成と報告しない。
