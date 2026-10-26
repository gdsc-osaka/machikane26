# AR班: セッション切替・参加QR表示の実装手順書

更新日: 2026-10-26
前提: [共通仕様](./qr-session-ar-spec.md)の7段階を採用。Server実装は[Web BE班の別冊](./session-preparation-web-be-guide.md)に置く。

## 0. 最初に読む: 作るもの・作らないもの・順番

担当するのは、固定AR端末がServerから次のゲーム枠の指示を受け、接続と画面を切り替え、そのteamの参加QRを表示して完了を通知する部分である。

ARはsessionやjoin codeを作らない。既存のゲーム通信用transportを利用し、管理用接続・切替制御・QR待機画面・状況通知を追加する。

| 順番 | 大まかな実装内容 | できるようになること |
|---|---|---|
| 1 | 現在の実通信transportと#34のSchemaを確認 | 通信一式を作り直さず、既存messageを受信できる |
| 2 | 固定sessionでQR受信・描画 | #34の配信から実スマートフォンが参加できる |
| 3 | 管理接続と割当状態を追加 | sessionに属さず、次の割当指示を受け取れる |
| 4 | 旧状態解除・新ゲーム接続・CONNECTED | 切替先の認証と初期同期まで完了したことを通知できる |
| 5 | 今回のQR描画・READY・失敗復旧 | 新QRの表示完了をServerへ返し、再送・再接続で壊れない |
| 6 | 実機4台で結合 | 異なるteamのQRが正しく表示され、Staffの4/4が揃う |

最初のQR表示は管理Serverの完成を待たずに進められる。切替指示・状況報告・受理RESULTは[メッセージカタログに条件とJSON例](../packages/protocol/docs/message-catalog.md)を確定済みなので、受信・送信も先に実装できる。認証・再送は[プロトコル設計](../packages/protocol/docs/protocol-design.md)に従う。

参加Cookie発行、D1登録、DO作成、Staff画面はServer／Web側の担当。ゲーム演出全体の作り直しも今回の対象外である。

## 1. 既存transportと実装基準を揃える

- #26・#34を取り込むServerコミットと、AR側の採用コミットを確認する。
- iOSは[#35](https://github.com/gdsc-osaka/machikane26/pull/35)の実通信・本番統合も確認する。変更一覧には`ServerConnectionService`、接続状態機械、再接続・wire検証がある。現在checkoutの`MockGameServerClient`だけを根拠に別の実通信を一式作らない。
- iOSの現行[接続抽象](../apps/ar-ios/MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift)と[GameState](../apps/ar-ios/MachikaneAR.swiftpm/Sources/Game/GameState.swift)の関係を確認し、採用transportへ統合する。
- Androidも同じprotocol・状態遷移・完了条件を使い、既存通信クライアントがあるなら再利用する。
- Mockだけで成功した結果と実Serverで確認した結果を区別する。

完了条件: 使うtransport、GameStateとの接続点、Server側のSchemaとサンプルが特定できている。

## 2. 固定sessionで#34のQRを表示する

まず接続済みの1台で、既存`PARTICIPANT_JOIN_QR_SET`を受けるところを作る。

1. `issueRequestId`・`joinUrl`・`expiresAt`をSchemaに従って読み取る。
2. `joinUrl`を加工せずQR画像にする。sessionId・teamId・codeをAR独自に作ったり、URLへ付け足したりしない。
3. チーム名・「代表のスマートフォン1台で読み取ってください」の案内とともに表示する。
4. 新しいQRを受けたら置き換え、期限を過ぎたら隠す。
5. 実スマートフォンで読み、#26の参加APIを通って正しいteamの待機画面へ入れることを確認する。

新しい切替protocolが未実装でもここまでは先行できる。この段階では最終READYまで通ったとは扱わない。

完了条件: #34が実際に配信したURLを端末に表示し、QRから参加できる。Staff画面にQRを表示する実装へ置き換えない。

## 3. 管理接続・端末identityを追加する

ARは管理用とゲーム用の2つの接続を持つ。管理接続はsession非依存で、ゲーム接続を閉じる間も維持する。

- `clientId`を物理端末ごとに固定する。独立したdeviceIdを作らず、Server登録の固定teamSlotと照合する。
- 端末別credentialをKeychain／Keystore等へ保持し、管理接続とゲーム接続でServerの認証を受ける。join code、operator token、Staff Cookieを代用しない。
- 起動・管理接続復帰時にServerから最新割当を受け取る。端末に残った古いsessionを優先して接続しない。
- 認証済みでも未割当なら待機画面に留まり、ゲーム用の仮sessionやランダムなsessionを作らない。
- AR_SESSION_ASSIGNMENT_SET、AR_SESSION_SWITCH_STATUS、そのRESULTは確定済みSchema・JSON例で実装する。envelopeのsessionId・teamIdはnull、stateVersionは付けない。既存HELLO認証を再利用し、最新割当は割当指示として受け取る。

完了条件: session未割当でも管理接続でき、Serverの最新割当を受信できる。管理接続の切断・復帰も画面状態から判断できる。

## 4. 切替と表示の状態を分ける

| 端末内の状態例 | 画面・動作 |
|---|---|
| `unassigned` | 管理接続／割当待ち。QR・ゲーム入力を出さない |
| `switching` | 旧QRを即座に消し、旧ゲーム処理を解除中 |
| `connecting` | 新ゲーム接続のHELLO・STATE_SYNC待ち |
| `waitingForQr` | CONNECTED報告済み。ServerからのQR配信待ち |
| `qrReady` | 今回のQRを表示済み。READY通知の対象 |
| `playing` | 別途のゲーム開始を確認し、AR体験を表示 |
| `error` | 原因・再試行待ち。誤って旧QRへ戻さない |

管理接続のオンライン状態と、ゲーム接続・QR画面の状態を一つのフラグに潰さない。ゲーム接続の瞬断と、新sessionへの切替も分ける。

準備フローのREADYでゲームを開始しない。参加者がQRを読み取ったことを端末が直接検知した前提にもせず、開始通知・ゲーム進行は別契約に従う。

## 5. 割当指示を適用し、旧状態を解除する

Serverの割当指示を受けたら、現在の`switchId`・`assignmentVersion`・固定teamSlotと照合する。

- 新しいversionなら、旧QRを最初に隠してから切替を開始する。
- 同じswitchId・versionなら不足処理だけを再開する。完了済みなら現在の進捗を再報告し、ゲーム状態を再初期化しない。
- 古いversionは適用しない。同じversionで別switchId・別割当なら矛盾として扱う。
- 自身の固定teamSlotと異なる指示は勝手に適用しない。Serverへ失敗を報告する。
- 新しい割当が確定した後、接続失敗を理由に旧sessionへ自動復帰しない。

解除する対象は旧ゲームsocket、旧購読、timer、非同期タスク、入力、演出状態、未送信request、旧team/session依存キャッシュ・QRである。旧ゲームのrequestを新sessionの送信キューへ移さない。

接続・描画タスクに端末内の世代を持たせ、キャンセル済みの処理や旧socketから遅れて届いたcallbackが新しい状態を変更しないようにする。管理socketまでゲーム終了処理で閉じない。

iOSの`resetGameSession(newSessionId:...)`相当の処理を使う場合は、既定のUUID発行を使わずServerのsessionIdを渡す。新sessionでは旧Step・適用済み代理指示等を持ち越さない。同一sessionの単なる再接続では、既存protocolが保持すると定めたローカル進捗を無条件に消さない。

完了条件: 切替直後に旧QRが消え、旧callback・timer・未送信入力が新sessionへ影響しない。

## 6. 新ゲーム接続を作ってCONNECTEDを返す

1. 指示のsession/teamでゲーム用WSを新しく開く。
2. 既存の`CLIENT_HELLO`で端末を認証する。
3. `CLIENT_HELLO_RESULT`の割当と初回`STATE_SYNC`を確認し、指示のsession/teamと一致することを確認する。
4. 現在の割当が変わっていなければ、管理接続で`AR_SESSION_SWITCH_STATUS`の`CONNECTED`を報告する。
5. QR配信待ちに進む。CONNECTEDの送信完了だけではQR表示済みとしない。

ゲームsocketのopenだけ、HELLO送信だけ、Mockの同期だけでCONNECTEDにしない。Serverも実接続を確認するため、照合情報が前後しても同じswitchId・versionのまま再報告できるようにする。

CONNECTEDのissueRequestIdは項目を省略せずnull。状況報告はrequestId必須で、同じ報告の再送は同じID・payloadを使う。状態が変わったら新IDを使い、検証・保存後のAR_SESSION_SWITCH_STATUS_RESULTを受け取る。応答待ちでQR等の受信loopを止めない。

HELLO失敗・割当不一致・同期timeout時はQRを出さず、合意したerrorCodeでFAILEDを報告する。管理接続も切れている場合は最新割当を取得した後に必要な状況報告を再開する。

FAILEDではerrorCodeとretryableを必須とし、接続系エラーのissueRequestIdはnull。QR描画失敗・期限切れは対象の発行IDを付け、URL紛失で発行IDも不明ならQR_UNAVAILABLEでnullを使う。正確な組合せはSchemaに従う。

完了条件: Serverが同じclientId・session/team・versionの実接続を確認し、対象teamのQR要求を許可できる。

## 7. 今回のQRを描画してREADYを返す

- 現在のゲームsocketから受信した#34のmessageだけを扱う。旧socketのQR通知を新sessionへ適用しない。
- `joinUrl`をそのまま描画し、期限内であることと固定teamの表示を確認する。
- 現在の`switchId`・`assignmentVersion`と受信した`issueRequestId`を端末内で対応付ける。#34のpayloadへAR独自フィールドを追加しない。
- 非同期画像生成が古くなった場合は表示へ反映しない。最新の受信QRを描画する世代を確認する。
- QRと案内が実際に表示された後、管理接続からREADYとissueRequestIdを返す。message受信・画像生成完了だけでは送らない。
- READYは同じ値で再報告できるようにする。別のQRを表示したら新しい発行IDを使い、旧IDを流用しない。

Serverは最新発行IDを照合する。ACKが拒否されたからといって、旧QRや旧versionのREADYを繰り返して現在の完了扱いにしようとしない。最新割当と現在のQRを確認して復旧する。

完了条件: 今回のQRの表示後にだけREADYが返り、Serverが対象端末の完了を確認できる。

## 8. 期限切れ・再接続・再発行

- `expiresAt`でQRを隠す。期限表示は端末時刻で案内してよいが、完了判定の期限はServer時刻が正となる。
- 管理接続復帰時は最新割当を取得する。同じ割当かつ有効なQRを保持し、ゲーム接続も再検証できた場合は、同じ発行IDで現在の進捗を再報告する。
- アプリ再起動などでjoin URLを失った場合、code hashから復元できない。QR未表示の状態を報告し、Staffからの新しい発行を待つ。
- #34は同じ発行requestIdの再送でQRを再配信しない。再接続だけで必ずQRが届くとは扱わない。
- 新しい発行指示が来たら旧表示を置き換える。再試行のたびに端末が独自codeを発行したり、別APIで発行を要求したりしない。
- ゲーム開始後の同一session再接続では既存snapshotを使い、今回の準備フローを理由にQR待機へ戻してゲームを初期化しない。
- credential、完全なjoin URL、QR画像を通常ログ・分析・クラッシュ収集へ残さない。

完了条件: 一時切断・管理接続復帰・QR紛失・期限切れを区別し、旧QRを誤表示せず復旧できる。

## 9. 必要な検証と引き渡し

| 検証 | 確認すること |
|---|---|
| #34の固定session試験 | 実Server配信のURLをそのままQR化し、スマートフォンで正しいteamへ参加できる |
| 切替 | 旧QR・旧入力・旧接続を解除し、新sessionのHELLO・STATE_SYNC後にCONNECTEDを返す |
| 再送・順序 | 同一指示で二重初期化しない。旧version・旧socket・古い画像生成結果を捨てる |
| ACK | QR未表示・期限切れではREADYにしない。新QRでは新issueRequestIdを使う |
| 復旧 | 切断、アプリ再起動、QR紛失、描画失敗をStaff側が確認できる |
| 4台実機 | A〜Dが異なる正しいQRを表示し、1台失敗ではServerの4/4が揃わない |

Web BE側へ、採用したARコミット、固定clientIdとteamSlot、確認に使ったメッセージとJSON例、成功・失敗の再現手順を渡す。秘密値は通常の試験ログに含めない。

最終的な結合条件は[共通の進め方](./session-preparation-and-ar-switch-guide.md#5-結合試験の完了条件)を使う。QRの読み取りやすさは会場相当の明るさ・距離の実スマートフォンで確認し、エミュレーターやMockだけで完了にしない。
