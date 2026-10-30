# 共有Hardware連携: Server実装計画

更新日: 2026-10-30（日本時間）

状態: 段階1のServer実装をローカルへ追加済み（未デプロイ・未実機確認）。段階2以降は計画段階。Hardwareにsessionを持たせない方針は確定。段階1は既存SchemaのHELLO／STATE_SYNCを使い、段階3の出力復元payloadなど未確定の通信契約は本書の推奨案であり、実装前に `packages/protocol` へ反映する。

## 1. 最初に読む: 作るものと実装順

**ゲームの回が変わっても音PCとLED機器の接続を維持し、その回のServerから音・光の演出通知を届けられるようにする。**

音PCとLED機器はそれぞれServerへ直接WebSocket接続する。会場共通の `HardwareHub` DOインスタンスを1つ置き、両方の接続を受け持つ。各sessionの `GameState` DOは、Hardware向け通知だけをHubへ中継する。

**Hardwareにはsessionの概念を持たせない。機器は受け取った信号に従って音・光を出し、Serverだけが配信元のsessionを選別する。** 機器によるsessionの選択・保持・変更検知、sessionごとの再接続、切替ACKは実装しない。継続出力の再同期も、session切替ではなく「現在の出力状態に合わせる」処理とする。

今回の実装対象はServerと共通通信契約。音PCのC#修正、LEDのファームウェア・出力制御、音源・明るさの調整はHardware担当の作業であり、Server側の作業に混ぜない。ただし結合試験と契約の共有は共同で行う。

| 順序 | 実装すること | 完了時にできること |
|---|---|---|
| 0 | 接続・演出信号・復元する出力の契約を確認 | 機器はsessionを扱わず、Serverと同じ信号形式・出力動作を実装できる |
| 1 | **実装済み** HardwareHubと共通WebSocket入口 | 音PC・LEDがsessionIdなしで認証・接続・再同期できる |
| 2 | Server内部での配信元sessionの指定とGameStateからの中継 | 機器が配信元を意識せず、対象回の警告・成功音・減光を受信できる |
| 3 | 継続出力の保存・再接続復元 | 再接続しても減光などを復元し、過去の成功音は鳴らさない |
| 4 | #45の停止波との結合 | Web・ARと同じ開始・終了時刻を機器へ届ける |
| 5 | 観測開始・正式終了・次枠切替とのServer内部の結合 | 機器にsession切替を要求せず、連続する2枠を運用できる |
| 6 | 本番設定・実機試験 | 公開環境で音PCとLEDの接続、出力、切断復帰を確認できる |

段階1〜3は#34・#35のマージを全面的に待つ必要はない。段階4は#45、段階5は観測開始の実装とC4の正式終了・次枠切替へ接続する。既存のAR端末管理・ゲーム進行をHardware用に作り直さない。

## 2. 現在の実装と再利用するもの

| 対象 | 確認できた実装 | 今回の扱い |
|---|---|---|
| `apps/game-server/src/worker.ts` | `/ws?sessionId=...` をそのGameStateへルーティング | session共通の新しい入口を追加する |
| `src/durable-objects/game-state.ts` | `HARDWARE_DEVICE_TOKEN`によるHELLO認証、Hardwareへの通知・再同期 | 認証・検証の考え方を再利用。共有接続はHubへ移す |
| `src/application/game-action-messages.ts` | 警告、チーム完了の成功音、全チーム完了の減光を生成 | 既存messageとゲーム判定を再利用し、配信先だけHubへ接続 |
| Hardware向け `STATE_SYNC` | `role: HARDWARE`、`activeEffects: []` が固定 | 継続出力の具体的な契約・保存・返信を実装 |
| #45 `feat/ar-server-game-flow-completion` | 停止波の共通時刻、保存、Alarm、Hardwareを含む配信先 | 停止波の開始・終了判定は再実装しない |
| #34のDeviceManager | AR端末の管理接続、割当、session切替 | Hubは別責務。AR用管理接続をHardwareへ流用しない |
| `apps/hardware/Machikane26Sound/.../Program.cs` | WebSocket接続とイベントから音源を再生するコード | 修正はHardware担当。現行Envelope・role・JSON解析等に未対応の箇所あり |
| LED機器 | このリポジトリ内では制御コードを確認できず | 機器の種類・コードの所在・実装済み範囲を担当と確認 |

現在のHardware identityはsession・teamを持たないが、実際のソケットはURLで指定したGameState内にある。そのため、第1回へ接続したまま第2回のGameStateから配信することはできない。HELLO結果の割当がnullであることと、接続経路がsession共通であることは別である。

既存の全体計画は[project-completion-plan.mdのD3・D4](./project-completion-plan.md)。今回不要とした代理入力・チームリセットは、この計画には含めない。

## 3. 構成と責務

```mermaid
flowchart LR
    G["各sessionのGameState DO"] -->|"内部RPC: 演出通知"| H["会場共通HardwareHub DO"]
    H <-->|"WebSocket"| S["音PC"]
    H <-->|"WebSocket"| L["LED機器"]
    O["観測開始・正式終了のユースケース"] -->|"Server内部で配信元を選択・解除"| H
```

- GameState: ゲーム進行の正本。中謎完了・停止波などの条件と共通時刻を確定する。
- HardwareHub: Hardware接続、Server内部の配信元session、通知の中継・重複排除、音・光の復帰用状態を管理する。配信元の切替を機器側の処理にしない。
- 音PC・LED: 共通通知のうち各機器に関係するものを適用する。session・ゲームフェーズを管理しない。Serverは音源ファイルやLEDの配線を扱わない。

**会場で同時に進行するsessionは1つ**を前提とする。複数会場・複数sessionを同時に別々の機器へ出す場合は、会場単位のHub識別へ拡張する必要がある。

### 3.1 固定の接続先

- 推奨URL: `wss://machi26.gdgoc-osaka.jp/ws/hardware`。sessionId・teamIdをURLに付けない。
- binding名案: `HARDWARE_HUB`、class名案: `HardwareHub`、固定インスタンス名案: `venue-main`。
- 音PC・LEDは既存の `HARDWARE` roleを共用し、別clientIdを持つ（例: `sound-pc-01` / `led-01`）。
- 初期実装は既存の `HARDWARE_DEVICE_TOKEN` を再利用する。端末登録・個別credential発行機能を必須にしない。
- HELLO・再同期のEnvelopeはsessionId / teamIdをnullとする。接続先ではHardwareのHELLOだけを受け付ける。
- `CLIENT_HELLO_RESULT` の割当もnullを維持する。同clientIdの再接続は新しい接続を優先する。
- 同一clientIdで新接続が認証されたら、古い接続をclose code `4002` で閉じる。機器側は新しい接続から認証・STATE_SYNCをやり直す。
- WebSocket Hibernationとattachmentを使い、Hubがメモリから退避しても認証済み接続を復元できるようにする。

新しいDOはbindingから固定名で参照する。各ゲームのたびにDashboardで作成したり、session IDをWorker変数へ追加したりする運用にはしない。ARのゲーム用DOはsessionごと、#34の管理用DOとHardwareHubは会場共通、という役割の違いを保つ。

### 3.2 通知を誰が使うか

| 既存通知 | 音PCの用途 | LEDの用途 |
|---|---|---|
| `INTERFERENCE_STARTED` | 警告音 | 警告光を採用する場合、その開始。具体的な出力は未確定 |
| `INTERFERENCE_COMPLETED` | 対象teamの成功音を1回 | 関係しない通知として無視 |
| `INTERFERENCE_ALL_TEAMS_COMPLETED` | 関係しない通知として無視 | 減光状態へ変更 |
| `STOP_WAVE_EFFECT_STARTED` | 共通時刻による停止波の音 | 共通時刻による停止波の光 |

Serverは認証済みの両接続へ同じ通知を配信する。機器別role・capabilities・専用effect requestを最初から追加する必要はない。無関係な通知を無視できることは機器側の受入条件とする。

成功音は通知を受け取るたびに1回鳴らす。どのteamが正解したか、何teamが完了したかの判断はServerの責務であり、機器側でチーム進捗を集計しない。

`FINAL_TRANSMISSION_STARTED` は既存契約どおりHardwareへ送らない。停止波の開始をこの通知で代用しない。

### 3.3 機器へ渡す情報とServer内部の情報

| 情報・処理 | Server内部 | 音PC・LED |
|---|---|---|
| 配信元sessionの選択・解除、旧sessionからの通知の拒否 | Hubが管理する | 保持・判断しない |
| session切替通知、`CONNECTED`／`READY`等の切替ACK | Hardware用には設けない | 実装しない。ARの管理契約を流用しない |
| 演出信号、開始・終了時刻 | GameStateが確定し、Hubが配信する | 自分に関係する信号を実行する |
| 現在の出力状態の完全同期 | Hubが保存・配信する | 現在の音・照明・予約を同期内容に合わせる |
| 再接続時の過去の単発音 | 再生対象から除く | 古い成功音をまとめて再生しない |

同期payloadに`activeSessionId`は追加しない。既存の演出通知に含まれるEnvelopeの`sessionId`・`teamId`は互換性のためのメタデータとして扱い、機器側の分岐・状態保存・重複排除のキーに要求しない。既存Schemaを今回の計画整理だけで変更しない。

出力の重複排除が機器側にも必要なら、sessionを含めずに扱えるHub発行の通知ID等を通信契約として決める。出力snapshotの`stateVersion`もHub共通の順序として扱い、機器側でsessionごとにリセットしない。元GameStateのversionをそのまま比較させない。

次枠に向けて通常出力へ戻す場合も、Serverが通常状態のsnapshotを送る。機器はsnapshotに含まれない旧演出・予約を解除し、指定された出力へ合わせるだけとする。これはsession変更を検知する処理ではなく、再接続時にも使う共通の出力同期である。空の`activeEffects`で通常状態へ戻すかを含む具体的な出力契約は段階3で確定する。

## 4. 着手前に確認する未確定事項

Hardwareにsessionを持たせない方針は確定とする。以下のタイミング・出力形式は推奨案であり、確定済みと読み替えて実装しない。段階1の接続基盤と、後続の出力復元を分けて着手できる。

| 項目 | 推奨案・確認内容 | 必要な段階 |
|---|---|---|
| Server内部の配信元sessionを切り替えるタイミング | 観測開始時に有効化。準備・QR発行だけでは旧sessionから切り替えない。機器へのsession切替通知は行わない | 2・5 |
| Server内部の配信元解除と通常出力への復帰 | 正式終了で解除。必要なタイミングで出力snapshotを送り、音・光を通常状態へ合わせる。機器には解除理由を知らせず、会場で戻したいタイミングを確認 | 3・5 |
| 警告音・警告光 | 単発か継続かを確認。継続する出力だけ復元対象にする | 3 |
| 減光の持続 | 次の通常状態への復帰まで維持する案。減光eventを再発火せず、保存済みの出力モードを復元 | 3 |
| 停止波終了後の出力 | 共通endsAtで終了。終了後のLED明るさ・音の状態は演出担当と確認 | 4 |
| Hardware向け同期形式 | 型を具体化した`activeEffects`で現在の出力だけを表す。`activeSessionId`は追加しない。空配列の通常出力・既存予約の解除への適用方法も定義 | 0・3 |
| 出力のversion・通知の識別 | Hardware向けstateVersionはHub内で単調増加させる案。元GameStateのversion・sessionは内部で保持する。機器側にも重複排除が必要な場合は、sessionを扱わずに済む通知ID等を定義 | 0・2 |

機器側のsession切替通知・ACKは不要とする。演出の開始ACKや完了報告を集める方式も前提にしない。停止波は既定のServer共通時刻で終了させる方針を維持する。

## 5. 実装手順

### 段階0: 通信契約と保存境界

1. 第4節の確認事項のうち着手段階に必要なものを確定する。
2. 既存のHELLO / RESULT / ERROR / STATE_SYNC_REQUESTEDを再利用する。段階1・2の基盤は既存の空`activeEffects`で進められる。具体的な出力復元を実装する前に、同期payloadを `packages/protocol/schemas/connection.schema.json` へ具体化する。`activeSessionId`や切替ACKは追加しない。
3. `packages/protocol/docs/message-catalog.md` と `protocol-design.md` に、固定接続先・nullの意味・再同期・Hub共通version・機器の担当通知を記載する。sessionの選別はServer内部だけで行うこと、既存Envelopeのsession・team情報を機器の動作条件にしないことも明記する。
4. Schemaを変更した場合はServerとts-contractsの型・validatorを再生成する。先に独自JSONをC#・LEDへ渡さない。

GameStateに正本としてあるゲーム状態をHubへ全コピーしない。Hubで持つのはServer内部の配信元と出力復元に必要な投影だけ。機器へ配るsnapshotに配信元sessionやゲーム進捗を含めない。保存はDO StorageのKV APIを使い、新しいD1テーブルは今回の必須条件にしない。

### 段階1: HardwareHubと固定入口

1. `src/durable-objects/hardware-hub.ts` と参照用stubを追加し、Worker・統合routerに `/ws/hardware` を追加する。
2. HELLO期限、Schema検証、token照合、Hardware以外のroleの拒否、同clientIdの接続置換を実装する。既存の通信共通処理を再利用する。
3. Hardwareはゲーム進行を要求できず、HELLOと再同期要求だけを送れるようにする。
4. 演出なしのSTATE_SYNCを返す。機器へのsession割当は行わず、EnvelopeのsessionId・teamIdはnullとする。AR向け管理接続とゲーム接続の既存動作を保つ。
5. standalone・統合Worker・ローカル試験のbinding、DO class export、型を更新する。既存migrationを保持し、#34が追加するDeviceManagerのmigrationを上書きしない。

### 段階2: Server内部の配信元sessionと中継

1. Hubに対象sessionの有効化・解除・通知受理の内部RPCを用意する。公開Hardwareクライアントからこれらを呼べるHTTP APIは作らない。
2. 有効化・解除には操作IDと期待する現在の対象を用い、古い操作の再送で新しいsessionへ切り替えた状態を巻き戻さない。旧sessionの解除で新sessionまで解除しない。
3. GameStateが確定した既存のHardware向け通知を、同じWorkerのbinding経由でHubへ渡す。ゲームの判定・stateVersion更新をHub側で繰り返さない。
4. 対象session以外の通知は機器へ流さない。試験sessionのprepareだけで本番の演出対象を奪わない。
5. session内の通知は保存順に中継する。同じGameState versionに成功音と減光など複数の通知が含まれることを許容する。
6. 中継の識別はsession・通知種別・team等を基に安定させ、再送で単発の成功音や演出予約を重複適用しない。別teamの成功音を、他teamの高いversionだけを理由に捨てない。

配信元session・GameState version・中継識別情報はServer内部で使う。機器へ渡す信号の種類・payload・共通時刻は既存契約を再利用し、機器に配信元の照合を要求しない。Hardware向けのstateVersionを使う場合はHub共通の順序へ変換する。

中継失敗でGameStateの確定状態を巻き戻さない。GameStateの保存transactionに未中継通知も記録し、Hub受理後に消す最小のKV記録を設ける案とする。再試行の期限・間隔、期限を過ぎた単発通知の破棄条件を決める。無通信でも再試行する場合は既存のHELLO・停止波のAlarm期限と統合し、別処理のAlarmを上書きしない。

Hubの受理は「機器が実際に音・光を出した」ことの確認ではない。中継再試行と再接続時の過去の成功音の再生は別に扱う。接続がない間の単発音を、接続復帰だけを理由にまとめて再生しない。

### 段階3: 継続出力の保存・復元

1. Hubの配信元session・出力状態・Hubのversion・受理済み通知をKVへ保存する。配信元sessionはServer内部だけで保持する。
2. `STATE_SYNC`を固定空配列から置き換える。音PCとLEDへsession情報を持たない同じ完全snapshotを送り、各機器は担当する出力だけを反映する。snapshotにない旧出力・予約は解除し、通常状態へ戻す動作も定義する。
3. 減光は「dim eventを再度実行」ではなく、現在のLEDモードとして復元する。過去の成功音をactiveEffectsへ入れない。
4. 開始予約・継続中・終了後をServerの現在時刻と保存済み時刻から判断する。期限切れeffectをsnapshotに残さない。
5. Server内部の配信元の有効化・解除に伴って出力を戻す場合も、同じ完全snapshotを送る。機器にsession変更の検知・専用通知を求めず、旧出力を持ち越さない。Hub再起動・Hibernationでも同じ状態を返す。

### 段階4: 停止波

1. #45の `STOP_WAVE_EFFECT_STARTED` をHubへ中継する。既存の `startedAt / endsAt` を変更せず両機器へ送る。
2. 再接続が開始前なら予約を、演出中なら同じ終了時刻の継続状態を返す。終了後に最初から再生させない。
3. Serverが新しい演出時間を計算し直したり、機器ごとの受信時刻を開始時刻にしたりしない。
4. ゲームクリア確定は既存GameStateのAlarmと保存処理へ任せる。Hardwareの完了報告待ちへ変更しない。

### 段階5: ゲーム開始・正式終了・次枠

1. 観測開始ユースケースから対象sessionを有効化する。ゲーム開始とHub操作は別DOなので、同一transactionと仮定せず、同じ操作IDで途中失敗から再開できるようにする。
2. C4の正式終了から、対象sessionが一致するときだけ解除する。#34の「新session準備」と演出対象の切替を混同しない。
3. 新sessionを有効化したら、Server内部で配信元を更新し、必要な通常出力のsnapshotを送る。機器の接続や割当を変更せず、session切替通知・ACKは設けない。古いsessionから遅れて届いた通知はServerが拒否する。
4. 最終結合前のローカル試験には、fixtureまたは既存の限定運営APIから対象指定する入口を用意する。本番対象への認証なしの切替API、session ID固定のWorker変数運用は追加しない。

### 段階6: 試験・公開準備

- 単体: 認証・期限・role拒否、対象sessionの照合、古い有効化／解除の再送、同clientId置換、単発通知の重複排除、snapshotの期限判定。
- 中継: DO間の一時失敗、同一通知の再試行、同versionの複数通知、A〜Dの成功音4件と最後の減光、通常AR完了とStaff強制突破の両経路。
- 接続: 音PC・LEDの2接続、一方の切断・送信失敗、再接続、Hubの再起動後の復元。他方の接続を巻き添えにしない。
- 停止波: 開始前・演出中・終了後の再接続、同一のstartedAt / endsAt、重複要求・遅延中継で時刻を延長しない。
- 次枠: 2つのsessionを連続実行し、同じ機器接続を維持。旧session・テストsessionの通知と旧解除をServerで拒否する。模擬機器はsessionを保持・比較しない実装とし、snapshotによって旧演出・予約が解除されることも確認する。
- 契約境界: Hardware向け同期payloadに`activeSessionId`・session切替通知・切替ACKを追加していないことを確認する。既存演出通知のsession・teamメタデータを機器が参照しなくても全出力が成立することを確認する。
- 回帰: Server、protocol生成整合、ts-contracts、統合Worker、既存AR・参加者Web・Staff救済の通信試験。
- 公開: binding・追加DO migration・既存Secret・対象commitを確認する。D1の共通正解・参加Cookie・AR割当には変更を加えない。
- 実機: 2台ともwssで接続し、音と光の実出力・時計差・連続2枠を確認する。Nodeの模擬クライアントだけで実機合格とはしない。

## 6. 主な実装箇所と担当境界

| 層・担当 | 変更予定 |
|---|---|
| Server domain | Server内部の配信元session・出力状態・期限・重複排除の純粋ルール。新規 `domain/hardware-state.ts` 等 |
| Server application / storage | 中継、失敗再開、出力snapshot、KV保存。既存game actionの判定・監査は再利用 |
| Server DO / routing | 新規HardwareHub、既存GameStateのHardware配信、`worker.ts`、`cloudflare/router.ts`・`worker.ts` |
| 設定・生成物 | 各wrangler設定、env、Worker型、protocol / ts-contracts生成物 |
| 共通契約 | `packages/protocol`。Server担当が案を整え、Hardware担当と入力・出力・復元動作を確認 |
| Hardware担当 | C#・LED側の受信、無関係通知の無視、ローカル出力の停止・同期、時刻対応。session管理・変更検知・切替ACKは不要。Server実装とは別作業 |
| Web BE / Staff担当 | 観測開始・正式終了・次枠から、Server内部の配信元選択・解除を呼ぶ接続。Hardware側にsession切替処理を要求せず、AR側の管理用DOも作り直さない |

## 7. PRの分け方

1. 共通契約・HardwareHub接続・Server内部の配信元指定・警告／成功音／減光の中継と模擬2台の試験。
2. 継続状態の復元・#45停止波の結合と機器側の受入試験。
3. 観測開始・C4正式終了／次枠との本番フロー結合。関連PR統合後に不足分を追加。

PR1でも失敗再試行・重複排除の最低限は含める。対象指定がfixtureのみの段階を、本番の全フロー完成として公開しない。ブランチ作成・切替・デプロイは、この計画書の作成とは別操作とする。

## 8. 参考

- [全体計画 D3・D4](./project-completion-plan.md)
- [メッセージカタログ](../packages/protocol/docs/message-catalog.md)
- [Server実装TODO](../apps/game-server/docs/implementation-todo.md)
- [Cloudflare: Rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)
- [Cloudflare: WebSocketsとHibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Cloudflare: Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/): DOごとにAlarmは1つ。少なくとも1回実行されるため、再実行を許容する処理にする。
