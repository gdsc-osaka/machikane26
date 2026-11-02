# ゲーム進行

Status: Draft  
対象: Participant Web / Staff Web / AR / Hardware / Game Server

## 1. この文書の目的

全班がゲーム開始からクリアまでの流れを共有するための資料です。JSONのfieldや型は記載しません。

- messageのJSON例: [message-catalog.md](../packages/protocol/docs/message-catalog.md)
- fieldの型と必須条件: [JSON Schema](../packages/protocol/schemas/README.md)
- 未確定部分: [open-decisions.md](../packages/protocol/docs/open-decisions.md)

## 2. 全体の流れ

```text
参加・端末割り当て
  ↓
Staffがゲームスタート
  ↓
ServerがsessionをACTIVEにし、参加者Webを観測画面へ進める
  ↓
観測結果を集める
  ↓
Analysis
  ↓
未知信号を受信してINTERFERENCEへ
  ↓
wavelength・sensitivity（感度）を合わせる
  ↓
ARでノイズ除去を提示
  ↓
大謎を解放
  ↓
filter・角度の正解を3 Step探す
  ↓
ARに座標を表示
  ↓
Participant Webで座標を入力
  ↓
teamがREADYになる
  ↓
Staffが停止波ボタン表示画面へ切り替える
  ↓
参加者が停止波送信ボタンを押す
  ↓
Staffが全体演出を開始
  ↓
GAME_CLEARED
  ↓
Staffがsessionを終了・次の参加者へ切り替える
```

teamごとの観測・中謎・大謎・READYは独立して進みます。最終送信と停止波演出はsession全体の進行です。

## 3. 参加・端末準備

Participant Webはsession・team固有のQRから参加します。QRはStaffの操作でServerがteamごとに発行し、そのteamのARに表示します（message-catalog 7）。ServerがCookieへrole・session・teamを紐づけます。

StaffはStaff Webへログインし、AR端末をsession・teamへ割り当てます。Hardwareは特定teamへ割り当てません。

接続後、各clientは `STATE_SYNC` で現在状態を受け取ります。

Staffが「ゲームスタート」を押すと、ServerはDeviceManagerの現在の切替先が対象sessionで、切替対象端末の割当が済んでいることを確認します。さらに、同じteamのParticipant WebとARのゲーム接続が少なくとも1組、現在有効であることを確認します。全teamの参加や全ARのQR表示、ゲーム進行上の`TEAM_READY`数は待ちません。条件を満たしたらHardwareHubの配信元sessionを切り替え、`WAITING / OBSERVATION`を`ACTIVE / OBSERVATION`にします。Participant Webは`STATE_SYNC`に従って待機画面から観測画面へ進みます。次sessionへの切替時、旧sessionがHardwareHubの配信元ならServerが解除します。

## 4. 観測

Participant Webから観測地点と、物質がいちばん強く輝く水平角（`yaw`）を `OBSERVATION_SUBMITTED` で送ります。Serverが小謎の正解の角度と照合し、一致したかを返します。

Serverは観測結果を正誤に関係なく履歴として保存し、送信元へ正誤だけを返します。観測結果はteam間で共有しません。

観測を終えてAnalysisへ進める具体的な条件は未決です。

## 5. Analysis・未知信号

Staff操作でAnalysisを開始する想定です。Analysis終了後、Staffが未知信号開始ボタンを押して `INTERFERENCE_START_REQUESTED` を送ります。Serverはsessionのphaseを `INTERFERENCE` へ進め、`INTERFERENCE_STARTED` を同じsessionのWeb・割り当て済みARとHardwareへ送ります。

Participant Webは警告画面へ遷移し、ARはノイズ表示を開始し、Hardwareは警告音などを開始します。警告音専用のphaseは作りません。

Analysisを開始する条件と、その開始messageは [open-decisions.md](../packages/protocol/docs/open-decisions.md) で決定します。Analysis終了後から `INTERFERENCE` 開始までのmessageは確定済みです。

## 6. 中謎・ノイズ除去

Participant Webでwavelengthとsensitivity（感度）を操作します。両方を選んだ後、どちらかを更新するたびに `INTERFERENCE_SETTINGS_SUBMITTED` で現在の両方の値を送り、Serverが判定します。両方が正解した後は値を変更できません。

両方が初めて正解したとき:

1. Serverが該当teamのARへ `INTERFERENCE_CLEARED` を送る。
2. ARがノイズ除去後の表示へ切り替える。
3. 表示完了後、ARが `INTERFERENCE_REMOVAL_PRESENTED` を送る。
4. Serverが `finalPuzzleUnlocked` を確定する。
5. Serverが共有Hardwareへ `INTERFERENCE_COMPLETED` を送り、Hardwareが成功音を1回鳴らす（4teamなら計4回）。
6. session内の全teamが中謎を完了した場合、ServerがHardwareへ `INTERFERENCE_ALL_TEAMS_COMPLETED` を一度だけ送り、HardwareがLEDを `DIM_LIGHT` に切り替える。
7. Serverが該当teamのParticipant Webへ `FINAL_PUZZLE_UNLOCKED` を送る。
8. Participant Webが「逆探知を開始しよう」と案内して大謎へ進む。

wavelength は単位を nm とし、4択の候補値を `450`、`420`、`590`、`640` とします。色の目安は `450` = 青、`420` = 紫〜青、`590` = 黄〜橙、`640` = 赤です。sensitivity は「感度」を表す項目で、4択の候補値を `Low`、`Mid`、`High`、`Max` とします。

中謎の正解は全team共通で `wavelength: 590`（590 nm）、`sensitivity: High` です。選択肢は引き続き4択とし、Serverが正解設定と照合します。

## 7. 大謎

大謎はteamごとに順番固定の3 Stepです。物理フィルターは赤・青・緑・黄色の4種類を用意します。紫は物理フィルターではなく、赤と青を組み合わせて作る状態です。正解順はStep 1が青、Step 2が赤、Step 3が紫です。各Stepのfilter・角度の正誤判定、途中Step、妨害線を消す演出はAR内で完結させます。通常進行では各StepをServerへ送りません。

大謎の正解角度は、Step 1が`Yaw 90° / Elevation 45°`、Step 2が`Yaw 135° / Elevation 45°`、Step 3が`Yaw 210° / Elevation 45°`です。仰角の目標は全Stepで45°に固定します。全Step共通の許容範囲は従来の`Yaw ±15° / Elevation ±12°`を維持し、境界値を含みます。

水平方向の角度はマーカーローカルの方位角（Yaw）であり、最終座標の赤経（RA）とは別です。Yawの0°はマーカーローカルの+Z方向、正方向は+X側です。計測・HUDは−180°〜180°なので、Step 3の210°は−150°と同じ向きとして判定します。地理的なコンパス方位ではなく、距離もSCANの正誤判定に使いません。角度設定はAR内だけで使うため、Serverへの通信payloadや共通スキーマには含めません。最終入力用の本番RA・DECは引き続き別途確定します。

1. 参加者がAR上でfilterと角度を合わせてスキャンする。
2. ARが現在Stepの正解と比較し、正解なら妨害線を1段階消す。
3. 3 Stepすべてに成功したら、ARが `FINAL_PUZZLE_COMPLETED` をServerへ1回送る。
4. Serverが大謎完了と座標表示可能状態を保存し、ARへ完了受理を返す。座標値は送らない。
5. ARが共通の星座演出と、アプリに初めから保持している固定のRA・DECを表示する。完了受理前は座標を表示せず、Participant Webへ直接送らない。

ARは通常進行の途中Stepをアプリのメモリ内で管理します。通信だけが切れた場合は途中進行を維持し、再接続で最初からやり直しません。アプリが終了・再起動した場合、未完了の大謎はStep 0からやり直します。Serverが完了を受理済みなら、再起動後も `STATE_SYNC` の `coordinatesRevealed` から完了・表示解禁状態を復元し、AR内の固定座標を表示します。

やり直しが難しいteamは、Staffが対象teamを選んで接続中のARへ `FINAL_PUZZLE_STEP_SET` を送り、進捗を戻します。指定するStepは完了済みStep数で、1は35%まで完了、2は65%まで完了、3は100%完了・座標表示を意味します。Step 1指定後はStep 2の謎から再開します。同じ指示は一度だけ適用し、その後進めた進捗を巻き戻しません。過去の強制指示を再接続時に自動適用せず、ARが未接続ならStaff操作を拒否し、接続後に再操作します。

Step 3への強制遷移では、ARは保持済みの固定座標を表示します。Serverは座標値を送らず、大謎完了と座標表示可能状態を確定し、Participant WebとStaff Webへ通常完了と同じ通知を送ります。

参加者がARに表示されたRA・DECをParticipant Webへ入力し、`COORDINATES_SUBMITTED` で送ります。Serverが正解と判定するとteamをreadyにし、`TEAM_READY` をParticipant WebとStaff Webへ送ります。

## 8. 最終送信

Staffは参加状況を見て、対象sessionの全Participant Webを停止波ボタン表示画面へ切り替えるタイミングで `FINAL_TRANSMISSION_REQUESTED` を送ります。全teamのreadyを画面遷移の必須条件にはしません。

この操作は`ACTIVE / INTERFERENCE`から受理します。既に`ACTIVE / FINAL_TRANSMISSION`なら成功を返すだけで、状態・stateVersion・開始通知を重複更新しません。開始前、観測中・解析中、ゲームクリア確定後、session終了後は受理しません。対象teamの進捗は維持します。同じrequestIdの再送は保存済みの結果を返します。

Serverがphaseを `FINAL_TRANSMISSION` にし、`FINAL_TRANSMISSION_STARTED` を対象sessionの全Participant Web、対象sessionのStaff Web、および対象sessionに割り当て済みの全ARへ送ります。この操作はWebボタン表示とARのphase準備のみを目的とし、共有Hardware（session・team割り当てなし）へは送信しません。Participant Webは停止波送信ボタンを表示し、ARはphaseを反映して停止波演出の待機・準備状態へ移ります。この時点では停止波演出を開始しません。

参加者がボタンを押したときの反応はParticipant Web内だけのローカル演出です。Serverへmessageを送らず、ゲーム状態にも保存しません。実際の停止波演出の同時再生は、後続の `STOP_WAVE_EFFECT_STARTED` に含まれる `startedAt` / `endsAt` を対象sessionの全Web・対象sessionに割り当て済みの全AR・共有Hardware共通の基準時刻として行います。

ARの再接続時は `STATE_SYNC` の現在の `phase`、停止波の開始状態（`stopWaveEffectStarted`）と開始・終了時刻（`stopWaveEffectStartedAt`、`stopWaveEffectEndsAt`）に従って、待機中・演出中・演出終了後の状態を復元します。

## 9. 停止波演出・クリア

Staffは運営上よいタイミングで `STOP_WAVE_EFFECT_REQUESTED` を送ります。参加者ボタンの押下状態とは関係なく開始できます。

初期の準備猶予は7秒、演出時間は15秒とし、Serverの設定値で変更できます。準備猶予の7秒は、NOVAが押下後に「停止波の送信を開始します。3、2、1……送信！」を喋り、「送信！」を開始時刻に合わせるためです。演出終了時はreadyに関係なく全teamをCLEAREDとします。謎が未完了のteamも同じ停止波演出・クリア画面へ進み、後日談も区別しません。readyは座標正解の進捗として維持します。

`STOP_WAVE_EFFECT_STARTED` は即時再生指示ではなく、少し未来の共通開始時刻 `startedAt` を予約・確定して一斉開始するためのeventです。今回はServer指定の絶対時刻方式を採用します。Serverは配信時点より少し未来の共通絶対開始時刻 `startedAt` と終了時刻 `endsAt` を確定・保存し、StaffへのRESULTと全体配信EVENTで同一の `startedAt` / `endsAt` を返します。request受信瞬間や端末のイベント受信時刻を開始時刻にしません。開始までの準備猶予時間（ms）や許容誤差の具体値は未固定であり、通信遅延、端末時計差、演出の事前読み込み時間を含め、実際の開始差が演出上許容範囲に収まるかをスマートフォン（Web）、iPad（AR）、Hardwareを用いた実機試験で確認して決定します。

各端末は `TIME_SYNC_REQUEST` / `TIME_SYNC_RESULT`（[message-catalog 2.7](../packages/protocol/docs/message-catalog.md)）でServerとの時計差を測り、Serverの時計に合わせた時刻で `startedAt` / `endsAt` を判断します。OSの自動時刻同期は、最初の測定が返るまでの代わりとして有効にしておきます。測定に残る誤差（往復時間の半分以内）が演出上許容できるかは実機試験で確認します。

Serverは `STOP_WAVE_EFFECT_STARTED` を対象sessionの全Participant Web、対象sessionのStaff Web、対象sessionに割り当て済みの全AR、および共有Hardwareへ送ります。演出はteamごとではなく対象session全体で1回行い、他sessionのWebやARへは配信しません。共有Hardwareはsession/team割り当てを持たない単一共有端末として参加します。

`endsAt` は `startedAt` と同じ共通タイムライン上の終了時刻です。遅延受信や再接続を理由に開始・終了時刻をずらしません。Web / AR / Hardware はServerの時計に合わせた時刻でServer指定の `startedAt` / `endsAt` を判断して共通タイムラインを扱います。要件はWeb / AR / Hardwareが同じタイミングで再生・出力を開始することであり、厳密なフレーム同期は要求しません。

通常接続時、Web / AR / Hardwareは次のように動作します。

- **開始前（端末現在時刻 < startedAt）**: 即時再生・出力せず、`startedAt` が訪れるまで待機して一斉に演出開始または出力・演出モード切替を行う。eventの `started: true` だけを見て即時開始しない。
- **開始後（startedAt <= 端末現在時刻）**: 遅延受信時は受信時点の共通タイムライン（演出中または終了後）に応じて状態や出力を切り替える。Hardwareにアニメーションの途中位置へのシークを一律に要求しない。

Web / ARの表示・再生は次のルールで扱い、再接続時は既存の `STATE_SYNC` で復元します。

- **開始前（端末現在時刻 < startedAt）**: 即時再生せず、`startedAt` まで待機して一斉開始する。
- **開始後かつ終了前（startedAt <= 端末現在時刻 < endsAt）**: 遅延受信や再接続復元時は、`startedAt` からの経過時間位置へシーク・復元して途中合流し、最初から再生し直さない。
- **終了後（端末現在時刻 >= endsAt）**: 演出完了状態へ復元し、演出を再生しない。

ARの再接続時は、既存の `STATE_SYNC` 項目（`phase`、`stopWaveEffectStarted`、`stopWaveEffectStartedAt`、`stopWaveEffectEndsAt`）に従って上記のとおり待機中・演出中・演出終了後の状態を復元します。

共有Hardwareの再接続復元の詳細（何を復元し、どの出力状態を維持するか）は本PRでは確定せず、別途検討します。Hardware向け `STATE_SYNC` の既存の `activeEffects` 構造を維持し、個別effectのschemaは未決のままとします。継続中の演出だけを同期し、一度限りの演出は再接続だけを理由に自動再実行しない既存方針も維持します。この未決事項はHardwareの通常同期開始には影響せず、Hardwareも同じ `startedAt` を基準に演出を開始、または状態を切り替えます。

終了時刻にServerが `gameClearedAt` を保存し、`GAME_CLEARED` を対象sessionの全Participant WebとStaff Webへ送ります。Participant Webはクリア画面へ進みます。各Webから演出完了通知は集めません。

この時点でphaseはFINISHED、sessionのstatusはACTIVEとします。gameClearedAtは保存済みendsAtを使い、Alarmの遅延で延長しません。正式session終了は後続のStaffによる次枠切替操作に組み込みます。

## 10. session終了と次の参加者

`GAME_CLEARED` はゲーム内演出の完了です。参加者入れ替えのためのsession終了とは分けます。

Staffがsessionを終了すると、旧Participant Webはゲーム操作不可になりますが、閲覧期限までは後日談を表示できます。新しい参加者は次sessionのQRから参加します。

ARは接続を維持したまま次session・teamへ割り当て直し、旧sessionのローカル状態を破棄して新しい `STATE_SYNC` へ合わせます。Hardwareはsession切り替えを行いません。

session切り替えmessageの最終形は未決です。
