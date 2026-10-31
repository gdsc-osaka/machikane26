# 停止波のHardware連携

#51の共有HardwareHubへ、#45の停止波を接続する。#45本来の変更はmainの`482b9c1`で復元済み。このブランチのmainとの差分はHardware連携だけを含む。音PC側の#57やLEDのクライアント実装・実機確認は別作業。

## 動作

- Staffの停止波要求でGameStateが確定した `startedAt / endsAt` を、そのままHubへ中継する。Web・ARと機器で同じ時刻を使う。
- 中継通知を進行状態と同じStorage transactionでoutboxへ保存する。Hubの一時障害でもゲーム進行を巻き戻さず、元のendsAtまで再試行する。成功音等の10秒TTLと区別する。
- Hubは現在の配信元sessionだけを受理し、deliveryIdで重複排除する。GameStateの旧Hardware接続へは停止波を直接配信せず、`/ws/hardware`を使用する。
- Hubは停止波の予約を永続化する。開始前は直前の点灯とSTOP_WAVE予約、演出中はSTOP_WAVE、終了後は空の完全snapshotを返す。
- HubのAlarmはHELLO期限・停止波開始・停止波終了を併せて扱う。再起動後も同期要求から期限を復元し、遅れたAlarmでも元の時刻で状態を判定する。
- 配信元の切替・解除で予約と出力を空に戻す。ゲームクリアはGameStateの既存Alarmが元のendsAtで確定する。

## 機器側の対応

Hardware担当が実機で確認する際は[停止波の接続・テスト手順](../../hardware/docs/stop-wave-test.md)を参照する。

通信の正本は[メッセージカタログ](../../../packages/protocol/docs/message-catalog.md)。音PC・LEDは同じSTATE_SYNCを受け、不要な出力を省略できる。

1. `/ws/hardware`へsession/teamなしで接続し、完全なEnvelopeと `role: HARDWARE` で認証する。
2. event・snapshotのSTOP_WAVEを同じタイムラインへ適用する。受信時刻を開始時刻にしない。
3. 開始前は待機、演出中は経過位置から復元、終了後は再生・出力を開始しない。二重通知で再生し直さない。
4. 空snapshotは音・光・予約を通常状態へ戻す。小さいHub stateVersionは無視する。

本番の音・光の具体的な出力、端末時計差、音源シーク、終了後の明るさは実機で受け入れ確認する。

## 検証

単体試験は `npm test`。Hubの開始前・演出中・終了後の復元、二機器への同時刻配信、重複排除、期限切れ、配信元変更、HELLOとのAlarm共有、10秒を超えるoutbox再試行を確認する。

実Worker試験は専用のローカルDBで実行する。

```powershell
npx.cmd wrangler d1 migrations apply game-server-db --local --config tests/wrangler.jsonc --persist-to .wrangler/hardware-stopwave-tests
npx.cmd wrangler dev --local --config tests/wrangler.jsonc --port 8792 --persist-to .wrangler/hardware-stopwave-tests
# 別ターミナル、同じapps/game-serverから実行
node tests/hardware-stop-wave-integration.mjs
```

音PC・LEDを模した2本のWebSocketへ同じ時刻が届き、再接続・要求再送でも時刻が変わらず、終了時に両方の出力が解除されることを確認する。実機試験ではない。配信元を選ぶtest専用入口は本番Workerに含まれない。

## 本番フローへの接続

mainのゲーム開始・旧session終了処理を取り込み済み。`GAME_START_REQUESTED`による開始時にHubの有効配信元を選択し、session切替で旧sessionを正式終了するときに解除する。この停止波中継と同じ本番フローで使用できる。公開環境での確認にはこの変更のデプロイと、機器側の受信・時刻同期・音や光の出力への対応が必要。
