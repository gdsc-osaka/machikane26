# AR–Server間通信の残実装計画

更新日: 2026-10-28
状態: 第1・2段階のServer処理を実装。関連PRとの統合・AR実機結合は未完了。コード確認済み／PR内実装済み／実機確認済みを区別する。

## 0. 最初に読む: これから作るものと順番

直近の中心は、Server側に残っている「最終送信の準備」「停止波の開始・終了」「スタッフによる大謎Step指定」「チーム復旧」を実装し、既存AR実装と接続することである。セッション作成・端末切替・QRは最新の#34・#35に実装があるため、別の仕組みを作り直さず統合する。

| 順序 | 実装する内容 | 主担当 | 完成時にできること |
|---|---|---|---|
| 0 | 関連PRの契約・採用コミットを統合 | Server・AR | 両側が同じJSONを使う |
| 1 | 最終送信準備・停止波開始・保存・終了確定・再同期 | Server／Web BE、ARは既存受信を結合 | Staff操作からAR停止波演出まで通り、切断後も途中復帰できる |
| 2 | 大謎Step強制指定 | Server／Web BE、AR | Staffが対象ARの進捗を復旧できる |
| 3 | #29の中謎救済・チームリセット | Server／Web BE、AR | 通常処理との二重実行を防ぎ、対象チームを復旧できる |
| 4 | 既存のセッション切替・QRをStaff画面へ接続 | Staff Web、Server、AR | 新sessionのQR表示を4台分確認できる |
| 5 | 未定義部分の合意・実装と実機試験 | 各担当 | ゲーム開始から終了・次枠準備まで運用できる |

順序1・2は既存契約で着手できる。ゲーム開始・正式終了・端末交換の方針と、#29のチームリセット契約は採用済み。残るAPI・通知・snapshotの詳細は[要検討事項](./ar-server-open-decisions.md)で詰める。全検討事項の解決を、既存契約の実装開始条件にはしない。

本書はServer実装とAR結合の残作業を扱う。参加者Webの入力UI、ARの画像認識・3D素材の制作、共有Hardwareの独自接続経路は別の実装範囲とする。ただし停止波を配信する既存仕様の対象roleは削らない。

### 0.1. 採用済み方針と既存仕様の確認結果

- D-1: Staffが明示的に開始し、Serverが開始状態を保存・ARへ通知する。ARは開始通知を受けてQRを閉じ、snapshotからも開始済みを復元する。開始API・通知形式を定義し、ServerだけでなくARの受信実装・再接続試験まで本計画に含める。#36はこの動作要件を持つが、具体的な開始契約・受信実装は別契約として後続に残している。
- D-1のAR実装は[Issue #39](https://github.com/gdsc-osaka/machikane26/issues/39)に起票済み。Staff開始操作の既存Issue #30と関連付け、共通契約の確定後に受信・画面切替・復元を実装する。
- D-2: GAME_CLEAREDとStaffによる正式session終了を分離し、Staffの「次のセッションへ切り替える」1操作に旧sessionの正式終了を組み込む。通常運用で専用終了ボタンを別途押すことは要求しない。正式終了後は旧ゲーム操作を拒否し、ARは管理接続を維持して次割当を待つ。終了API・状態項目の更新境界・途中失敗からの再開を定義する。
- D-3: 通常切替は#36どおり、Staff画面の1操作から新session準備とA〜Dの一括割当を順に行う。これに加え、旧端末の割当解除・失効と、代替端末だけを同じsession・teamへ割り当てる交換機能を実装する。Serverの進捗、他team、既存参加者Cookieを維持し、新端末はHELLO・STATE_SYNCで同期する。未完了のローカルStepは必要なら既存Step指定で救済する。
- D-4: チームリセットの定義は#29を正として採用する。対象teamの進捗・現在の回答を初期化し、D1の観測履歴とsessionのphase・他team・参加者Cookieは維持する。独自のリセットmessageへ置き換えない。
- D-5: 停止波は初期値15秒、試験用準備猶予2秒とし、[game-timing.ts](../apps/game-server/src/config/game-timing.ts)で変更できる。終了時はreadyに関係なく全teamをCLEAREDとし、クリア画面・後日談は区別しない。クライアントは保存済みstartedAt／endsAtを使用し、再送や設定変更で既存演出の終了時刻を動かさない。Serverの開始受付・配信・Alarm終了・再同期を第2段階で実装した。
- D-6: ANALYSIS開始でARの特別な動作は不要。AR専用通知は追加せず、ノイズ開始は既存のINTERFERENCE_STARTEDで行う。
- D-7: 現場目視で演出の不具合を確認するため、演出状況の追加報告・専用監視画面・そのためのheartbeatは実装しない。管理切替のACKとゲーム進行に必要な既存通知は維持する。

## 1. 確認基準と既存資料

確認時のcheckoutは`main`、HEADは`d6b73d8`。次のPRはいずれも確認時点で未マージである。下表はソース確認・PRの検証記録に基づく棚卸しであり、この文書作成時に公開環境への適用や実機試験を実施したものではない。

| 基準 | 確認コミット | 扱い |
|---|---|---|
| main／マージ済み#33 | `d6b73d8` | 干渉開始、中謎正解確定の共通処理、ARからの表示完了・大謎完了受理がある |
| [#26](https://github.com/gdsc-osaka/machikane26/pull/26) | `c8edf0d998777076aa0b039588eb9c12636929e4` | 参加認証、参加者入力、実Server接続の基盤。Web BEの既存処理を再利用する |
| [#29](https://github.com/gdsc-osaka/machikane26/pull/29) | `35f8fe124c684271e223f6bdb2528615a2d8d4cb` | スタッフ代理入力・強制突破・TEAM_RESETの契約。Server handlerは含まない |
| [#34](https://github.com/gdsc-osaka/machikane26/pull/34) | `f1fb7c208ec499d2bb51d3c22d2968547e0acf2d` | 本番session準備、端末登録、管理DO、切替、CONNECTED／READY照合、QR発行・配信をServerに実装 |
| [#35](https://github.com/gdsc-osaka/machikane26/pull/35) | `7012d549a5bdf59481afc882291e12f2b5f1e20c` | iOS実通信、管理切替、QR表示、停止波時刻対応、Step指定・TEAM_RESET受信を実装。実Serverを含む4台結合は未確認 |
| [#36](https://github.com/gdsc-osaka/machikane26/pull/36) | `7906d67635941aed3de6e7f8b02bc09ad903407c` | セッション切替の共通仕様・担当別手順書と管理契約。実装状況の記述は最新#34・#35より古い部分がある |
| [#37](https://github.com/gdsc-osaka/machikane26/pull/37) | `4b05b2e20499be762489fff1a6bda0c40de19b40` | 座標の度数・符号契約。#35の固定座標とServerの入力判定設定を揃える |

仕様の正本は[メッセージカタログ](../packages/protocol/docs/message-catalog.md)、[通信設計](../packages/protocol/docs/protocol-design.md)、[ゲーム進行](../packages/protocol/docs/game-flow.md)、[Schema](../packages/protocol/schemas/README.md)。本書の推奨で契約を暗黙に変更しない。

セッション準備の詳細は[#36の共通手順書](https://github.com/gdsc-osaka/machikane26/blob/7906d67635941aed3de6e7f8b02bc09ad903407c/docs/session-preparation-and-ar-switch-guide.md)、実装済みServer APIは[#34の運用メモ](https://github.com/gdsc-osaka/machikane26/blob/f1fb7c208ec499d2bb51d3c22d2968547e0acf2d/apps/game-server/docs/session-switch.md)を参照する。

## 2. 通信の棚卸し

「実装あり」は実機結合の完了を意味しない。iOSは#35、Androidは確認時のmainを対象とする。

| 通信・機能 | Serverの現在地 | AR側の現在地 | 残作業 |
|---|---|---|---|
| CLIENT_HELLO／RESULT、初回・要求STATE_SYNC | mainに実装あり。登録端末のD1認証は#34にある | iOS #35に実装あり。Android mainにもゲームWSあり | 登録credential、実割当、交換・失効・再接続を結合試験 |
| INTERFERENCE_STARTED | mainに処理・配信あり | iOS #35、Android mainに受信あり | Staffの本番操作から確認 |
| INTERFERENCE_CLEARED | mainに共通処理・配信あり。参加者入力からの判定は#26／#34 | iOS #35、Android mainに受信あり | 参加者正解→AR除去表示まで確認 |
| INTERFERENCE_REMOVAL_PRESENTED／RESULT | mainに受理・保存・返信あり | iOS #35に送受信あり。Androidは返信fieldの整合確認が必要 | 再送・古いRESULT・強制突破後の通知を検証 |
| FINAL_PUZZLE_COMPLETED／RESULT | mainに受理・保存・返信あり | iOS #35、Android mainに送受信あり | 通常完了・受理直後切断・再起動で座標解禁を確認 |
| FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED → FINAL_PUZZLE_STEP_SET | Schema・権限はmainにあるがhandlerなし。#34にもなし | iOS #35、Android mainに受信あり | 第3段階を実装 |
| FINAL_TRANSMISSION_REQUESTED → FINAL_TRANSMISSION_STARTED | 本ブランチにStaff受理・状態保存・対象限定配信を実装 | iOS #35、Android mainに受信あり | 関連PR統合後にWeb／ARと実機結合 |
| STOP_WAVE_EFFECT_REQUESTED → STOP_WAVE_EFFECT_STARTED | 本ブランチにStaff受理・時刻予約・保存・既存接続への配信を実装 | iOS #35に時刻に合わせた演出あり。Androidにも受信あり | 実機結合・開始差測定。共有Hardwareの本番接続経路は別担当と結合 |
| 停止波のSTATE_SYNC、終了確定 | 本ブランチに保存値の同期、HELLO期限と統合したAlarm、終了・成績確定、期限復旧を実装 | iOS #35に開始・終了時刻からの復元あり | ARの描画・途中復帰・背景復帰を実機検証 |
| PARTICIPANT_JOIN_QR_SET | #34に発行・対象AR配信あり | iOS #35に描画あり。Android mainには該当受信なし | Staff画面・4台結合。Android採用時は追加実装 |
| AR_SESSION_ASSIGNMENT_SET、AR_SESSION_SWITCH_STATUS／RESULT | #34に管理WS・配信・照合・保存あり | iOS #35に切替・CONNECTED／READY／FAILEDあり。Android mainにはなし | 新設せず既存実装を結合。Android採用時は追加実装 |
| TEAM_RESET_REQUESTED／RESULT／TEAM_RESET | #29に契約あり、Server handlerなし | iOS #35に破棄・再同期あり。Android mainには受信なし | 第4段階とリセット境界の合意 |
| スタッフの中謎代理入力・強制突破 | #29に契約あり、Server handlerなし | 既存INTERFERENCE_CLEARED等を利用 | 通常ユースケースへ接続、強制突破後の解放状態も同期 |

`GAME_CLEARED`の配信先はParticipant WebとStaff Webである。AR向けの同名eventを追加する計画にはしない。ARは停止波の`endsAt`と`STATE_SYNC`で復元する。

## 3. 実装の境界と保存方針

- domain: phase・権限・完了条件・二重実行・リセット境界の判定。WebSocketやCloudflare APIを直接扱わない。
- application: 最終送信準備、停止波予約、終了確定、Step指定、中謎救済、チームリセットのユースケース。保存・送信対象・監査の順序を組み立てる。
- DO: 認証済み受信、ユースケース呼び出し、Storage／Alarm／接続へのアクセスを中心にする。`game-state.ts`へ全処理を追加し続けない。
- AR: 正式JSONの送受信、現在割当の検証、演出・ローカルStep・pending要求の管理。Serverの進行判断を独自に補完しない。

DO Storageは既存の`storage.get/put`によるkey-value保存を継続する。SQLite-backed DOのbindingを使っていても、ゲーム状態をSQLテーブルへ移す作業は含めない。D1の端末認証・割当・問題設定・参加認証は既存の責務を維持する。

主な既存接続点:

- [domain/game-actions.ts](../apps/game-server/src/domain/game-actions.ts)、[domain/game-state.ts](../apps/game-server/src/domain/game-state.ts)
- [application/game-action-commands.ts](../apps/game-server/src/application/game-action-commands.ts)、[application/game-action-messages.ts](../apps/game-server/src/application/game-action-messages.ts)
- [durable-objects/game-state.ts](../apps/game-server/src/durable-objects/game-state.ts)、既存`src/storage`のゲーム操作・処理済み要求の保存処理
- #34の`src/durable-objects/device-manager.ts`、`src/domain/device-switch.ts`、`src/http/admin.ts`
- #35の`Sources/Networking/Transport/GameplayState.swift`、`DeviceControlService.swift`、`Sources/Game/ProductionSession.swift`

## 4. 実装手順

### 第0段階: 統合基準を揃える

- [ ] #26・#34のServer基盤、#35のiOS、#36の管理契約を同じ統合先へ揃える。#29はスタッフ復旧処理の着手前に取り込む。
- [ ] 座標は#37を含む採用契約とAR固定値・D1正解を一致させる。ARへ座標を配信するAPIは作らない。
- [ ] Schema・生成型・validator・role policy・カタログを同期する。PRの競合では型だけでなく意味と配信先を照合する。
- [ ] Staff認証済み操作とゲームユースケースを接続する。`/api/ops/ar-integration/*`やテスト用identityを本番操作の代わりにしない。

完了条件: 最新契約のJSONを両側が受理でき、既存の干渉開始→ノイズ除去完了→大謎完了の回帰試験が通る。

### 第1段階: 最終送信の準備

- [x] `FINAL_TRANSMISSION_REQUESTED`をStaff認証・対象session・進行条件で検証する。
- [x] phase変更・処理済みrequest・stateVersionを整合して保存し、RESULTと`FINAL_TRANSMISSION_STARTED`を返す。
- [x] 対象sessionのParticipant／Staff Web・割当済みARへ配信し、他sessionとHardwareには送らない。
- [x] 全teamのreadyを必須にしない。参加者の停止波ボタン押下をServerへ報告させない。
- [ ] iOSの既存受信処理へ接続し、停止波の開始予約待ちにする。この通知だけでは演出を始めない。

採用した受理条件: `ACTIVE / INTERFERENCE`からだけ進め、`ACTIVE / FINAL_TRANSMISSION`への別requestIdの再操作は成功・無変更とする。`gameClearedAt`がある状態、開始前、観測中・解析中、session終了後は拒否する。teamの進捗は維持する。同じrequestIdでは保存済みRESULTを返し、再配信しない。

実装: `domain/game-actions.ts`の`startFinalTransmission`、既存applicationの要求／返信／配信アダプター、`storage/processed-requests.ts`の共通transaction、DOの認証済みStaff受信経路を使用する。自動試験で状態条件・権限・同時要求・再送・保存失敗・配信先・新しいDOオブジェクトからの再同期を確認する。#26・#34・#35の実コードを通したStaffログイン→Web画面切替→AR待機の結合試験は未実施であり、第0段階も完了扱いにはしない。

タイマー0秒からの自動移行は[Issue #44](https://github.com/gdsc-osaka/machikane26/issues/44)で、同じ遷移ルールを再利用する後続対応とする。この段階では停止波の開始予約・終了確定を実装しない。

完了条件: Staff操作でWebに送信ボタンが現れ、ARは待機する。再送で重複遷移せず、再接続でも同じphaseへ復元する。

### 第2段階: 停止波の開始予約・終了・復元

- [x] Serverで少し未来の`startedAt`を確定し、`endsAt = startedAt + STOP_WAVE_EFFECT_DURATION_MS`（初期値15秒）を一度だけ算出する。開始状態・終了予定・処理済みrequestをkey-valueで保存する。
- [x] RESULTと`STOP_WAVE_EFFECT_STARTED`に同じ時刻を設定する。同じrequestIdの再送で時刻を延長しない。別requestIdの二度目の開始も新しい演出として予約しない。
- [x] 対象sessionのWeb・割当済みAR・現在のGameStateに認証済みで接続するHardwareへ同じ時刻を配信する。別sessionのWeb・ARは除外する。
- [ ] 共有Hardwareの本番接続経路と結合する。既存の接続経路での模擬クライアント試験を、共有Hardwareの実機配信完了とは扱わない。
- [x] `STATE_SYNC`のfalse／null固定値を保存値へ置き換える。配信を取り逃したARも、開始前待機・途中合流・終了済みへ復元できるようにする。
- [x] 終了時刻のAlarmと、保存済み期限からの復旧処理を実装する。状態・要求・Alarm予約の途中失敗を扱い、期限超過なら次の処理時にも終了確定へ進める。
- [x] 既存HELLO期限と終了予定のうち最も早い期限を次のAlarmにする。Alarmを上書きして認証期限処理を失わない。
- [x] 終了確定は冪等にし、`gameClearedAt`・team結果を保存してWebへ`GAME_CLEARED`を配信する。ARやWebから演出完了ACKを集めない。
- [x] GAME_CLEAREDで`phase=FINISHED`・`gameClearedAt=endsAt`にし、`status=ACTIVE`を維持する。D1の正式終了記録は変更しない。
- [ ] 採用済みD-2に従い、正式session終了を次枠切替へ組み込む。終了APIとD1／管理DOへの反映・復旧は第5段階で実装する。
- [ ] ARのローカル時計、遅延受信、背景復帰、演出途中の再接続、終了後再接続を試験する。

採用した値・結果ルール: 準備猶予は試験用2秒、演出は15秒。終了時は全teamをCLEAREDにし、readyは座標正解の進捗として維持する。謎が未完了のteamも共通の停止波送信・クリア画面へ進み、後日談も区別しない。本番の準備猶予・許容差は実機測定後に調整し、設定変更は新規予約から適用する。

実装: `domain/stop-wave.ts`で開始・終了を判定し、既存のゲーム操作保存と`storage/game-deadlines.ts`で永続化する。開始時は時刻・処理済みrequest・Alarm予約を同じtransactionに入れる。DOは受信・ユースケース呼出し・接続の期限収集・配信を担う。Alarm失敗は例外を伝播してruntimeの再試行へ渡し、再同期・次のゲーム操作でも保存済み期限を再確認する。通常のゲームWSはまだsession別のため、別接続基盤にいる共有Hardwareへの中継は本実装の完了範囲に含めない。

検証済み: 自動試験65件・型チェック・Schema生成同期、およびローカルworkerdの実WebSocketで最終送信→予約→同一時刻の配信・再送→無通信でのAlarm終了→結果のSTATE_SYNCを確認した。実iPad・スマートフォン・Hardwareでの同期開始差と描画は未検証。公開デプロイは実施していない。

完了条件: 開始・終了時刻が再送や再起動で変わらず、ARが途中復帰できる。Serverが無通信でも終了を確定し、Alarm再実行でも二重クリアにならない。

CloudflareのAlarmはDOごとに1つ、少なくとも1回の実行を保証する方式なので、期限の統合と冪等性が必要である。[公式Alarm資料](https://developers.cloudflare.com/durable-objects/api/alarms/)を実装時にも確認する。

### 第3段階: 大謎Step指定

- [ ] `FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED`を受け、対象teamに割当済みのARが接続していなければ`INVALID_STATE`とする。
- [ ] 元requestIdを`overrideRequestId`にして処理結果を保存し、接続中ARへ`FINAL_PUZZLE_STEP_SET`を一度送る。同じrequestIdの再送は保存済みRESULTのみ返す。
- [ ] Step 1・2はARローカルの完了Step数を指定する。Serverへ途中Stepの永続化・共有を追加しない。
- [ ] Step 3はServerの座標表示解禁を保存し、Webへ`FINAL_PUZZLE_COMPLETION_CONFIRMED`も送る。ARへ座標値は送らない。
- [ ] #35の重複排除と接続し、指定後の通常進行が同一指示の再受信で巻き戻らないことを確認する。
- [ ] 保存直後の切断を扱う。Staffへの成功RESULTはAR描画完了の証明にせず、既存仕様どおり必要なら再接続後に再操作する。

完了条件: Staff→Server→対象ARのStep指定と、Step 3によるWeb座標入力解禁が通る。別team・旧sessionへ適用しない。

### 第4段階: 中謎救済・チームリセット

- [ ] #29の中謎代理入力を#26の通常判定ユースケースへ接続し、正解時は既存`INTERFERENCE_CLEARED`を利用する。代理入力専用のAR messageは増やさない。
- [ ] `INTERFERENCE_CLEAR_OVERRIDE_REQUESTED`で中謎解除・大謎解放を同時に確定し、#29の配信先・順序へ合わせる。AR未接続でも受理できるようにする。
- [ ] 強制突破後の遅い`INTERFERENCE_REMOVAL_PRESENTED`でHardware成功音・大謎解放を二重発火しない。接続中ARにも確定済みの`finalPuzzleUnlocked`を同期する。
- [ ] TEAM_RESETは#29のSchema・カタログを正として実装する。旧要求・旧通知・処理済み履歴との競合を試験し、契約補足が必要な点が判明した場合だけ別途整理する。独自の世代fieldを無断で追加しない。
- [ ] `TEAM_RESET_REQUESTED`で対象teamの進捗・観測を初期化し、session全体のphaseと他teamを維持する。`stateVersion`を過去へ戻さない。
- [ ] 対象Participant Web・AR・Staff Webへ`TEAM_RESET`を配信し、ARの途中Step・演出タスク・pending要求・適用済みIDを破棄して再同期する。
- [ ] QRを再表示する運用にする場合、#34の最新発行ID・READY集計も無効化して再発行と表示確認を行う。古いREADYを引き継がない。

小謎・座標の代理入力、TEAM_READY強制指定も#29で定義済みだが、主処理はWeb BEの担当である。ARには既存の状態同期・完了フラグが必要な範囲だけを接続する。不要とした小謎結果のチーム間共有を新たに実装条件へ追加しない。

完了条件: 通常完了と救済を同時に行っても二重処理しない。リセット前の要求・RESULT・非同期描画が後の状態へ混入しない。

### 第5段階: セッション切替・QRの既存実装を結合する

- [ ] #34の本番session準備、DeviceManager、D1割当、管理WSを採用し、既存の管理契約を作り直さない。
- [ ] Staff画面の「次のセッションへ切り替える」1操作に、認証済みの旧session正式終了と、新session準備→一括切替→新sessionのStaffゲームWS接続→検証済みCONNECTED後のQR要求→進捗取得をまとめる。正式終了と準備・割当の実行順序、途中失敗からの再開はD-2の契約で定義する。
- [ ] #35の管理接続を維持したままゲームWSを交換し、旧QR・旧入力・旧タスク・旧送信を解除する。
- [ ] Serverによる実接続確認とARのCONNECTED、最新issueRequestIdのREADYを照合する。途中失敗・期限切れ・再発行でreadyCountが減ることも画面へ反映する。
- [ ] #34の`allowActivePreviousSession`は暫定策として扱う。採用済みD-2に沿って、切替操作に組み込む旧session終了API・通知／snapshotの詳細を定義して実装する。切替先準備・割当が失敗した場合や、同じ切替を再試行した場合にも旧sessionを再開・二重終了せず、処理を継続できるようにする。
- [ ] 採用済みD-1に沿ってStaffのゲーム開始操作、Serverの開始保存・通知、AR向けsnapshotを定義する。AR側の受信→QR解除→AR体験への移行と、開始済み状態からの再接続・再起動復元まで実装する。準備時点のphaseがOBSERVATIONであることだけでは開始を判定しない。
- [ ] 開始通知が重複しても途中Stepを初期化しないこと、開始前の再接続ではQR待機を維持し、開始後にはQR待機へ戻らないことをAR実機で確認する。
- [ ] D-3の端末交換操作を定義する。#34の登録・失効基盤を再利用し、旧ゲーム接続・旧割当・旧READYを無効化して、代替端末だけを対象session・teamへ割り当てる。他teamと既存の参加者Cookieを維持する。

完了条件: 実4台で今回のQRを表示したときだけ4/4になる。3台成功・1台失敗、旧ACK、切断、QR再発行、次枠への再切替を通して誤表示しない。

#### PR作成後に残すコメント用メモ

> 後続のStaff Web／セッション切替実装では、「次のセッションへ切り替える」操作に、旧sessionの正式終了も組み込んでください。停止波演出の終了・GAME_CLEAREDと正式session終了は別で、通常運用で専用の終了ボタンを別途押す形にはしません。旧session終了・新session準備・端末割当は、再試行と途中失敗からの復旧を含めて実装する必要があります。#34の`allowActivePreviousSession`を通常運用の代わりにせず、正式終了と接続してください。今回の第2段階では停止波演出終了・ゲームクリアまでを扱い、正式終了と切替の統合は後続対応です。

このメモは未投稿。PR作成後にコメントとして残す。

### 第6段階: Android採用時の不足を埋める

Androidを本番または代替端末として使用する場合に実施する。iOSに実装済みでもAndroid完了とは扱わない。

- [ ] 管理WS、割当切替、CONNECTED／READY／FAILED、QR描画・期限管理、TEAM_RESETを追加する。mainの`Assets/Scripts`には該当messageの実装が見当たらない。
- [ ] `GameServerClient.cs`の`INTERFERENCE_REMOVAL_PRESENTED_RESULT`が`payload.accepted`を参照する箇所を正式契約の`ok`と照合・修正する。大謎完了RESULTの`accepted`とは区別する。
- [ ] event受信だけでなく、描画・時刻待機・途中復帰・pending再送までiOSと同じ受入条件で確認する。

### 第7段階: 公開・実機結合

- [ ] 自動試験: role／session／team隔離、重複要求、保存失敗、RESULTとeventの到着順、Alarm再実行、リセット・切替競合を検証する。
- [ ] 統合WorkerでローカルD1・DO・実WebSocketによる試験を行う。新しいテスト専用Workerを公開する方式へ分岐させない。
- [ ] 本番D1 migration・DO binding／migration・Staff認証・端末credentialを、採用PRの手順に沿って適用する。
- [ ] 公開するServer／ARのSHA、対象session、端末OS、送受信type・requestId・stateVersion・時刻を記録する。credential・QRの生codeは記録しない。
- [ ] 実機で「QR表示→参加→開始→干渉→中謎解除→大謎完了→Web座標入力→最終送信→停止波→終了→次session切替」を通す。

| 必須試験 | 受入条件 |
|---|---|
| 停止波の通常開始 | 全対象ARが共通startedAtで開始し、実測差が合意した範囲に収まる |
| 停止波の遅延・再接続 | 開始前待機／途中合流／終了済みを正しく復元し、最初から再生しない |
| Step強制指定 | 対象ARだけ適用、同一IDは一度、Step 3でWebも解禁 |
| 中謎強制突破 | 表示完了通知との競合で解放・成功音を二重実行しない |
| チームリセット | 他teamを維持し、旧要求・旧通知で完了状態が復活しない |
| セッション切替 | 旧接続・旧QRを無効化し、新しい4台の表示確認だけで4/4になる |
| session終了 | 旧参加者のゲーム操作を拒否し、ARは合意した終了・待機表示に移る |

## 5. 関連する既存計画の扱い

[以前のARゲームイベント計画](../apps/game-server/docs/server-ar-game-events-plan.md)は干渉開始から大謎完了までの実装・結合を扱う。本書はその後続である。[実装TODO](../apps/game-server/docs/implementation-todo.md)にはSQL移行や古い通信状況が残っているため、そのチェック欄だけで今回の未実装を判定しない。

本書のチェックを完了にする際は、採用SHA・自動試験結果・実機試験結果を記載する。「契約あり」「コードあり」「公開済み」「実機結合済み」を一つの完了状態にまとめない。
