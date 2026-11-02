# AR–Server間通信の要検討事項

更新日: 2026-10-28
状態: 方針の採用状況と残る契約詳細の棚卸し。D-1・D-2・D-3の推奨方針、D-4の#29のリセット契約、D-5の初期演出時間15秒は採用済み。D-6のAR専用通知・動作と、D-7の追加演出状況報告は不要と決定。正式message名・payload・APIの未確定部分は以下に残す。

## 0. 最初に読む: 何を決める必要があるか

既存の停止波開始・大謎Step指定は契約があるため、そのServer実装を進められる。一方、次は契約または受理条件が不足している。

| ID | 方針・残る判断 | 必要なタイミング | 主な相談先 |
|---|---|---|---|
| D-1 | Staff明示開始・AR通知・snapshot復元を採用。API・通知形式は未確定 | QR待機からゲームへ自動で移る前 | Staff Web、Server、AR |
| D-2 | GAME_CLEAREDと正式session終了を分け、次sessionへの切替操作に旧sessionの正式終了を組み込む。API・状態遷移・途中失敗からの復旧詳細は未確定 | 暫定の切替強行オプションを外す前 | Web BE、Server、AR |
| D-3 | 同じsession・teamへの単独端末交換を採用。交換API・復旧の詳細を決める | 端末交換の実装前 | 運営、Server、AR |
| D-4 | 定義は#29を採用済み。旧要求・旧通知との競合を実装時に確認 | チームリセット実装・試験時 | Web BE、Server、AR、protocol |
| D-5 | 全クライアント共通の15秒演出、準備猶予5秒（Novaのカウントダウンに合わせる）、終了時は全team共通でCLEARED。許容差・本番運用値は実機調整 | 本番停止波試験前 | 演出、運営、Server、AR、Web、Hardware |
| D-6 | 解析開始でARは動作不要と決定。AR専用eventは追加しない | Web BEの解析開始契約は別途定義 | ゲーム進行担当、Server |
| D-7 | 追加の演出状況報告・監視画面は実装しない。現場目視で確認 | 方針決定済み | 運営、Server、AR |

D-1・D-2・D-3は方針を採用したうえで残る契約詳細を決める。D-4は#29の定義を正として実装へ進める。D-6・D-7は追加実装不要として閉じる。採用済み方針は[残実装計画](./ar-server-remaining-implementation-plan.md#01-採用済み方針と既存仕様の確認結果)にも記載する。

## 1. 確認範囲と、未定義に数えないもの

2026-10-27のmain `d6b73d8`と、関連PR #26・#29・#34・#35・#36・#37を基準に確認した。採用コミットは[実装計画の確認基準](./ar-server-remaining-implementation-plan.md#1-確認基準と既存資料)を参照する。公開環境の状態は未確認。

次は既にSchema・カタログがあるため、未定義として再設計しない。

- `FINAL_TRANSMISSION_REQUESTED／RESULT／STARTED`と`STOP_WAVE_EFFECT_REQUESTED／RESULT／STARTED`。
- `FINAL_PUZZLE_STEP_OVERRIDE_REQUESTED／RESULT`と`FINAL_PUZZLE_STEP_SET`。
- #29の代理入力・中謎強制突破・`TEAM_RESET_REQUESTED／RESULT／TEAM_RESET`。
- #34・#36の`PARTICIPANT_JOIN_QR_SET`、`AR_SESSION_ASSIGNMENT_SET`、`AR_SESSION_SWITCH_STATUS／RESULT`。CONNECTED／READY／FAILEDの条件も定義済み。
- 次sessionのStaff明示選択、session非依存の管理WSとsession固有のゲームWS、割当version・最新QR発行IDによる照合。
- 停止波の絶対時刻方式、開始前待機・途中復帰・終了後の非再生、ARに座標値を送らない方針。

古い[open-decisions](../packages/protocol/docs/open-decisions.md)や計画に「session切替messageが未決」とあっても、管理切替契約全体を未定義へ戻さない。

## 2. 優先して定義する事項

### D-1. ゲーム開始とQR表示からARへの移行

**不足**: #34の準備済みsessionは`status=WAITING, phase=OBSERVATION`。#35には端末側の明示操作でQRを閉じて体験へ入る処理がある。現在のAR向けSTATE_SYNCには`sessionStatus`がなく、phaseも準備時からOBSERVATIONなので、Serverがゲームを開始したことを区別できない。全員の参加・QR表示完了と、ゲーム開始も別の出来事である。

**決めること**:

- Staffの開始操作、ServerのWAITING→ACTIVE遷移をどのHTTP／WS契約で行うか。
- ARへの開始通知と、再接続・アプリ再起動時に開始済みと判定するsnapshot項目。
- チームの参加Cookie発行時に個別にQRを閉じるか、session開始まで表示するか。
- カメラ・素材の準備を開始受理条件に含めるか、描画準備は端末内で扱うか。

**採用方針**: 参加QRの表示完了や読取を開始とみなさず、Staffが明示的にゲームを開始する。Serverで状態を保存してARへ通知し、snapshotにも同じ開始済み状態を表す。新しい開始eventか既存STATE_SYNCの能動配信かは契約で決める。新しいQR発行や同一session再接続でゲームを初期化しない。

**#36の確認結果**: [AR手順書4章](https://github.com/gdsc-osaka/machikane26/blob/7906d67635941aed3de6e7f8b02bc09ad903407c/docs/session-preparation-ar-guide.md#4-切替と表示の状態を分ける)には、playingを「別途のゲーム開始を確認し、AR体験を表示」と定義し、開始通知は別契約に従うとある。[共通仕様9章](https://github.com/gdsc-osaka/machikane26/blob/7906d67635941aed3de6e7f8b02bc09ad903407c/docs/qr-session-ar-spec.md#9-今回の完了条件と後続への境界)でもゲーム開始通知は後続である。開始時の動作要件はあるが、具体的な開始通知・snapshotのSchema、AR受信実装・受入試験までは#36の確定範囲に入っていない。本計画で補う。

**決定後の成果物**: 開始操作のAPIまたはrequest／result、AR通知・snapshotのSchema、QRを閉じる条件、開始前後の再接続試験。

AR側の受信・画面切替・復元の実装は[Issue #39](https://github.com/gdsc-osaka/machikane26/issues/39)に起票済み。Staff側の開始操作は既存Issue #30と連携する。

### D-2. sessionの正式終了と切替可能条件

**不足**: ゲーム進行では「停止波のクリア」と「参加者入替のsession終了」を分けているが、正式終了の操作契約がない。#34にも終了操作がなく、旧sessionがACTIVEの場合は通常切替を拒否し、暫定で`allowActivePreviousSession: true`を許可している。

**決めること**:

- 次sessionへの切替に組み込む終了処理のAPI、冪等性、終了してよい条件。途中中止・単独終了を追加で提供するかは別途判断する。
- ゲームクリア時は`gameClearedAt=endsAt`・`phase=FINISHED`・`status=ACTIVE`と決定済み。正式終了時の`status=FINISHED`とD1記録の反映・復旧境界を定義する。
- 終了後のAR表示、入力停止、Participantの操作拒否・後日談閲覧との関係。
- 次枠切替まで旧ゲームWSを維持するか、終了時に切断するか。
- 次枠切替時のD1割当・管理DO・旧ゲームDOへの反映順序と途中失敗からの復旧。

**採用方針**: 通常のゲームクリアとStaffによるsession終了を分離する。Staffの「次のセッションへ切り替える」1操作に旧sessionの正式終了を組み込み、通常運用で専用の終了ボタンを別途押すことは要求しない。演出終了だけでは正式session終了にしない。終了は認証済みStaff操作で冪等に保存し、旧ゲーム操作を拒否する。ARの管理WSを維持し、終了状態はsnapshotと必要な能動通知で揃え、次割当を待つ。AR用の新しい終了eventは自動的に必要とせず、既存STATE_SYNCで表せる範囲を先に検討する。

これは操作のまとめ方の決定であり、旧session終了・新session準備・端末割当を複数のD1／DOにまたがる単一transactionにするという意味ではない。各処理の順序、途中失敗時の再開、未クリアsessionを切り替えてよい条件は後続実装で具体化する。第2段階の停止波終了処理には正式終了を含めない。

**決定後の成果物**: 終了APIと状態遷移表、AR・Webへの反映契約、#34の切替許可条件・運用メモの更新。暫定オプションを通常運用の前提から外す。

### D-4. チームリセットをまたぐ旧処理の隔離

**ここでのリセット**: #29の`TEAM_RESET_REQUESTED`で、1チームの進捗フラグ・現在の回答を初期化する操作。D1の観測履歴は残す。session全体のphaseは進めず、他teamは変えない。大謎のStep指定や中謎の強制突破とは別機能である。

**採用方針**: #29のSchema・カタログの定義を正とする。対象teamのTeamState・Observationを初期化し、sessionのphase・他team・参加者Cookieは維持する。保存後に対象Participant Web・割当AR・Staff WebへTEAM_RESETを送り、ローカル状態の破棄・再同期を行う。独自のリセット契約へ置き換えない。

**不足**: TEAM_RESET自体は#29で定義済みである。しかしゲーム要求には「リセット前後を識別する世代」がなく、requestIdは要求の識別子であって世代ではない。割当versionもsession内のチームリセットでは通常変わらない。処理済み要求の履歴をどう扱うか、リセット可能phase・進行済みsessionとの整合も明確にする必要がある。

例: リセット前の`FINAL_PUZZLE_COMPLETED`が未達のまま遅れて届き、リセット後に中謎が再解放されていると、現在のフラグだけでは新しい完了と区別できない。保存済みの古い成功RESULTを返す場合も、ARが新しい進行へ適用しない境界が必要である。これは潜在的な競合であり、今回実機で再現済みという意味ではない。

**実装時に確認すること**:

- 同一sessionでのリセットを許すphase・team状態。停止波予約後やクリア後にも許すか。
- 旧pending要求・保存済みRESULT・遅延eventをServer／ARのどちらでどう拒否するか。
- リセット世代をrequest・snapshotに持たせるか、接続を失効して認証済み接続へ世代を結び付けるか、運用上新sessionへ切り替えるか。
- ARが切断中にリセットされた場合にも、同じsession／teamの古い途中Stepを破棄できる復元情報。
- チームリセットで参加QRも消すか。消す場合のDeviceManagerのREADY無効化・QR再発行の契約。

**注意点**: #29の定義で実装・試験し、競合を防ぐために契約補足が必要と判明した場合だけ、#29への追加仕様として別途合意する。世代fieldや新messageを独断で追加しない。processed request履歴の全削除やstateVersionの巻き戻しで解決しない。

**決定後の成果物**: リセット受理条件、世代または失効方式の契約、既存Schemaへの必要な追加、旧要求・旧RESULT・切断中リセットの試験。

## 3. 運用要件を確認して定義する事項

### D-3. 端末交換のための割当解除・再割当

**不足**: `AR_SESSION_ASSIGNMENT_SET`は非nullのsessionId・teamIdを要求し、未割当へ戻す指示は定義されていない。`assigned: false`のsnapshotがあることだけでは、固定sessionのゲームWSをどの契機で閉じるか決まらない。

**確認済み要件**: 故障等で端末を交換する際、旧端末の割当を解除し、新しい端末を対象session・teamへ割り当てる。同一sessionでの交換のために新sessionを作成したり、他の3台を切り替えたりしない。

**既存フローとの区別**: #36の通常切替は、Staff画面の1操作からsession準備API→一括切替APIを順に呼び、A〜Dの固定teamSlotを維持して4台を次sessionへ割り当てる設計。これは採用済みであり、今回の要検討事項ではない。#34には同じteamSlotの新端末登録で旧credentialを失効する基盤もあるが、1台だけの交換を管理操作として完結させる詳細は別途必要である。

**決めること**: 交換API、旧端末の接続・割当・READYの無効化、新端末のcredential発行・対象teamへの割当、ゲーム状態とローカル途中Stepの復元方針、交換途中で失敗した場合の再試行。正常な解除では管理接続を維持できるが、紛失・故障端末の失効時は管理接続も拒否する。

**採用方針**: 交換対象のteamだけを操作し、Serverの既存ゲーム状態を維持する。旧ゲーム接続を無効化し、新端末はHELLO・STATE_SYNCで同期する。未完了の途中Stepは現仕様どおり新端末では復元されないため、必要なら既存Step指定で救済する。新たに参加QRを出すかは既存参加者の有無で区別し、進行中の交換で参加者Cookieを無条件に入れ替えない。存在しない待機sessionや、現Schemaで不正なnull割当は使わない。

### D-5. 停止波の運用値・team結果

**現在地**: 開始予約eventの`STOP_WAVE_EFFECT_STARTED`（startedAt／endsAt）と、Web向けクリアeventの`GAME_CLEARED`は定義済み。本ブランチにServerの開始予約・保存・Alarm終了・再同期を実装した。演出時間15秒と準備猶予5秒は[game-timing.ts](../apps/game-server/src/config/game-timing.ts)で変更できる。終了時はreadyに関係なく全teamをCLEAREDとし、画面・後日談もteamの進捗で区別しない。許容開始差・本番の準備猶予は実機測定後に調整する。全クライアント向けの独立した停止波終了eventはなく、AR・Hardwareは開始通知のendsAtを使う。Hardwareの終了後の具体的出力・再接続復元は別途仕様を詰める。

**準備猶予の意味**: Serverが開始予約を配信してから共通startedAtまでの余裕。各クライアントの描画・音声等の準備時間に加え、通信遅延とスケジュール処理の余裕を含む。クライアントごとに準備完了から別々に開始したり、全端末の準備完了報告を待つ方式ではない。初期演出時間15秒は実測後に設定値を変更できるようにし、各クライアントへ秒数を重複して固定しない。既に予約した演出のendsAtは設定変更で動かさない。

**採用した終了条件**: クライアントの完了報告は集めず、Serverの共通endsAtでクリアを確定する。gameClearedAtには保存済みendsAtを使い、Alarmが遅れても演出時間を延長しない。phaseをFINISHEDへ進め、sessionのstatusはACTIVEを維持する。正式終了はD-2の次枠切替操作で扱う。team結果は全team共通でCLEAREDにし、各teamのreadyは進捗としてそのまま保持する。

**実機で調整すること**:

- 実際の演出尺とServerのendsAtの一致。
- 本番の準備猶予、許容する端末間の開始差、回線・端末時計が条件を満たさない場合の運用。
- Hardwareの終了後の出力・再接続復元と、共有Hardwareへの本番配信経路。

**測定方針**: Server指定の絶対時刻を、各端末はServerの時計に合わせた時刻で判断する（[message-catalog 2.7](../packages/protocol/docs/message-catalog.md)の`TIME_SYNC_REQUEST` / `TIME_SYNC_RESULT`）。当初は「OSの自動時刻同期」だけで実機測定する方針だったが、開発用のWindows PCで時刻同期サービスが止まり、同期先のNTPにも届かず、約120msずれていたため、時計差の測定messageを追加した。D-7の演出状況報告・開始ACKは引き続き実装しない。実機では、残る端末間の開始差が許容範囲かを測る。

### D-6. 解析開始のAR向け通知

**不足**: ANALYSISへの遷移条件・request／result／event名・配信roleは既存open-decisionsでも未決。ARにphaseの受け皿があっても、その遷移を即時通知する契約があることにはならない。

**確認結果**: 解析開始とノイズ発生は別の段階。game-flow 5章では解析の終了後、Staffの`INTERFERENCE_START_REQUESTED`でServerがINTERFERENCEへ移り、ARへ`INTERFERENCE_STARTED`を送る。解析開始のmessageは未定義であり、AR用の解析開始演出は定義されていない。

**採用方針**: 解析開始時にARは特別な動作をしない。AR専用event・演出完了ACKは追加しない。Server／WebのANALYSIS遷移条件・開始契約はWeb BE側で定義し、ARは再同期でphaseを受け取れる既存構造を維持する。ノイズ開始は引き続き`INTERFERENCE_STARTED`で行う。

### D-7. 接続監視と演出の実行状況報告（追加実装不要）

**不足**: 管理切替のCONNECTED／READY／FAILEDは定義済みだが、ゲーム演出ごとの開始・完了ACK、オンラインと判断する鮮度・切断判定値は共通契約として十分に固定されていない。切替READYは「QRが表示された」であり、停止波の再生準備完了ではない。

**採用方針**: 会場は狭く、不具合は現場で確認できるため、演出ごとの受信・開始・完了報告、専用監視画面、それらのための新しいheartbeatは追加しない。既存の再接続・エラー処理・安全なログは利用する。

この決定は管理切替のCONNECTED／READY／FAILED、ゲーム処理に必要なRESULT、ノイズ除去表示完了・大謎完了の通知を削除するものではない。D-5でゲームクリア条件そのものを変更する提案が出た場合は、監視用報告とは別の仕様変更として検討する。

## 4. 決定した後の反映手順

1. 担当者と、必要性・推奨案の採否・受理条件を決める。
2. ゲーム進行はgame-flow、JSONはカタログとSchema、接続・復元はprotocol-design、保存の正本はDB設計へ反映する。
3. Schemaから型・validatorを生成し、Server・iOS・Androidの採用版を揃える。
4. 決定済み項目を本書から実装計画へ移し、同じ未決事項を複数文書で管理し続けない。
5. 採用コミットと実機試験条件を記録する。仕様の決定だけで実装・結合完了にはしない。

本書は通信の追加要件を自動承認するものではない。各項目で既存message・snapshot・運用で足りるなら、その結論を正式資料へ記載して閉じる。
