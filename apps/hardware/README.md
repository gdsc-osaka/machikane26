# hardware

音・光・センサーなどを制御するハードウェアクライアントの配置先です。C# / C++ を想定し、game-serverとはWebSocketで通信します。

音PC・LEDは会場共通のHardwareHub（`/ws/hardware`）へ接続します。session・teamの切替は機器側で管理しません。

- [停止波の接続・テスト手順](./docs/stop-wave-test.md): ローカルServerの起動、HELLO、受信JSON、実機の開始・再接続・終了確認。
- [Server側の実装説明](../game-server/docs/hardware-stop-wave.md)

音源（`.wav`）は実行可能ファイル（`.exe`）と同じ階層に配置します。

## 音PC（Machikane26Sound）

実行ファイルと同じ階層の `.env` で設定します。

| 変数 | 内容 |
|---|---|
| `GAME_SERVER_URL` | Hubの接続先（例: `wss://<デプロイ先>/ws/hardware`） |
| `DEVICE_TOKEN` | Server担当から受け取る `HARDWARE_DEVICE_TOKEN` |
| `SOUND_OUTPUT_OFFSET_MS` | 任意。出力デバイスの先（Bluetooth・外部ミキサーなど）で音が遅れる分をms単位で足す。実機でARやLEDとそろえるときの調整用。既定は0 |

- 音はServerが決めた時刻（警告音は `INTERFERENCE_STARTED` の `effectAt`、停止波は `startedAt` / `endsAt`）に鳴らします。受信した瞬間には鳴らしません。過ぎてから受け取ったときは、その時刻からの経過位置から鳴らします。
- 出力デバイスは起動時に1回だけ開き、音源も起動時にメモリへ読み込みます。鳴らすたびにデバイスを開き直さないので、続けて鳴らしても隙間やずれが積み重なりません。
- 再生中も受信を続けます。切断したときは2秒ごとに再接続し、最初の `STATE_SYNC` で停止波の予約・途中状態に合わせます。同じ予約を何度受け取っても、最初から鳴らし直しません。
- 実際に鳴らし始めた時刻（予定との差）を、受信ログと一緒にコンソールへ出します。実機でずれを測るときに使ってください。
