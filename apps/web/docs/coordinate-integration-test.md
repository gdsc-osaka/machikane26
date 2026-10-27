# PR #37：座標入力の結合テスト（Web班向け）

## 担当と実行状況

本PRにテストコードと手順を追加した。**通信テストの実行・結果確認は、Web班にWeb↔Serverの確認時にお願いする**。
本追加時点では結合テストを実行していない。テストの列挙・構文確認や型検査の成功は、通信テストの合格を意味しない。

対象はPR #37のブランチ（`codex/coordinate-signed-degrees-20261027`）。#26・#34・#36を含む前提のため、mainだけでは実行しない。
新たな保存先や本番の正解管理方法は追加せず、既存のStaff APIで試験用の正解を登録する。

## 確認する範囲

`apps/web/e2e/coordinates.spec.mjs` をPlaywrightで実行する。モックモードではなく、参加者Webの画面・通信層と、実workerd・ローカルD1を接続する。

1. Staffログイン → `POST /api/admin/sessions` にA〜Dの正解を登録する。
2. 模擬ARをWebSocketで接続し、`FINAL_PUZZLE_COMPLETED` に座標を含めず送信する。応答も `{ accepted: true }` のみであることを確認する。
3. StaffからQR発行を要求し、模擬ARが受けた参加コードを実際の参加登録HTTPへ渡して、ブラウザにParticipant Cookieを取得する。
4. 座標入力画面で、テスト上のAR表示値（RA `200°`、DEC `−25°`）に対して、まず符号を間違えて送る。RAだけが確定し、DECは不正解で、`TEAM_READY`にならないことを確認する。
5. DECの符号をマイナスに変更する。Webの送信フレームが `{ ra: 200, dec: -25 }`、結果が両方正解となり、ParticipantとStaffに`TEAM_READY`が届くこと、画面が入力確定・合図待ちになることを確認する。
6. 別セッションの設定をローカルD1で旧形式（`legacy`）にしたケースでは、`INVALID_STATE`・`details.field: coordinateFormat`・`retryable: false`が返り、スタッフへの相談案内が表示され、readyにならないことを確認する。

各ケースを412×915と393×759のChromiumで実行する（計4件）。これはスマホ幅の確認であり、Android/iOS実機やSafariの合格ではない。

**対象外**：ネイティブARの描画・実際に保持している本番座標・4台切替・本番Worker・本番D1。`arDisplayFixture`は架空の表示値を表すテストデータで、ARアプリから値を取得するものではない。本番のAR表示値とServer登録値の一致は、別途AR班と確認する。
座標入力前の進行だけは既存の`/_test/sessions/:id/state`で設定する。座標登録・入力・送信・正誤判定・`TEAM_READY`をモックや通信差し替えで代用しない。

## 初回準備（リポジトリルート）

Node.js 24系とnpmを使用する。依存追加後なので`npm ci`をやり直す。

```powershell
npm ci
npm exec --workspace @machikane26/web -- playwright install chromium
```

LinuxでブラウザのOS依存が不足する場合は、Playwrightの手順に従い`playwright install --with-deps chromium`を使用する。

## ターミナル1：ローカルD1の準備・試験用Server

リポジトリルートから実行する。**`--local`を使用し、`--remote`に変更しない。**
テストはローカルD1にセッション・Cookie照合情報・参加コードを作る。既存のローカル状態を削除する必要はなく、毎回新しいsessionIdを使う。

```powershell
cd apps/game-server
npx wrangler d1 migrations apply game-server-db --local --config tests/wrangler.jsonc --persist-to .wrangler/integration-tests
npm run dev:test
```

`http://127.0.0.1:8788`で起動したことを確認する。migration `0004_coordinate_degrees.sql`まで適用する。
この設定は試験専用。通常の`npm run dev`や公開Serverでは、必要な試験用の進行操作が使えない。

## ターミナル2：実Serverを使う参加者Web

別ターミナルのリポジトリルートから実行する。

```powershell
$env:NEXT_PUBLIC_GAME_SERVER_WS_URL = "ws://localhost:8788/ws"
npm run dev --workspace @machikane26/web -- --port 3000
```

macOS/Linuxの場合：

```sh
NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://localhost:8788/ws npm run dev --workspace @machikane26/web -- --port 3000
```

Webは`http://localhost:3000`を使用する。Cookie・Originを合わせるため、Webのホストを`127.0.0.1`に置き換えない。
既にWebを起動していた場合は停止して設定し直す。接続先が空だとモックになる。ポート3000/8788の競合は解消してから実行する。

## ターミナル3：追加した結合テストを実行

リポジトリルートから実行する。このコマンドはServer・Webを自動起動しない。

```powershell
npm run test:coordinates --workspace @machikane26/web
```

ブラウザを表示して確認したい場合：

```powershell
npm run test:coordinates --workspace @machikane26/web -- --headed
```

`4 passed`が合格の目安。失敗は合格扱いにせず、下記の結果を残す。既存の`test:websocket`や通常の`npm test`とは別コマンドであり、今回の4件を実行したか明記する。
終了後はWebとServerをそれぞれCtrl+Cで停止する。

## 失敗時の確認

- Staff APIが503：migrationの適用先が`tests/wrangler.jsonc`・`.wrangler/integration-tests`で一致しているか確認する。Staffのローカルパスワードは同設定の`local-staff-password`を使う。
- ブラウザが起動しない：`playwright install chromium`と必要なOS依存を確認する。
- 入力画面に進まない／WebSocketを観測できない：Web起動時の`NEXT_PUBLIC_GAME_SERVER_WS_URL`、ポート、Origin、Cookieのホストを確認する。
- workerdがD1初期化等で起動しない：起動エラーとして記録する。モックへ切り替えて合格にしない。
- 旧形式のケースだけ失敗：テストが実行するWranglerの`--local`と、起動中Serverの保存先が同じか確認する。

ログに本番の正解、Cookie、参加コード、QRのURLを貼らない。トレース・動画・自動スクリーンショットは設定で無効にしている。

## Web班で残す結果

```text
実施日・担当：
確認したcommit（git rev-parse HEAD）：
OS・Node/npmバージョン：
local migration 0004適用：済／未
実行コマンド：npm run test:coordinates --workspace @machikane26/web
412×915：負のDEC 正常系 成功／失敗、旧形式の相談案内 成功／失敗
393×759：負のDEC 正常系 成功／失敗、旧形式の相談案内 成功／失敗
失敗した箇所・エラー（秘密情報は除く）：
AR実機の表示・本番登録値の一致確認：別途実施／未実施
```
