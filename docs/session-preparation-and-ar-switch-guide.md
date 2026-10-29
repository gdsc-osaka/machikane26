# セッション準備・AR端末切替・参加QR表示: 共通の進め方

更新日: 2026-10-26
状態: 採用済みの7段階を、別々の班で実装・結合するための入口。個別の実装手順は班ごとの文書に分離した。

## 0. 最初に読む: 担当範囲と実装順

今回作るのは、Staff画面の1操作で新しいゲームsessionを準備し、AR端末A〜Dを切り替え、各teamの参加QRを表示して「準備完了 4/4」を確認する仕組みである。

Web BE側は「sessionを作る・割当を保存する・切替指示を送る・完了を検証する」、AR側は「指示を受ける・旧状態を解除する・新接続を作る・QRを表示して通知する」を担当する。Staff WebのボタンとQR要求自動送信はWeb FE担当との接続作業も必要である。

文書はAI専用ではない。この章で人が範囲と順番を把握し、各班の手順・共通仕様の詳細を人とAIの両方が実装時の基準にする。

| 読む文書 | 用途 |
|---|---|
| [QR・セッション・AR仕様](./qr-session-ar-spec.md) | 採用フロー、接続・保存先、追加契約案、再送・READY判定の正本 |
| [Web BE班の実装手順書](./session-preparation-web-be-guide.md) | 既存Serverの再利用と、本番session作成・端末管理・Staff UI接続の実装順 |
| [AR班の実装手順書](./session-preparation-ar-guide.md) | 実通信の再利用、管理接続、session切替、QR描画・ACKの実装順 |

最初から全protocolを作り直さない。#26・#34を両班の共通基盤とし、ARは固定sessionでのQR受信・表示を先に進められる。切替指示・CONNECTED／READY／FAILED・受理RESULTは[メッセージカタログ](../packages/protocol/docs/message-catalog.md)とSchema・JSON例が確定済みなので、両班はそれを利用する。

## 1. 採用した7段階と担当

| 段階 | 処理 | 主な担当 |
|---|---|---|
| 1 | スタッフが新sessionを準備し、一括切替を操作する | Staff Web + Web BE。HTTPでsessionを作り、D1登録・DO初期化後に切替を要求 |
| 2 | Serverが希望割当を保存して、4台へ切替指示を送る | Web BE／Server・通信。端末管理DOとD1認可割当を連携 |
| 3 | ARが旧QR・旧接続・旧処理を解除し、新sessionへ接続する | AR。管理接続は維持し、ゲーム接続のみ作り直す |
| 4 | ARが`CONNECTED`を返し、Serverも実際の接続・割当を確認する | AR + Server。HELLO・初回STATE_SYNCと割当を照合 |
| 5 | Staff Webが#34の`PARTICIPANT_JOIN_QR_REQUESTED`を送る。操作は自動で続けてよい | Staff Web + Server。新sessionのStaff用WebSocketを使用 |
| 6 | ARが`PARTICIPANT_JOIN_QR_SET`を受けてQRを描画し、`READY`を返す | AR。今回の`issueRequestId`と割当を対応付ける |
| 7 | Serverが割当世代と最新のQR発行IDを照合し、Staffへ「準備完了 4/4」と表示する | Server + Staff Web。通知受信だけでは完了にしない |

StaffからServerへの切替要求はHTTP、ServerとARの切替指示・状況通知はsession非依存の管理WebSocket、QR発行・配信は#34のゲーム用WebSocketである。

## 2. 既存実装をどう利用するか

| 基盤 | あるもの | 今回残っているもの |
|---|---|---|
| main | session単位のDO振り分け・初期化、HELLO・STATE_SYNC、AR試験用prepare | 本番用の新session発行・D1登録・DO初期化をまとめるStaff API |
| #26 | D1の参加認証と`/api/auth/participant/join`、参加Cookie。ローカルD1用のsession登録スクリプト | Staff用本番session作成。開発スクリプトは本番APIではない |
| #34 | QR発行・失効・対象AR配信のServerとprotocol | Staff UI、AR表示、session切替・表示ACK、Staffログイン |
| #35 | iOS実通信・本番統合の変更がある | 採用transportの照合と今回の管理切替・QR画面の接続 |

確認したコミットと確認範囲は[共通仕様の実装状況](./qr-session-ar-spec.md#2-既存実装と今回の追加範囲)を参照。#26・#34はmain未マージでも実装がある。取り込むときは最新mainの試験用operator API等を消さずに統合する。

現在checkoutの主な参照位置:

- [Worker](../apps/game-server/src/worker.ts): ゲームWebSocketの受付・DO振り分け。
- [GameState DO](../apps/game-server/src/durable-objects/game-state.ts): session/team初期化・ゲーム接続。
- [試験用operator API](../apps/game-server/src/ops/ar-integration.ts): 本番session作成とは別。
- [DB設計](../apps/game-server/docs/database-design.md): session、参加認証、`managed_devices`。
- [iOSの接続抽象](../apps/ar-ios/MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift): checkout内の旧抽象・Mock。#35のtransportも照合する。

## 3. 両班で進める順番

1. **既存基盤を揃える**: #26・#34と最新mainの統合先を決め、ARの採用transportを確認する。関連PRのbaseと未マージ部分を確認する。
2. **QRだけ先に結合する**: 固定sessionのAR1台にStaff要求 → #34配信 → QR表示 → #26参加Cookie発行を通す。
3. **確定済み契約を共有する**: 管理3メッセージのSchema・生成物・JSON例を両班で読み込む。Web BE側のServer／通信窓口は、公開管理入口・HTTP進捗API等の実装上の境界を共有する。
4. **各班で実装する**: Web BEは本番session準備・管理DO・割当検証、ARは管理接続・旧状態解除・新接続・ACKを進める。詳細は別冊の各班手順書を使う。
5. **1台で7段階を結合する**: 新session作成からQR描画ACKまでを通し、Staffの自動QR要求とServerの照合を確認する。
6. **4台へ広げる**: 1台失敗、再試行、旧通知、QR再発行、ブラウザ復帰を含めて現在の4/4表示を検証する。

## 4. 担当境界と引き渡すもの

| 担当 | 引き渡すもの |
|---|---|
| Web BE | 本番session作成・端末管理の永続化、認証・割当検証、操作進捗API、QR発行との連携 |
| Server／通信窓口 | 確定済みSchema・生成物・JSON例の利用支援、管理入口の実装、認証・配信・ゲーム接続との境界 |
| Staff Web | HTTP操作、対象sessionのStaff接続、CONNECTED後のQR要求、端末別進捗・再試行UI |
| AR | 管理接続、割当適用、旧状態破棄、新ゲーム接続、QR表示、状況通知・復旧 |

二班体制ならWeb BE側にServer／通信窓口を1名置き、ARと契約を一緒に決める。Staff Webの画面実装はWeb BEだけで完結すると扱わず、Web FE担当を明示する。

## 5. 結合試験の完了条件

- 本番用の新sessionがD1と独立したGameState DOに準備され、再送しても二重作成されない。
- 4台の割当と実接続が一致し、Server検証済みCONNECTEDの後にだけQR発行が始まる。
- QRの最新発行IDと割当versionが一致するREADYを受け、4台分が揃う。
- QRの発行成功、ACK受信件数、過去の成功だけでは現在の4/4にならない。
- 1台の失敗・オフライン・期限切れがStaff画面で分かり、その端末だけ再試行できる。
- 旧sessionのイベント、旧QR、古いACKが新しい割当の状態を変更しない。
- 実スマートフォンでQRから正しいteamの待機画面へ入り、準備完了だけではゲームが始まらない。

## 6. 文書・PRの位置づけ

本書と仕様・班別手順書を独立した文書PRとして扱い、#26・#34・#35を再利用する関連PRとしてリンクする。#34のbaseを文書PRに変更する必要はない。

本番の全体フローと残作業は[QR・セッション・AR仕様](./qr-session-ar-spec.md)、正式なメッセージ形式は`packages/protocol`を正本とする。新規メッセージ案が文書にあるだけで実装済みとは扱わない。

[既存のARゲームイベント計画](../apps/game-server/docs/server-ar-game-events-plan.md)は干渉・中謎・大謎等の計画であり、本書の端末切替を置き換えるものではない。[実装TODO](../apps/game-server/docs/implementation-todo.md)のチェック状態は、関連PR取り込み後に実装・試験結果を確認して更新する。
