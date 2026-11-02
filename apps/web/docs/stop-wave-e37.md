# 参加者Webの停止波演出

Nova上映画面への共通素材の接続は [Nova上映画面の停止波](nova-stop-wave.md) を参照。参加者向けは縦長、Novaは横長fixtureを使い分ける。どちらも素材を複製せず `public/stop-wave/` を読む。

- E37 v7 の `web-aim-launch`（15秒・無音）を `public/stop-wave/` から読み込みます。素材は `apps/ar-ios/docs/web-handoff-20261027/E37-StopWave-Web-v7.zip` の配布版で、画像と manifest は相対位置を変えないでください。
- `STOP_WAVE_EFFECT_STARTED` は予約通知です。`startedAt` まで待ち、端末の現在時刻との差で途中復帰します。`endsAt` までに映像の15秒が終わったら最終フレームを保持し、サーバー側の時間が短ければその時点で描画を止めます。映像を引き伸ばしません。
- `GAME_CLEARED` または終了済み snapshot が届くまで、停止波送信画面に留まります。参加者のスワイプはローカルの反応であり、サーバーに発射を要求したりクリアを確定したりしません。
- 読込に失敗した場合は再読み込みまたはスタッフへの連絡を案内します。描画は切断中も時刻基準で進みますが、接続ダイアログを最前面に出します。再接続後の描画は最新の snapshot に従います。設定で動きを減らす場合は代表フレームを表示します。
- 開始時刻・終了時刻の永続化、配信と `GAME_CLEARED` を扱うサーバー実装は PR #45 で main に統合済みです。`stopWaveEffectStartedAt` / `stopWaveEffectEndsAt` と終了時の `GAME_CLEARED` に従います。参加者入れ替えによる `sessionStatus=FINISHED` は、ゲームクリアとは別の終了画面として扱います。Web、AR、Hardwareの複数実機での同期検証は未完了です。ローカルMockの成功は実Server結合の成功ではありません。
- iOS Safari・Android Chromeの実機FPSと、短い白フラッシュの見え方、通信断・再接続、素材の読み込み失敗時を会場ネットワークで確認してください。

## モックなしのServer結合試験

リポジトリルートで依存関係を導入した後、次を実行します。独立したローカルworkerd・D1・Next.jsを自動で起動し、終了時に起動したプロセスを停止します。既存のサーバーを先に起動する必要はありません。

```powershell
npm ci
# PlaywrightのChromiumが未導入の場合のみ
npm exec --workspace @machikane26/web -- playwright install chromium
node apps/web/e2e/stop-wave.integration.mjs
```

導入済みのEdgeで確認する場合は、実行前に以下を設定します。

```powershell
$env:E37_BROWSER_EXECUTABLE = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node apps/web/e2e/stop-wave.integration.mjs
```

本番用の `apps/game-server/src/index.ts` を入口に、実際のD1認証・WebSocket・Durable Objects・終了Alarmを使います。`MockParticipantClient`、状態を注入する `/_test` API、固定Cookieは使いません。序盤の進行準備には独立sessionに限定した既存operator API、最終送信と停止波の発火には実際のStaff WebSocket要求を使います。参加者はローカルの一回限りの参加コードを実際のHTTP handlerでCookieに交換します。

本番公開Workerへのデプロイ・接続は行いません。保存先はWindowsのSQLiteパス長制限を避けるため、一時フォルダー内の新規 `e37-*` ディレクトリです。試験専用の認証情報・DBだけを作り、本番のSecretや既存sessionを読み書きしません。トレース・動画・参加コード・Cookieは出力しません。

### 2026-10-30の確認結果

Web/Serverのコード `1defb7c`（main `d21266c4` を統合済み）を、WindowsのEdge、412×915／393×759の2画面で接続して成功しました。

- Staffの停止波要求に対し、Serverが `startedAt=2026-10-30T10:59:47.778Z`、`endsAt=2026-10-30T11:00:02.778Z` を予約。両参加者が同じ時刻を受信し、開始前は待機して描画しませんでした。演出中にクリア画面へ早送りしないことも確認しました。
- 再度要求しても開始・終了時刻が変わりませんでした。
- 演出中に片方のページとWebSocketを閉じ、同じCookieで開き直すと、実際の `STATE_SYNC` が同じ開始・終了時刻を返し、冒頭ではなく `sustained-thin-beam-and-tapered-tail-exit` の途中へ復帰しました。
- Serverの終了Alarmから `GAME_CLEARED.clearedAt=endsAt` が配信され、両画面がクリア画面へ遷移しました。
- 終了後に開き直すと `phase=FINISHED`、`gameClearedAt=endsAt` のsnapshotから直接クリアへ復元し、演出は再生しませんでした。ブラウザーのJavaScript例外はありませんでした。

これは本物のServer実装をローカルworkerdで動かした結合確認です。本番公開Worker、会場回線、スマートフォン／iPad実機、Hardwareとの同期の合格を意味しません。
