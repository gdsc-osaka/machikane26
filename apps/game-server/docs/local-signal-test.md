# 模擬クライアントによるWebSocket回帰試験

対象はNodeのAR／Hardware模擬クライアント。実アプリ・実機演出は対象外。`scripts/test-signal.mjs` から実WebSocket接続を使用する。

**現在の最優先は [実ARとの最小WebSocket結合](./real-ar-integration.md)。本書のスクリプトは実ARの代わりに送受信する補助試験であり、実AR接続の起動手順でも、結合合格の証拠でもない。実ARからは通常のServer入口へ直接接続する。**

Webも含めたA-1のテスト用identity・接続試験は [認証とWebSocketの接続境界](./authentication-boundary.md#5-テスト用identityと確認方法) を参照してください。通常entryにはWeb BEの検証関数はまだ接続していません。

## WebSocket接続・双方向通信

通常Worker（8787）を起動し、別processで `npm run test:connection` を実行する。

検証経路:

```text
AR／Hardware → CLIENT_HELLO → DO → CLIENT_HELLO_RESULT・STATE_SYNC
AR／Hardware → STATE_SYNC_REQUESTED → DO → STATE_SYNC
```

このmodeはテスト用HTTP操作APIを呼ばず、ゲームphaseも変更しない。`AR_DEVICE_TOKEN`・`HARDWARE_DEVICE_TOKEN` は必要、`TEST_SIGNAL_ENABLED`・`TEST_SIGNAL_TOKEN` は不要。WebSocket開始時のHTTP Upgrade／101はWebSocketの接続手順に含む。

## A-2の異常系検証

`npm run dev:a1-test` でテスト用Worker（8788）を起動し、別processで `npm run test:a2-signal`。実WebSocketでSchema・バージョン・role・team・sessionの拒否と状態非更新、サイズ超過（64 KiB）・HELLO未送信（10秒）・未認証操作の切断を検証する。サーバーの返信も生成validatorで検証する。接続監視用の新しい信号は使用しない。

ローカルworkerdでは、Alarm起点のCloseフレームは期限時に届く一方、TCP終了・クライアントのcloseイベントまで遅延する挙動を観測した。試験はERRORを15秒以内、closeイベントを追加35秒以内で待つ。HELLO期限を延長したわけではない。本番での切断完了時間は実機結合時にも確認する。

## 信号配信テストの起動

初回だけ、`apps/game-server/.dev.vars.example` を `.dev.vars` としてコピーします。

```powershell
Copy-Item .dev.vars.example .dev.vars
```

Workerを起動します。

```powershell
npm run dev
```

別のターミナルでテストを実行します。

```powershell
npm run test:signal
```

成功すると、次のような結果が表示されます。

```text
PASS: INTERFERENCE_STARTED was received by AR and HARDWARE for signal-test-...
```

## 通信の流れ

1. ARとHardwareが `/ws?sessionId=...` へ接続する。
2. それぞれが `CLIENT_HELLO` を送信する。
3. Workerがtokenを確認し、`CLIENT_HELLO_RESULT` と `STATE_SYNC` を返す。
4. テスト用HTTP endpointへPOSTする。
5. session Durable Objectが状態を`INTERFERENCE`へ進める。
6. `INTERFERENCE_STARTED`を同じsessionのARとHardwareへ配信する。

テスト用endpointは `TEST_SIGNAL_ENABLED=true` と `X-Test-Signal-Token` の一致で有効になります。local専用であることを自動判定する実装ではないため、本番へテスト設定を持ち込まないでください。本番のゲーム進行用endpointではありません。

## Cloudflare上のsecret

Cloudflare上でAR / Hardwareを接続する場合は、tokenをWrangler Secretとして登録します。値は`.dev.vars`と同じものにせず、環境ごとに分けてください。

```powershell
npx wrangler secret put AR_DEVICE_TOKEN
npx wrangler secret put HARDWARE_DEVICE_TOKEN
```

テストendpointを一時的に有効化する場合だけ、次のsecretも登録します。確認後は無効化するか、テスト用Worker環境だけで使用してください。

```powershell
npx wrangler secret put TEST_SIGNAL_ENABLED
npx wrangler secret put TEST_SIGNAL_TOKEN
```
