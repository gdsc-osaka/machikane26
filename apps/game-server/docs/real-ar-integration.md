# 実ARとの最小WebSocket結合計画

更新日: 2026-10-17

## 1. 今回のゴールと合格条件

実ARアプリとGame Serverが本物のWebSocketで双方向に通信できることを確認する。全信号の実装やゲーム完走は求めない。Nodeの模擬クライアントやAR内のMockによる成功は、この結合確認の合格に含めない。

実ARアプリの通信ログで、次の両方を確認できれば最小結合は合格とする。

1. 実AR → Server: 接続後10秒以内に `CLIENT_HELLO` を送り、Server → 実AR: 同じrequestIdの `CLIENT_HELLO_RESULT`（accepted=true）と初回 `STATE_SYNC` を受け取る。
2. 同じ接続で実AR → Server: 新しいrequestIdの `STATE_SYNC_REQUESTED` を送り、Server → 実AR: 追加の `STATE_SYNC` を受け取る。

`STATE_SYNC` はSchema上requestIdを持たない。再同期要求を1件ずつ送り、初回分を受信した後の追加受信として確認する。ServerのHTTP Upgrade／101だけ、AR内部のDebug Menuによる擬似受信、画面が動くだけでは合格にしない。今回は受信内容のログ表示まででよく、完全なゲーム状態復元・演出への接続は不要。

通信形式の正本は [JSON Schema](../../../packages/protocol/schemas/README.md) と [カタログ](../../../packages/protocol/docs/message-catalog.md)。この文書のURLによるsession・team指定は現在の結合試験用であり、本番のStaff割り当て仕様ではない。

## 2. 現在の準備状況

- Server: A-1／A-2でWebSocket受付、HELLO認証、部分的STATE_SYNC、再同期要求、Schema・権限検証を実装済み。模擬クライアントによる検証済みで、実ARとの接続は未確認。
- AR: 確認した `origin/main` の `820df53` にはiOS実アプリがあるが、`GameState` は `MockGameServerClient` を使用する。実WebSocket・wire JSON codec・HELLOは未実装。対象端末／アプリ／ブランチが別なら、その実装を再確認する。
- 作業ブランチ: `feat/connection-auth-boundary`。AR実装の取り込み・ブランチ統合はまだ行っていない。未コミット変更を保全し、対象を決めてから統合する。
- 実ARへ渡せる接続URL、端末、起動したServerはまだ確定していない。公開ドメイン `machi26.gdgoc-osaka.jp` の `/ws` に接続できるとは扱わない。

## 3. 優先TODO

### R-0. 対象と接続環境を合わせる（最初に必要）

- [ ] AR担当と、iOS／Android、端末、対象ブランチ／commit、アプリの起動方法を確定する。
- [ ] 既存のMockと実WebSocket実装の有無を確認し、Server／AR双方の利用commitを記録する。
- [ ] 同一LANのPC上のServerへ接続するか、離れた場所から結合用Workerへwss接続するかを決める。まず同一LANを候補にし、ネットワークや端末制約がある場合に結合用wssを選ぶ。
- [ ] 実際の接続URL、試験session、team A、clientId、試験専用tokenをAR担当へ渡す。秘密値は別経路で共有し、Git・通常ログへ保存しない。

### R-1. Server側の結合用入口を準備する

- [x] 通常のWorker入口でARのWebSocket接続と `CLIENT_HELLO` を受け付けるコードを用意する。
- [x] `CLIENT_HELLO_RESULT`・初回 `STATE_SYNC`・再同期要求への `STATE_SYNC` を返す。
- [ ] 選んだ環境でServerを起動し、実AR端末から到達できる接続先を確定する。
- [ ] 接続失敗を切り分けられるよう、Serverの接続／エラーとARの送受信ログを確認する。必要な場合だけtype・requestId・sessionId・teamIdの安全なログを追加する。生tokenやraw HELLOを記録しない。

Server側の通常entryを使う。Web認証fixture専用の `tests/worker-entry.ts` を実AR接続のために使ったり公開したりしない。D1の認証repositoryやStaff画面がなくても、試験専用 `AR_DEVICE_TOKEN` と現在の暫定割り当てで確認できる。

### R-2. AR側の実通信を最小実装する（AR担当）

- [ ] 実ARアプリでMockではないWebSocket transportを選択できるようにする。iOSの既存構成なら `GameServerClient` を実装する実通信クライアントを用意する。
- [ ] 接続先URL・clientId・tokenを試験設定として渡し、現行SchemaどおりにJSONをencode／decodeする。
- [ ] 接続直後にHELLOを送り、HELLO結果・初回STATE_SYNCを受信してログへ表示する。受信は1件で終了せず継続する。
- [ ] 実ARアプリの操作からSTATE_SYNC_REQUESTEDを送り、追加のSTATE_SYNCを受信できるようにする。

今回必要なのは通信の送受信とログ。全ServerEventの既存演出への接続、完全snapshotの適用、自動再接続は最小合格の前提にしない。未対応messageを受信した際に受信ループを止めない扱いも合わせる。

### R-3. 実ARで結合を確認し、結果を残す

- [ ] 実ARでHELLO送信 → 同じrequestIdのHELLO_RESULT → 初回STATE_SYNCの順を確認する。
- [ ] 実ARでSTATE_SYNC_REQUESTED送信 → 追加STATE_SYNC受信を確認する。
- [ ] AR内Mock／擬似イベントではなく、実際の接続先から受信したことを送受信ログで確認する。
- [ ] 接続先、Server／ARのcommit、端末・OS、確認日時、送信type・requestId、受信type・stateVersionを記録する。secretは残さない。
- [ ] 両方向の確認後に「最小実AR結合: 合格」と記録する。未実施・失敗は合格と分ける。

R-3が今回の完了条件。A-3〜A-7を先に完成させる必要はない。

## 4. AR担当へ渡す接続条件

| 項目 | 今回の契約 |
|---|---|
| transport | 生WebSocket＋UTF-8 JSON。Socket.IOではない |
| URL例（同一LAN） | `ws://<Serverを動かすPCのLAN IP>:8787/ws?sessionId=ar-integration-001&teamId=A` |
| 接続環境 | PCと実AR端末が相互通信できるLAN。実端末のlocalhostはServer用PCを指さない |
| role | URLの `role=AR` ではなく、HELLOのpayloadに `role: "AR"` を入れる |
| 認証 | HELLOの `deviceToken` とServerの `AR_DEVICE_TOKEN` を一致させる。Cookieは不要 |
| header | 現在の端末用入口はOrigin／Cookieを送ると拒否する。ARのライブラリが付与する場合は担当間で接続条件を調整し、Web側の検証を一律に無効化しない |
| version・共通field | `protocolVersion: "0.1"`、UUIDのrequestId、日時timestamp、payload。未知fieldは追加しない |
| HELLOの対象 | EnvelopeのsessionId・teamIdは両方null。payloadはrole・clientId・clientVersion・deviceToken |
| HELLO後の対象 | assignedSessionId／assignedTeamIdをHELLO_RESULTから読み、今回なら `ar-integration-001`／`A` と一致することを確認する |
| 再同期要求 | sessionId・teamIdは確認済みの割り当て、payloadは `{}`。新しいrequestIdを付け、stateVersionは付けない |
| STATE_SYNC | requestIdなし、stateVersionあり。payloadのroleはAR。現時点の固定値を本番ゲーム状態の完成と解釈しない |
| 制限 | HELLO待機10秒、message上限64 KiB |

## 5. 起動と失敗の切り分け

同一LAN案では `apps/game-server` で `.dev.vars` の `AR_DEVICE_TOKEN` を設定し、次で起動する。既存の `.dev.vars` を上書きしない。

```powershell
npm run dev -- --ip 0.0.0.0 --port 8787
```

最小確認には `TEST_SIGNAL_ENABLED`・`TEST_SIGNAL_TOKEN` は不要。テスト用HTTP操作は無効のままでよい。LAN公開中はWindows FirewallやWi-Fiの端末間通信制限を確認し、必要な許可だけを行う。iOS／Androidのローカルネットワーク権限・平文通信制限もAR担当が確認する。制限を本番向けに一律解除せず、必要なら結合用wssへ切り替える。デプロイやFirewall変更は、この計画書の更新では実行していない。

- Upgrade前に失敗: URL・IP・port、LAN到達性、端末OSの制限、不要なOrigin／Cookie／role queryを確認する。
- 接続後10秒で切断: HELLOの送信タイミングを確認する。
- ERROR受信: codeと有効なrequestIdを確認する。token値はログに出さない。
- HELLO成功後の再同期がFORBIDDEN: HELLO_RESULTから取得したsession・teamと要求Envelopeの一致を確認する。
- 101だけ成功／AR内部演出だけ成功: 双方向JSON通信の合格にはしない。

## 6. 今回の合格後に進めるもの

- 任意の追加確認: Server起点の `INTERFERENCE_STARTED` を実ARへ送り、受信ログまたは既存警告演出を確認する。必要なら既存の保護されたテストHTTP操作を運営PCから呼ぶ。AR↔Serverの信号はWebSocketであり、操作用HTTPをARの代わりの通信と混同しない。
- 本番化: A-3〜A-9（端末別D1認証、共有Hardwareの経路、DO SQL、D1保存層、完全snapshot、ゲーム通知受理、復旧）。
- 別担当との結合: Web BE、Staff操作、全AR信号、Hardwareの実通信・音・光、4team・全ゲームフロー。
- 運用調整: 接続監視、再接続、切断完了時間、会場ネットワーク。最小合格だけで本番運用品質を確認済みとしない。

`test-a1-signal.mjs`・`test-signal.mjs`・`test-a2-signal.mjs` はServerの回帰試験用として残す。実ARを接続するためにこれらを起動する必要はなく、成功をR-3の証拠にしない。
