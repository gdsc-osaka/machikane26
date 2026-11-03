# WebSocket通信プロトコル設計

Status: Draft  
Version: 0.1  
対象: Participant Web / Staff Web / AR iOS / AR Android / Hardware / Game Server

## 1. この文書の目的

本書には、すべての班が共有する通信上の境界、認証、接続、再接続、権限だけを記載します。個別messageのJSON形式やゲーム進行は重複して記載しません。

読む目的ごとの参照先:

- ゲーム全体の進行: [共通仕様](../../../docs/game-flow.md)
- 確定済みmessageの送信タイミングとJSON例: [message-catalog.md](./message-catalog.md)
- まだ判断が必要な項目: [open-decisions.md](./open-decisions.md)
- fieldの型と必須条件: [JSON Schema](../schemas/README.md)
- D1 / Durable Object Storageの詳細: [game-server DB設計](../../../apps/game-server/docs/database-design.md)

## 2. システムの境界

リアルタイム通信は生WebSocket + UTF-8 JSONを使用します。ログイン、QR join codeの交換など、WebSocket接続前に完了すべき処理はHTTPを使用します。

sessionの進行、大謎の解放・完了受理・座標公開、中謎と座標入力の判定の正本はGame Serverです。大謎の途中Stepとfilter・角度の正誤判定はARが担当します。各クライアントの責務は次のとおりです。

ゲーム開始はStaff Webの`GAME_START_REQUESTED`で要求します。対象sessionが現在の切替先で、対象端末への割当が完了しており、同じteamのParticipant WebとARが少なくとも1組、現在接続していることをServerが確認します。Serverは共有HardwareHubの配信元を対象sessionへ切り替えた後に`WAITING`から`ACTIVE`へ進めます。Hub更新に失敗した場合はゲーム開始を保存しません。全teamの参加や全ARのQR表示・READYは開始条件にせず、Participant Webは`STATE_SYNC`から観測画面へ進みます。

| client | 主な責務 |
|---|---|
| Participant Web | 参加者入力、現在状態の表示、画面演出 |
| Staff Web | session進行、端末割り当て、運営操作 |
| AR | filter認識、角度計測、大謎の途中判定・進行、AR表示 |
| Hardware | Serverから指示された音・光などの演出 |
| Game Server | 認証、正誤判定、状態遷移、配信、永続化 |

ARは大謎の途中Stepをローカルで確定します。大謎の完了受理・座標公開とsessionの進行は、Serverの確定結果に従います。

## 3. identityと認証

Serverは、Webと従来のcredential端末について認証済みidentityとmessageのrole・sessionId・teamIdを照合します。匿名ARは例外で、端末IDは識別子にすぎず認証ではありません。Serverの現在の割当とメッセージのsession・teamは照合しますが、ID偽装は防げません。

| client | 認証方法 | session・teamの確定方法 |
|---|---|---|
| Participant Web | QRから発行する参加者セッションCookie | join codeに紐づく値をServerが確定 |
| Staff Web | Staffログイン後のセッションCookie | Staffが操作対象sessionを選択 |
| AR | 新方式は `anon_` + ローカルUUIDと空deviceToken（無認証）。従来credentialも継続 | 新方式は端末から枠を取得、既存端末はStaff画面で割当 |
| Hardware | Staff画面で発行するdevice credential | session・teamへ割り当てない |

### 3.1 Staff Web

- 全Staffで共通のcredentialをオフライン配布する。
- credentialのpassword hashはCloudflare Secretへ保存し、D1へ保存しない。
- ログインしたブラウザごとにStaffセッションを発行する。
- Staffセッションの有効期限はログインから10時間とする。
- Secure / HttpOnly / SameSite Cookieを使用し、独自のaccess token / refresh token方式は作らない。
- 通常の失効操作はログアウトとする。

### 3.2 Participant Web

- アカウントログインは行わず、session・team固有のQR join codeを使用する。
- join codeは発行直後から利用でき、未使用でも25分後に失効する。
- join codeをHTTPで参加者セッションへ交換し、使用済みにする。
- 1つのsession・teamにつき有効な参加者セッションは1つとする。
- 同じCookieから新しいWebSocketが接続した場合は古い接続を閉じ、新しい接続を採用する。古い接続はclose code `4000`（Replaced by a newer connection）で閉じる。閉じられたclientは自動で再接続しない（再接続すると今度は新しい接続を閉じ、互いに閉じ合うため）。参加者が「この画面で続ける」を選んだときだけ接続し直す。
- QRの再登録でteamの参加者セッションを発行し直したときは、旧セッションの接続をclose code `4001`（Participant access was reissued）で閉じる。旧Cookieは失効しているので、clientは再接続せず、スタッフへの声かけ（再登録QR）を案内する。
- Cookieを失った場合（シークレットモードのウィンドウを閉じた・端末を替えたなど）は、Staffが再登録用のQRをStaff画面に表示し、参加者がそれを読み取る。交換すると古い参加者セッションは失効する。開始前・進行中のどちらでも使え、ゲームの進行はServerにあるのでそのまま続けられる（`POST /api/admin/sessions/{sessionId}/teams/{teamId}/participant-rescue`。[authentication-boundary](../../../apps/game-server/docs/authentication-boundary.md)）。
- 別ブラウザやシークレットモードは別端末として扱う。
- 後日談は参加者Cookieなしで、URLを知っている人なら誰でも2026年12月31日末まで閲覧できる（session終了後も同じ）。Cookieを失った参加者も、URLを保存・共有しておけば読める。検索エンジンには載せない（noindex）。

### 3.3 AR / Hardware

- WebSocket接続・再接続直後に `CLIENT_HELLO` で端末identityを確認する。匿名ARのIDは認証されない。
- ARの登録、team割り当て、端末交換はStaff画面から行う。
- ARのsession・team割り当てを変更するだけなら、接続中の端末が `CLIENT_HELLO` を送り直す必要はない。
- [採用したsession切替フロー](../../../docs/qr-session-ar-spec.md)では管理接続を維持し、ゲーム用WebSocketは新sessionへ接続し直す。新しいゲーム接続では `CLIENT_HELLO` と初回 `STATE_SYNC` が必要。上の規則は同じ接続を維持した割当変更についてのものであり、新規接続の認証を省略する意味ではない。管理messageのSchemaは確定済みで、管理DO・公開入口は後続実装。
- Hardwareはteamへ個別割り当てせず、session内の全teamで共有する1台の共通演出端末として扱う。
- `INTERFERENCE_COMPLETED` は完了teamごとに共有Hardwareへ1回送り、`INTERFERENCE_ALL_TEAMS_COMPLETED` は全team完了時に共有Hardwareへ1回だけ送る。
- Hardware向け `STATE_SYNC.activeEffects` は現在の継続出力の完全snapshotとする。`INTERFERENCE_STARTED`の警告点灯と`INTERFERENCE_ALL_TEAMS_COMPLETED`の減光を復元し、成功音など一度限りの音は再接続時に再実行しない。
- 停止波は `STOP_WAVE { startedAt, endsAt }` で予約・継続状態を同期する。開始前の点灯はstartedAtまで維持し、終了後は停止波を含めない。HubのAlarmは認証期限と停止波の開始・終了の最短時刻を共有し、ゲームクリア確定はGameStateの既存処理に任せる。

## 4. 接続と再接続

WebクライアントはHTTPでCookieを取得してからWebSocketへ接続します。WebSocket接続時にServerはCookieとOriginを検証し、roleに応じた `STATE_SYNC` を返します。Webクライアントは `CLIENT_HELLO` を送りません。

ゲーム用WebSocketのAR / Hardwareは接続後に `CLIENT_HELLO` を送り、認証成功後にroleに応じた `STATE_SYNC` を受け取ります。認証完了前にゲーム操作を送ることはできません。

切断後は再接続し、Serverが管理する現在状態を `STATE_SYNC` で復元します。取り逃したeventをクライアント側で推測して再生しません。ARの未完了の途中Stepは通信再接続ではメモリ内の値を維持し、アプリ終了・再起動ではStep 0へ戻します。Serverが受理済みの大謎完了は `STATE_SYNC` から復元します。

- Participant Web / Staff WebはCookieを再検証する。
- AR / Hardwareは `CLIENT_HELLO` からやり直す。
- クライアントは `STATE_SYNC` を受信するまで表示上の進行を確定しない。
- 古い状態通知で画面を巻き戻さず、状態の欠落が疑われる場合は再同期する。
- 警告音など過去の一度限りの演出は、再接続だけを理由に自動再実行しない。

Staffの大謎強制遷移は、対象teamに割り当てられた接続中のARへ送る一度限りの指示です。過去の指示を `STATE_SYNC` で再適用しません。ARは `overrideRequestId` で同じ指示の重複を判別し、適用済みなら現在の進捗を維持します。適用済みIDはアプリのメモリ内でsession・teamごとに保持します。

role別のsnapshot内容は [message-catalog.md](./message-catalog.md) を参照してください。

### 4.1 AR端末管理接続

session非依存の管理WebSocketを使い、公開入口は`/ws/device-control`を予定します。管理DO・公開handlerは未実装です。ゲーム用の接続・初期同期とは次を区別します。

- 既存CLIENT_HELLOでclientId・deviceTokenを認証し、登録・失効を確認する。ARだけを許可し、Web・Hardwareを受け付けない。
- 既存CLIENT_HELLO_RESULTを返し、割当済みなら最新のAR_SESSION_ASSIGNMENT_SETを送る。未割当なら待機し、仮のゲームsessionを作らない。
- 管理接続ではゲーム用STATE_SYNC_REQUESTEDを使わない。再接続時の最新割当通知で復旧する。
- ARは管理接続を維持し、割当ごとにゲーム接続を作り直す。新ゲーム接続ではHELLO・STATE_SYNCが必要。
- 割当を変更したとき、Serverは旧sessionにつながっている対象ARのゲーム接続をclose code `4001`（Assignment changed）で閉じ、その後で管理接続へ `AR_SESSION_ASSIGNMENT_SET` を送る。閉じられたARは旧session・旧teamへ再接続せず、管理接続に届く最新の割当で新しいゲーム接続を作る（割当が先に届いていればそれを使う）。旧割当のゲーム接続はServerが拒否するため、再接続しても入れない。
- `4001` は参加者の接続ではAccessの失効（3.2）を表す。値は同じだが、Serverは割当変更の `4001` をARのゲーム接続にだけ、Access失効の `4001` をParticipant Webの接続にだけ送るため、受け取る側は自分のroleで意味を判別できる。
- 端末IDは認証済みclientIdから確定し、管理payloadへdeviceIdやcredentialを追加しない。

### 4.2 管理報告の再送・順序

管理3メッセージの送信条件・受理条件・JSON例は[メッセージカタログ](./message-catalog.md)、機械的な制約は[device-control.schema.json](../schemas/device-control.schema.json)を正本にします。

- 同じ報告の通信再送は同じrequestId・payload。statusや発行IDを変える報告には新しいrequestIdを使う。
- Serverは現在の認可割当・発行ID・期限を確認した上で、同じ要求へ保存済みRESULTを返し、副作用を繰り返さない。旧contextの保存済みRESULTで現在の完了状態を復元しない。
- retryableな一時ERRORを確定成功RESULTとして固定しない。元payloadを変えない再送で再評価できるようにする。
- 古いCONNECTEDで新しいREADYを巻き戻さない。実際の切断・現在の失敗・期限切れは、疎通と相関情報を確認して別途反映する。
- ARは旧socketや旧描画タスクのcallbackを世代で破棄する。接続復帰では最新割当を確認してから必要な報告を行う。
- #34の同じ発行requestIdの再送ではRESULTだけで、QRは再配信されない。URL紛失時はStaffが新requestIdで発行し、新発行IDのREADYを待つ。

## 5. 権限と配信

Serverはroleごとに送信可能なmessage typeを制限します。認証済みでも、別role・別team・別sessionの操作は許可しません。

配信範囲はmessageごとに [message-catalog.md](./message-catalog.md) で定義します。

ゲーム進行messageは必ず対象sessionを持ち、Envelopeの `sessionId` を非nullとします。接続系はmessage typeに応じてnullを許可します。session非依存のAR管理messageはsessionId・teamIdをnullに固定し、対象session/teamを割当指示のpayloadへ置きます。`teamId`はその他もmessage typeごとに制約します。

AR管理接続の割当指示・状況報告・受理RESULTは[メッセージカタログ](./message-catalog.md)に従います。既存の端末認証を再利用し、ゲーム用接続では管理報告を受け付けません。管理用の世代はassignmentVersionで管理し、ゲームのstateVersionを流用しません。Schemaの追加は管理DOや公開管理入口の実装完了を意味しません。

| scope | 意味 |
|---|---|
| direct | requestの送信元だけへ返す |
| team | 対象teamの許可されたclientへ送る |
| session | 対象sessionの許可されたroleへ送る |

中謎の正解設定と座標入力の判定用設定はServerが参照し、Participant Web向けの状態同期や通常ログへ含めません。大謎3 Stepのfilter・角度の正解設定と途中進行はAR内だけで使用します。表示用の固定RA・DECはARが初めから保持します。Serverは通常完了の受理、StaffのStep 3指定、`STATE_SYNC` のいずれでもARへ座標値を送らず、完了・表示解禁状態だけを通知します。ARは解禁後に保持済みの座標を表示します。Serverの座標入力判定用の正解値はARの固定値と一致させ、Participant Webからの `COORDINATES_SUBMITTED` による入力送信とServer側の正誤判定は維持します。

## 6. 状態管理と永続化

1つのゲームsessionを1つのDurable Objectが担当し、進行中の状態変更とWebSocket接続を直列に扱います。

- Durable Object Storage: GameSession、TeamState、処理済みrequestなどのリアルタイム状態
- D1: session設定、中謎・座標入力の正解設定、認証、端末管理、Observation履歴、監査ログ
- ARアプリ: 大謎3 Stepのfilter・角度の正解設定、通常の途中Step、全team・全sessionで共通する星座表示素材

同じ進行状態をDO StorageとD1の両方で正本にしません。テーブル、制約、保持期間は [game-server DB設計](../../../apps/game-server/docs/database-design.md) だけを正本とします。

## 7. Originとログ

本番では本番WebのOriginだけを許可し、localhostを許可しません。開発環境では明示したlocalhostのOriginだけを許可します。実際のドメインとOrigin値はデプロイ設定時に確定します。

credential、Cookie、device token、join code、正解設定を通常ログへ出しません。raw messageを記録する場合も秘密情報をマスクし、クライアントへ内部stack traceを返しません。

## 8. 仕様を変更するとき

確定済みmessageを変更する場合は、[message-catalog.md](./message-catalog.md) と対応するJSON Schemaを同じ変更で更新します。検討中の項目は [open-decisions.md](./open-decisions.md) で合意してから確定資料へ移します。

各言語の型はJSON Schemaから生成または同期し、TypeScript・Swift・Kotlinの手書き型を通信仕様の正本にしません。
