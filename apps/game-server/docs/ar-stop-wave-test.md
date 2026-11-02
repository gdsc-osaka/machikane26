# ARとServerの最終送信・停止波テスト

Server担当が統合Workerをデプロイし、AR担当が新しいsessionの`prepare`から操作する手順です。Staff画面・Staffログインは使いません。新しいSecretは不要です。

## 接続設定と準備

- 対象Worker: `machikane26`
- 公開URL: `https://machi26.gdgoc-osaka.jp`
- 今回のsession ID: `ar-integration-20261028-run-01`（ルート`wrangler.jsonc`の通常変数）
- team ID: `A`
- AR端末の認証: 既存の`AR_DEVICE_TOKEN`を`CLIENT_HELLO.payload.deviceToken`に使用
- 操作担当の認証: 既存の`AR_INTEGRATION_OPERATOR_TOKEN`をCLIに使用。今回はAR担当が`prepare`から行うため、Server担当から安全な経路で別途受け取る。ARアプリには組み込まず、URL・Git・チャットの公開ログに書かない

この手順を実行するPCに、変更後のリポジトリとNode.js 22を用意します。PowerShellでリポジトリルートから次を実行します。token入力は非表示で、クリップボードは使いません。

```powershell
$env:AR_INTEGRATION_BASE_URL = "https://machi26.gdgoc-osaka.jp"
$env:AR_INTEGRATION_SESSION_ID = "ar-integration-20261028-run-01"
$env:AR_INTEGRATION_OPERATOR_TOKEN = [System.Net.NetworkCredential]::new("", (Read-Host "既存のoperator token" -AsSecureString)).Password

npm.cmd run ops:ar-integration --workspace machikane26-game-server -- prepare
```

成功すると`ok: true`、`ACTIVE / ANALYSIS`とA〜Dの初期状態が返ります。DOをDashboardで手作業で作成する必要はありません。デプロイしただけでは`prepare`は実行されません。

進行済みsessionを`prepare`で巻き戻すことはできません。別の試験を最初から行う場合は、Server担当がWorkerの`AR_INTEGRATION_SESSION_ID`を未使用のIDに変更し、CLIとARの接続先も揃えます。

ARは次のURLへ接続し、従来どおりHELLO・初回STATE_SYNCを確認します。

```text
wss://machi26.gdgoc-osaka.jp/ws?sessionId=ar-integration-20261028-run-01&teamId=A
```

## テストする順番

1. CLIで干渉を開始します。

   ```powershell
   npm.cmd run ops:ar-integration --workspace machikane26-game-server -- start
   ```

   ARが`INTERFERENCE_STARTED`を受信し、ノイズを表示することを確認します。

2. CLIでteam Aの中謎をクリアします。

   ```powershell
   npm.cmd run ops:ar-integration --workspace machikane26-game-server -- clear A
   ```

   ARが`INTERFERENCE_CLEARED`を受信してノイズを除去し、表示完了後に`INTERFERENCE_REMOVAL_PRESENTED`を送ります。正常RESULTとSTATE_SYNCで`finalPuzzleUnlocked: true`を確認します。

3. ARで大謎のStep 3まで進め、`FINAL_PUZZLE_COMPLETED`の正常RESULTと、STATE_SYNCの`coordinatesRevealed: true`を確認します。

4. CLIで最終送信へ移行します。

   ```powershell
   npm.cmd run ops:ar-integration --workspace machikane26-game-server -- final
   ```

   ARが`FINAL_TRANSMISSION_STARTED`を受信し、`phase: FINAL_TRANSMISSION`へ移ることを確認します。この操作だけでは停止波演出を開始しません。

5. CLIで停止波を開始します。

   ```powershell
   npm.cmd run ops:ar-integration --workspace machikane26-game-server -- stop-wave
   ```

   返信の`stopWave.startedAt`／`endsAt`と、ARが受信する`STOP_WAVE_EFFECT_STARTED`の同じ時刻を確認します。初期設定は準備猶予7秒、演出15秒です。ARは受信直後ではなく`startedAt`に開始し、`endsAt`で終了します。CLIを再操作しても開始・終了時刻は変わりません。

6. 開始前・演出中・終了後にARを再接続して、STATE_SYNCから同じ時刻を復元できることを確認します。演出中は経過位置へ復帰し、終了後は演出を再生し直しません。終了後のSTATE_SYNCは`phase: FINISHED`、`gameClearedAt: endsAt`です。

`GAME_CLEARED`はParticipant Web／Staff Webへの通知です。ARは同名eventを待たず、`endsAt`とSTATE_SYNCで終了を扱います。正式なsession終了・次session切替は今回の試験範囲に含めません。

順序が不正な操作はHTTP 409になります（例: `final`より前の`stop-wave`）。token不一致は401、設定したsession以外は404です。

試験後はCLIのtokenを削除します。端末接続用tokenとoperator tokenは異なる値です。

```powershell
Remove-Item Env:AR_INTEGRATION_OPERATOR_TOKEN -ErrorAction SilentlyContinue
```
