# ゲーム進行

Status: Draft  
対象: Participant Web / Staff Web / AR / Hardware / Game Server

## 1. この文書の目的

全班がゲーム開始からクリアまでの流れを共有するための資料です。JSONのfieldや型は記載しません。

- messageのJSON例: [message-catalog.md](./message-catalog.md)
- fieldの型と必須条件: [JSON Schema](../schemas/README.md)
- 未確定部分: [open-decisions.md](./open-decisions.md)

## 2. 全体の流れ

```text
参加・端末割り当て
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

Participant Webはsession・team固有のQRから参加します。ServerがCookieへrole・session・teamを紐づけます。

StaffはStaff Webへログインし、AR端末をsession・teamへ割り当てます。Hardwareは特定teamへ割り当てません。

接続後、各clientは `STATE_SYNC` で現在状態を受け取ります。

## 4. 観測

Participant Webから観測地点、色、模様を `OBSERVATION_SUBMITTED` で送ります。

Serverは観測結果を履歴として保存し、`OBSERVATION_RECORDED` で同じsessionの全Participant Webへ共有します。後続の謎では、全teamが集めたObservationを使用します。

観測を終えてAnalysisへ進める具体的な条件は未決です。

## 5. Analysis・未知信号

Staff操作でAnalysisを開始する想定です。Analysis終了後、Staffが未知信号開始ボタンを押して `INTERFERENCE_START_REQUESTED` を送ります。Serverはsessionのphaseを `INTERFERENCE` へ進め、`INTERFERENCE_STARTED` を同じsessionのWeb・割り当て済みARとHardwareへ送ります。

Participant Webは警告画面へ遷移し、ARはノイズ表示を開始し、Hardwareは警告音などを開始します。警告音専用のphaseは作りません。

Analysisを開始する条件と、その開始messageは [open-decisions.md](./open-decisions.md) で決定します。Analysis終了後から `INTERFERENCE` 開始までのmessageは確定済みです。

## 6. 中謎・ノイズ除去

Participant Webでwavelengthとsensitivity（感度）を操作します。どちらかを更新するたびにServerが現在の両方の値を判定します。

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
4. Serverが大謎完了と座標表示可能状態を保存し、正解座標をARへ返す。
5. ARが共通の星座演出と座標を表示する。座標はParticipant Webへ直接送らない。

ARは通常進行の途中Stepをアプリのメモリ内で管理します。通信だけが切れた場合は途中進行を維持し、再接続で最初からやり直しません。アプリが終了・再起動した場合、未完了の大謎はStep 0からやり直します。Serverが完了を受理済みなら、再起動後も `STATE_SYNC` から完了状態と座標を復元します。

やり直しが難しいteamは、Staffが対象teamを選んで接続中のARへ `FINAL_PUZZLE_STEP_SET` を送り、進捗を戻します。指定するStepは完了済みStep数で、1は35%まで完了、2は65%まで完了、3は100%完了・座標表示を意味します。Step 1指定後はStep 2の謎から再開します。同じ指示は一度だけ適用し、その後進めた進捗を巻き戻しません。過去の強制指示を再接続時に自動適用せず、ARが未接続ならStaff操作を拒否し、接続後に再操作します。

Step 3への強制遷移では、Serverも大謎完了と座標表示可能状態を確定し、Participant WebとStaff Webへ通常完了と同じ通知を送ります。

参加者がARに表示されたRA・DECをParticipant Webへ入力し、`COORDINATES_SUBMITTED` で送ります。Serverが正解と判定するとteamをreadyにし、`TEAM_READY` をParticipant WebとStaff Webへ送ります。

## 8. 最終送信

Staffは参加状況を見て、全Participant Webを停止波ボタン表示画面へ切り替えるタイミングで `FINAL_TRANSMISSION_REQUESTED` を送ります。全teamのreadyを画面遷移の必須条件にはしません。

Serverがphaseを `FINAL_TRANSMISSION` にし、`FINAL_TRANSMISSION_STARTED` を全Participant WebとStaff Webへ送ります。Participant Webは停止波送信ボタンを表示しますが、この時点ではAR・Hardwareの全体演出を開始しません。

参加者がボタンを押したときの反応はParticipant Web内だけの演出です。Serverへmessageを送らず、ゲーム状態にも保存しません。

## 9. 停止波演出・クリア

Staffは運営上よいタイミングで `STOP_WAVE_EFFECT_REQUESTED` を送ります。参加者ボタンの押下状態とは関係なく開始できます。

Serverは演出の開始・終了時刻を保存し、`STOP_WAVE_EFFECT_STARTED` を全Web、対象sessionのAR、Hardwareへ送ります。演出はteamごとではなくsession全体で1回行います。

終了時刻にServerが `gameClearedAt` を保存し、`GAME_CLEARED` をParticipant WebとStaff Webへ送ります。Participant Webはクリア画面へ進みます。各Webから演出完了通知は集めません。

## 10. session終了と次の参加者

`GAME_CLEARED` はゲーム内演出の完了です。参加者入れ替えのためのsession終了とは分けます。

Staffがsessionを終了すると、旧Participant Webはゲーム操作不可になりますが、閲覧期限までは後日談を表示できます。新しい参加者は次sessionのQRから参加します。

ARは接続を維持したまま次session・teamへ割り当て直し、旧sessionのローカル状態を破棄して新しい `STATE_SYNC` へ合わせます。Hardwareはsession切り替えを行いません。

session切り替えmessageの最終形は未決です。
