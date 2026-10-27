# 統合WorkerでのARゲームイベント通信 実装計画

作成日: 2026-10-19  
対象ブランチ: `feat/server-ar-game-events`（確認時のHEAD: `9a6cfe2`）  
状態: 第1〜3段階を実装し、OpenNext成果物を含む統合Workerのローカル結合試験まで完了。公開デプロイ・実機確認は第4段階。

後続の停止波・Staff救済・セッション切替を含む2026-10-27時点の棚卸しは、[AR–Server間通信の残実装計画](../../../docs/ar-server-remaining-implementation-plan.md)と[要検討事項](../../../docs/ar-server-open-decisions.md)を参照する。本書の実装範囲・確認時点とは区別する。

## 1. 目的と現在地

実ServerとiPadで確認済みのHELLO・初回STATE_SYNC・再同期に続き、干渉開始から大謎完了・座標表示解禁までを確認する。

現在の実装では、共通状態処理を通じて干渉開始・中謎正解確定・ノイズ除去表示完了・大謎完了までを処理する。運営APIとAR WebSocket要求は同じDurable Objectの状態遷移・保存・配信処理を使う。

### 公開構成の確認結果

- 公開設定の正本はルートの `wrangler.jsonc`。
- Worker名は **`machikane26`**、公開ホストは **`machi26.gdgoc-osaka.jp`**。
- `cloudflare/worker.ts` がOpenNextのWebとGame Serverを統合し、同Workerから `GameState` をexportしている。
- `cloudflare/router.ts` は `/ws` と限定された `/api/ops/ar-integration/*` だけをGame Serverへ送り、それ以外はNext.jsへ送る。
- `GAME_STATE` bindingでsession単位のDOへ接続する。今回も同じbinding・DO名前空間を使う。
- `/api/*` は既に `assets.run_worker_first` の対象。ただしこれはGame Serverへの振り分けではないため、ルーターの追加対応が必要。

**別のテスト用Workerは作成・公開しない。今回追加する処理も現在の統合Workerに含める。** 既存の `tests/worker-entry.ts` やテスト用認証Cookieは公開入口に流用しない。

## 2. 完了条件

| 順序 | 操作 | 実Server・iPadで確認する結果 |
|---|---|---|
| 0 | Server担当が今回用のsessionを準備し、iPadがそのsession・team AでHELLO | 認証成功、初回同期。干渉開始前の前提は `phase=ANALYSIS` |
| 1 | Server担当が干渉開始 | `phase=INTERFERENCE` を保存。iPadが `INTERFERENCE_STARTED` を受信し、AR側で `noiseVisible=true` |
| 2 | Server担当がteam Aの中謎正解を成立させる | `interferenceCleared=true` を保存。iPadが `INTERFERENCE_CLEARED` を受信し、ノイズ除去表示を行う。この時点では大謎を解放しない |
| 3 | iPadが `INTERFERENCE_REMOVAL_PRESENTED` を送信 | Serverが `finalPuzzleUnlocked=true` を保存し、同じrequestIdのRESULTに `ok=true, finalPuzzleUnlocked=true` を返す |
| 4 | iPad内で大謎Stepを3回進め、最後に `FINAL_PUZZLE_COMPLETED` を1回送信 | Serverが `coordinatesRevealed=true` を保存し、同じrequestIdのRESULTに `accepted=true` を返す。ARが保持済みの固定RA・DECを表示する |
| 5 | iPadが再同期、続いて切断・再接続 | STATE_SYNCで上記3フラグがすべてtrue。過去の一度限りのイベントは再送しない |

`noiseVisible` と途中StepはAR内の状態であり、Serverの新しいfieldにはしない。座標値は返信・イベント・AR向けSTATE_SYNCのいずれにも追加しない。通常完了返信の `accepted=true` と、再同期の `coordinatesRevealed=true` は別々に確認する。

## 3. 今回の範囲

### 実装するもの

1. 状態遷移・保存・配信を行う共通のゲーム操作処理。
2. `INTERFERENCE_START_REQUESTED`、`INTERFERENCE_REMOVAL_PRESENTED`、`FINAL_PUZZLE_COMPLETED` の実処理。
3. 中謎正解が確定した後に呼ぶ共通処理 `confirmInterferenceCleared`（仮称）。
4. Server担当が①②を起動できる、統合Worker内の認証付き運営HTTP APIとCLI。
5. 要求の二重処理防止、session/team/role別の配信制御、再同期による状態復元。

### 後続に分けるもの

- Participant Webの中謎入力受付・正誤判定、D1正解設定repository、Analysis全体の実装。
- Staffログイン・セッションCookie発行・スタッフ画面の本接続。
- Staffによる大謎Step強制指定、座標入力判定、停止波、ゲーム終了。
- 複数sessionをまたぐ共有Hardwareの正式配信経路、物理的な音・LEDの動作保証。

今回は②を「Server担当が中謎正解成立を起動する」方法で確認する。参加者の入力から正解判定まで通ったことを、この試験の合格に含めない。後続の正誤判定実装は同じ `confirmInterferenceCleared` を呼ぶ。

## 4. Server担当の操作入口

### 提案するAPI

同一ホストの `/api/ops/ar-integration/` 配下をGame Serverへ振り分ける。他の `/api/*`、Web、静的ファイル、既存 `/ws` の振り分けは維持する。

| API案 | 用途・制約 |
|---|---|
| `POST /api/ops/ar-integration/sessions/:sessionId/prepare` | 新規または未進行の専用sessionにteam A〜Dを用意し、今回省略する前段を `ANALYSIS` まで準備。進行済みsessionの巻き戻し・リセットは拒否する |
| `POST /api/ops/ar-integration/sessions/:sessionId/interference/start` | 本番と共通の干渉開始処理を呼ぶ |
| `POST /api/ops/ar-integration/sessions/:sessionId/teams/:teamId/interference/clear` | 本番と共通の中謎正解確定後の処理を呼ぶ。フラグを任意に書き換えるAPIにはしない |

運営HTTP要求にもUUIDのrequestIdを付ける。API本文・応答はWebSocket Schemaとは別に定義し、共通処理へ正規化する。結果にはrequestId、session/team、確定したstateVersionと状態を含める。既存のWebSocketメッセージ形式は維持する。

### 認証と到達経路

- 新しいWorker Secret `AR_INTEGRATION_OPERATOR_TOKEN`（名称案）を使用し、`Authorization: Bearer ...` で検証する。AR/HARDWARE用tokenやCloudflare API tokenは流用しない。
- Secret未設定では操作不可。対象sessionは非秘密の設定 `AR_INTEGRATION_SESSION_ID` と完全一致するものだけ許可し、対象外には変更を加えない。
- 操作入口はServer担当用CLIから呼ぶ。tokenはローカル環境変数などから読み、URL・ソース・ログ・ブラウザ配信JSに埋め込まない。
- 今回は操作画面を新設しない。将来ブラウザにボタンを置く場合は、既存設計のStaff Cookie認証へ接続する。
- HTTP入口で認証・入力検証を完了した後、`GAME_STATE.getByName(sessionId)` の型付きDO RPCなど、binding経由で共通操作を呼ぶ。DOの内部操作を直接呼べる公開URLは設けない。
- 確認終了後はoperator Secretと対象session設定を解除できるよう運用手順を記載する。`/_test` 入口とfixture認証は引き続き公開版に含めない。

## 5. 状態遷移と配信

| 操作 | 必須の前提 | 保存内容 | 返信・配信 |
|---|---|---|---|
| 干渉開始 | `phase=ANALYSIS` | sessionを `ACTIVE / INTERFERENCE` へ変更 | WS要求元へ `INTERFERENCE_START_REQUESTED_RESULT`。同sessionのWeb・割り当て済みAR・接続中Hardwareへ `INTERFERENCE_STARTED` |
| 中謎正解確定 | `phase=INTERFERENCE`、有効なteam | 対象teamの `interferenceCleared=true` | 対象teamのARへ `INTERFERENCE_CLEARED` |
| ノイズ除去表示完了 | 同phase、対象AR、`interferenceCleared=true` | `finalPuzzleUnlocked=true` | 送信元へ `INTERFERENCE_REMOVAL_PRESENTED_RESULT`。対象Participantへ `FINAL_PUZZLE_UNLOCKED`。Hardwareへteam初回の `INTERFERENCE_COMPLETED` |
| 大謎完了 | 同phase、対象AR、`finalPuzzleUnlocked=true` | `coordinatesRevealed=true`（readyは変更しない） | 送信元へ `FINAL_PUZZLE_COMPLETED_RESULT`。対象Participantと同sessionのStaffへ `FINAL_PUZZLE_COMPLETION_CONFIRMED` |

- 全4teamのノイズ除去表示完了時だけ、`INTERFERENCE_ALL_TEAMS_COMPLETED` を同sessionに接続するHardwareへ一度配信する。初期化済みteamの数だけで全team完了と判定しない。
- 中謎正解時点では `finalPuzzleUnlocked` を立てず、表示完了の受理を待つ。
- 通常の途中Step 1・2は受信・保存しない。未解放の大謎完了や別teamからの通知は拒否する。
- stateVersionは実際の状態遷移につき1回増加させる。全メッセージを既存Schemaで検証し、RESULTはrequestIdを引き継ぎ、イベントにはrequestIdを付けない。
- STATE_SYNCは保存済み状態から生成する。実機では各段階の後に要求してフラグを確認する。snapshotの対象外の機能を新たに実装済み扱いにはしない。
- 配信先は接続attachmentの認証済みidentityを基準とし、既存のsession/team絞り込みを再利用する。1接続への送信失敗で、他の接続への配信を中断しない。

## 6. 永続化・再送

- 現行のDO Storageを使い、session・team・処理済みrequestを同一transactionで保存してから返信・配信する。今回のためにD1をゲーム状態の別の正本にしない。
- `processed_requests` のrequestId/hash/result/stateVersionは既存DB設計を正本とする。hashにはtype、対象session/team、正規化payloadと呼出元identityを含め、timestampや再接続ごとに変わる値は除外する。
- 同じrequestId・同じ内容・同じ呼出元の再送は保存済みRESULTのみ返し、状態変更・イベントを再実行しない。同じIDの異なる内容は `CONFLICT`。
- 異なるrequestIdでも、成立済みの同一遷移は成功済みとして扱い、配信・stateVersion増加を重ねない。現phaseと矛盾する後続の古い操作は拒否する。
- 既存状態と共存するため追加の保存recordは未存在を初期値として扱う。進行済みフラグから二重配信を防ぎ、デプロイで既存sessionを初期化しない。
- DO再起動後も状態・要求結果が復元されることを試験する。transaction内にはネットワーク送信を入れない。
- 保存とWebSocket送信は一体のtransactionではない。保存後・送信前の停止や切断による通知欠落はあり得るため、永続状態はSTATE_SYNCで復元する。一度限りの過去イベントを自動再演しない。音・光まで含む必達やexactly-onceは今回の保証にしない。

## 7. 変更予定ファイル

以下は配置案。実装時に既存構成に合わせて調整する。

| ファイル | 変更内容 |
|---|---|
| `cloudflare/router.ts` | 運営APIの限定prefixだけGame Serverへ追加転送 |
| `apps/game-server/src/worker.ts` | 運営APIの受付と既存WebSocket入口を接続 |
| `apps/game-server/src/ops/ar-integration.ts`（新規） | operator認証、対象session制限、HTTP入出力検証 |
| `apps/game-server/src/durable-objects/game-state.ts` | WebSocket接続管理、AR要求のdispatch、状態snapshotと配信の接続 |
| `apps/game-server/src/domain/game-state.ts`（新規） | ゲーム状態・team状態の型と初期team状態の生成 |
| `apps/game-server/src/domain/game-actions.ts`（新規） | ゲーム状態遷移、domain event、操作結果。通信方式から独立させてHTTPとWSで共有 |
| `apps/game-server/src/application/game-action-commands.ts`（新規） | 認証済みAR identityと受信protocol messageからdomain commandを生成 |
| `apps/game-server/src/application/game-action-messages.ts`（新規） | domain event/resultをprotocol messageとWebSocket配信対象に変換 |
| `apps/game-server/src/protocol/envelope.ts`（新規） | 各層から共有するprotocol messageのenvelope生成 |
| `apps/game-server/src/storage/processed-requests.ts`（新規） | transaction内で使う処理済み要求の読書き・hash照合 |
| `apps/game-server/src/env.ts`、`cloudflare/worker-configuration.d.ts` | 運営Secret・対象sessionと必要に応じて型付きDO bindingを反映 |
| `apps/game-server/scripts/ar-integration.mjs`（新規） | prepare/start/clearを起動するServer担当用CLI |
| サーバー・統合Workerのtests | 遷移、Schema、配信、重複、認証、ルーティングの検証 |
| `real-ar-integration.md`、`testing.md`、`cloudflare/README.md` | 同一Workerの設定・起動・実機確認手順を追記 |

Schemaは既存形式を原則維持する。変更が必要な場合だけprotocol文書とSchemaを同時更新し、生成型・validatorを再生成する。bindingsを変更した場合はルート設定に対してtypegenを実行する。

## 8. 実装順と検証

### 第1段階: 共通状態処理（実装済み）

状態遷移、transaction、要求結果保存、配信対象を実装する。正常系に加え、不正順序・他team/session・同一要求の同時到着・保存失敗で状態が半端に変わらないことを単体試験する。

`src/domain/game-state.ts` にゲーム状態とteam状態の型を定義し、`src/domain/game-actions.ts` に状態遷移・domain event・操作結果を定義する。`src/application/game-action-messages.ts` でprotocol messageと配信対象へ変換し、共通envelope生成は `src/protocol/envelope.ts` に置く。`GameState.applyGameAction` は `src/storage/processed-requests.ts` 経由で状態とrequest結果を同一transactionに保存し、成功後にイベントを配信する。運営APIのprepareも進行状態と全teamの初期化をtransactionで保存し、requestIdを記録する。

### 第2段階: iPadからの通知受付（実装済み）

`INTERFERENCE_REMOVAL_PRESENTED` と `FINAL_PUZZLE_COMPLETED` を本番の `webSocketMessage` へ接続した。認証済みAR identityからdomain commandを生成し、保存後に同じrequestIdのRESULTを返す。状態不整合とrequestId競合はERRORを返す。RESULTのrequestId・payload、状態フラグ、team/sessionごとの配信先、座標値を送らないこと、未認証・未割り当てAR・不正roleの拒否を単体試験で確認した。第2段階の時点では未接続だったStaff要求と運営APIは第3段階で接続した。

### 第3段階: 統合Workerの操作入口

運営API・CLIと干渉開始WS要求を接続した。prepareは新規sessionのみを `ACTIVE / ANALYSIS` に進め、進行済みsessionを巻き戻さない。HTTP start/clearとStaffの `INTERFERENCE_START_REQUESTED` は共通game action経路を使う。運営APIは統合Workerの限定prefixにだけ振り分け、operator Secretと完全一致するsession IDの両方を要求する。

- `/ws` と運営API以外のページ・assets・`/api/auth/*` が既存の行き先へ届く。
- operator Secret未設定・誤り、対象外session、不正team、GETで状態が変わらない。
- 新しいsession Aで①〜④が通り、別sessionと別teamへ通知が漏れない。
- 同一requestId再送・別IDの重複・再接続でノイズや成功音イベントを再配信しない。
- 4team完了通知は最終teamの初回表示完了時だけ送る。
- 保存済み状態から再同期・DO再生成しても3フラグと二重処理防止が復元する。
- HTTP認証エラーをNext.jsへフォールスルーさせない。従来の `/_test` は404を維持する。

単体試験49件ではsession guard、requestId重複、全team通知、Staff WS要求を検証した。OpenNext build成果物を含む統合Worker結合試験ではHTML/assets、運営認証・scope、prepare/start/clear、AR/Hardwareへの配信、AR要求、再同期、`/_test` 404を確認した。Cloudflare router試験4件とGame Server・Cloudflare型検査も通過。Staffの実Web認証はまだつながっていないため、Staff WS要求はGameStateの認証済みidentityを使う単体試験までとする。公開Workerへのdeployや実AR試験は行っていない。

既存の `npm run typecheck`、`npm run test --workspace machikane26-game-server`、`npm run test:cloudflare` を通し、ローカルWebSocket試験と統合Worker試験を拡張して実行する。統合entryは `build:cloudflare` 後のOpenNext成果物を含めて検証する。

### 第4段階: 同じ公開Workerで実機確認

1. `machikane26` にAR用Secret、operator Secret、今回専用session設定を登録する。
2. ルートの `npm run build:cloudflare` → `npm run deploy:cloudflare` で同じ統合Workerを更新する。実装計画の作成時点では公開操作を行わない。
3. CLIで専用sessionをprepareし、iPadの接続先を `wss://machi26.gdgoc-osaka.jp/ws?sessionId=<専用session>&teamId=A` にそろえる。
4. HELLO・初回同期後に、2節の①〜⑤を順番に実施する。再試験は新しいsessionを用意し、進行中sessionを巻き戻さない。
5. Server/ARのcommit、Cloudflare Version ID、session/team、requestId、stateVersion、受信type、画面結果を記録する。token・正解・Cookieは記録しない。

模擬クライアントの成功、公開版の応答、iPadの表示を別々に記録する。①②の運営操作が成功したことだけで、iPadの受信・表示成功と判定しない。

## 9. 参照

- [ゲーム進行仕様](../../../packages/protocol/docs/game-flow.md)
- [メッセージカタログ](../../../packages/protocol/docs/message-catalog.md)
- [通信・認証・再送の設計](../../../packages/protocol/docs/protocol-design.md)
- [DO・処理済みrequestの設計](./database-design.md)
- [統合Workerの公開手順](../../../cloudflare/README.md)
- Cloudflare公式（2026-10-19確認）: [Rules of Durable Objects](https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/)、[WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)、[Storage API](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/)。既存のHibernationと永続ストレージを使う構成を継続する。
