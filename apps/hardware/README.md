# hardware

音・光・センサーなどを制御するハードウェアクライアントの配置先です。C# / C++ を想定し、game-serverとはWebSocketで通信します。

音PC・LEDは会場共通のHardwareHub（`/ws/hardware`）へ接続します。session・teamの切替は機器側で管理しません。

演出の時刻（`effectAt`・`startedAt`・`endsAt`）は、機器のOSの時計ではなく、Serverの時計に合わせた時刻で判断します。`CLIENT_HELLO_RESULT` の後に `TIME_SYNC_REQUEST` を送ってServerとの時計差を測ってください。手順と計算式は [message-catalog 2.7](../../packages/protocol/docs/message-catalog.md) にあります。LEDクライアントも同じ手順で測る必要があります。

- [停止波の接続・テスト手順](./docs/stop-wave-test.md): ローカルServerの起動、HELLO、受信JSON、実機の開始・再接続・終了確認。
- [Server側の実装説明](../game-server/docs/hardware-stop-wave.md)

音源（`.wav`）は実行可能ファイル（`.exe`）と同じ階層に配置します。BGMの `bgm_normal.wav`・`bgm_warning.wav` も同じ場所に置きます。

## 音PC（Machikane26Sound）

- **GitHub Actions によるビルド**: Actions タブの **"Sound app build (manual)"**（手動実行専用）から Windows 向け ZIP を作成できます（非公開リポジトリの実行時間を節約するため、push や PR での自動起動は行いません）。
- **詳細手順**: [Machikane26Sound/README.md](./Machikane26Sound/README.md) を参照してください。
- 実行ファイルと同じ階層の `.env` で設定します（`Machikane26Sound/.env.example` をコピーして作成）。

| 変数 | 内容 |
|---|---|
| `GAME_SERVER_URL` | Hubの接続先（例: `wss://<デプロイ先>/ws/hardware`） |
| `DEVICE_TOKEN` | Server担当から受け取る `HARDWARE_DEVICE_TOKEN` |
| `SOUND_OUTPUT_OFFSET_MS` | 任意。出力デバイスの先（Bluetooth・外部ミキサーなど）で音が遅れる分をms単位で足す。実機でARやLEDとそろえるときの調整用。既定は0 |

- 音はServerが決めた時刻（警告音は `INTERFERENCE_STARTED` の `effectAt`、停止波は `startedAt` / `endsAt`）に鳴らします。受信した瞬間には鳴らしません。過ぎてから受け取ったときは、その時刻からの経過位置から鳴らします。
- 停止波の音は、`startedAt` から `stopwave1.wav` を鳴らして `endsAt` で切り、`endsAt`（ゲームクリアの時刻）から `success.wav` を1回最後まで鳴らします。`success.wav` は `endsAt` では切りません。`endsAt` より前に STOP_WAVE のない `STATE_SYNC` が届いたときは取り消しとして両方止めます。音量は `Program.cs` の `StopWaveIntroVolume`（`stopwave1.wav`、既定100）と `StopWaveSuccessVolume`（`success.wav`、既定25）で別々に変えます。
- 出力デバイスは起動時に1回だけ開き、音源も起動時にメモリへ読み込みます。鳴らすたびにデバイスを開き直さないので、続けて鳴らしても隙間やずれが積み重なりません。
- 再生中も受信を続けます。切断したときは2秒ごとに再接続し、最初の `STATE_SYNC` で停止波の予約・途中状態に合わせます。同じ予約を何度受け取っても、最初から鳴らし直しません。
- 時刻はServerの時計に合わせて判断します。接続（HELLO）直後に `TIME_SYNC_REQUEST` を100ms間隔で8回、その後は30秒ごとに3回送り、PCの時計とServerの差を測ります。差は `Clock: this PC is -120 ms off the Server (±8 ms)` のようにコンソールへ出ます（5ms以上変わったときだけ）。測定が返るまでと、Serverが応答しないときはPCの時計を使います。
- コンソールのログの時刻もServerの時計です。実際に鳴らし始めた時刻（予定との差）を受信ログと一緒に出すので、実機でずれを測るときに使ってください。
- `SOUND_OUTPUT_OFFSET_MS` は時計とは別に、PCから先（スピーカーまで）の遅れを補正します。

### BGM

起動直後から `bgm_normal.wav` をループで流し、演出に合わせて次のように切り替えます。切り替えの時刻も効果音と同じくServerの時計で決め、止めるBGMはその時刻までに0.5秒かけて消します。

| 時刻 | BGM |
|---|---|
| 警告音の開始（`INTERFERENCE_STARTED` の `effectAt`） | `bgm_normal.wav` を止める（警告音の間はBGMなし） |
| 警告音が鳴り終わったとき | `bgm_warning.wav` を頭からループ |
| 全チーム完了（`INTERFERENCE_ALL_TEAMS_COMPLETED` の `effectAt`） | `bgm_normal.wav` に戻す |
| 停止波の終わり（`endsAt`）から `success.wav` が鳴り終わるまで | BGMなし。鳴り終わったら `bgm_normal.wav` に戻す |

- 止めていたBGMは、また流すときに頭から再生します。
- 再接続時は `STATE_SYNC` の `INTERFERENCE_WARNING_LIGHT` で合わせます。警告点灯中なら受信した時点から `bgm_warning.wav`、点灯していなければ `bgm_normal.wav` です（過ぎた警告音は鳴らし直しません）。
- 音量は `Program.cs` の `NormalBgmVolume`・`WarningBgmVolume`（既定30）で変えます。効果音とBGMは足し算で混ぜるので、上げすぎると重なったときに音が割れます。
- BGMファイル（`bgm_normal.wav`・`bgm_warning.wav`）が存在しない、読み取れない、または不正な形式である場合でも、エラーをログ出力した上でBGMなしで起動を継続します（警告音・成功音・停止波などの効果音機能およびWebSocket通信はそのまま正常に動作します）。
