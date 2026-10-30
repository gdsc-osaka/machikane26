# Hardware担当向け: 停止波の接続・テスト手順

音PCとLEDがServerの停止波を受信し、同じ時刻に開始・終了できることを確認する手順です。まずローカルServerと模擬クライアントで通信を確認し、同じServerへ実機を接続して音・光を確認します。

対象は `feat/hardware-stopwave-integration` の実装です。mainへのマージ・公開Workerへのデプロイ・音PC側の#57の対応完了を前提にしません。この手順は本番Workerや本番DBを操作しません。

## 1. 接続先と担当

| 項目 | 設定 |
|---|---|
| 同じPCからの接続 | `ws://127.0.0.1:8792/ws/hardware` |
| 別の音PC・LEDからの接続 | `ws://<Serverを動かすPCのLAN IPv4>:8792/ws/hardware` |
| role | `HARDWARE`（大文字） |
| 音PCのclientId例 | `sound-pc-01` |
| LEDのclientId例 | `led-01` |
| このローカル試験専用deviceToken | `local-hardware-token` |
| sessionId / teamId | 接続URLには付けない。HELLOのEnvelopeでは両方 `null` |

Server起動・信号送信はServerを動かすPCで行い、Hardware担当は受信と音・光を確認します。Server側の試験コードがsession作成相当の準備と配信元指定を行うので、機器にsession IDを手入力する必要はありません。

clientIdは音PCとLEDで別にしてください。同じclientIdで2接続すると、前の接続をServerがclose code `4002`で閉じます。下記自動試験が使う `stop-sound-test` 等のIDも実機では使わないでください。

## 2. Serverを起動する

Node.js 22とリポジトリの依存packageが必要です。未導入ならリポジトリルートで `npm.cmd ci` を実行します。以降、Server用ターミナルでリポジトリルートから実行します。

```powershell
cd apps/game-server
node ../../../node_modules/wrangler/bin/wrangler.js d1 migrations apply game-server-db --local --config tests/wrangler.jsonc --persist-to .wrangler/hardware-stopwave-tests
node ../../../node_modules/wrangler/bin/wrangler.js dev --config tests/wrangler.jsonc --port 8792 --persist-to .wrangler/hardware-stopwave-tests --ip 0.0.0.0
```

`Ready on ...:8792` が出るまで待ち、ターミナルを開いたままにします。専用ローカルDBを使い、通常開発用の `.wrangler/integration-tests` とは分けています。`--ip 0.0.0.0` は同じLANの実機から接続するための指定です。通信できない場合は、Server PCのIPv4、同じLANへの接続、ポート8792に対するWindowsファイアウォールの許可を確認してください。

まず実機なしで、別ターミナルから通信の自動試験を実行します。

```powershell
cd apps/game-server
node tests/hardware-stop-wave-integration.mjs
```

終了まで約17秒以上かかります。次のログが出れば、模擬音PC・模擬LEDの通信試験は成功です。

```text
Stop wave reserved: startedAt=..., endsAt=...
Hardware stop-wave integration passed: sound/LED, common times, reconnect, replay, expiry and game clear
```

実機の音・光はこの自動判定には含まれません。続けて下記を確認します。

## 3. 実機のHELLOと初回同期

機器は接続直後に、次のような**完全なEnvelope**を送ります。`requestId` は毎回新しいUUID、`timestamp` は送信時のUTC時刻へ置き換えます。`type` と `payload` だけでは受理されません。ローカルのHELLO期限は10秒です。

```json
{
  "protocolVersion": "0.1",
  "type": "CLIENT_HELLO",
  "requestId": "efefec3d-67b5-49d7-b893-90505c7558ec",
  "sessionId": null,
  "teamId": null,
  "timestamp": "2026-10-30T00:00:00.000Z",
  "payload": {
    "role": "HARDWARE",
    "clientId": "sound-pc-01",
    "clientVersion": "0.1.0",
    "deviceToken": "local-hardware-token"
  }
}
```

正常なら `CLIENT_HELLO_RESULT` の `accepted: true` に続いて `STATE_SYNC` が届きます。接続時点で演出がなければ `payload.activeEffects` は空配列です。再接続時もHELLOからやり直し、初回STATE_SYNCを受け取って現在状態へ合わせます。

受信JSONの `payload` はオブジェクト、`stateVersion` は数値、session/teamはnullの場合があります。全fieldを文字列として読む実装は使わず、WebSocketの分割受信も1つのmessageへ組み立ててからJSONとして解釈してください。HELLO_RESULT・STATE_SYNC・ERRORを効果音のevent名としてenum変換しないでください。

## 4. 停止波を送って音・光を確認する

実機を上記のServerへ接続したまま、Server PCで同じ自動試験をもう一度実行します。

```powershell
node tests/hardware-stop-wave-integration.mjs
```

Hubにつながっている実機にも、模擬クライアントと同じ停止波が届きます。試験用session・配信元の指定とStaffからの停止波要求はスクリプトが行います。別の試験と同時実行せず、1回ずつ終了を待ってください。毎回新しいsessionを使います。

受信eventの例です。`sessionId` は実行ごとの試験IDになり、機器側で事前に設定する値ではありません。

```json
{
  "protocolVersion": "0.1",
  "type": "STOP_WAVE_EFFECT_STARTED",
  "sessionId": "hardware-stop-example",
  "teamId": null,
  "timestamp": "2026-10-30T00:00:00.000Z",
  "stateVersion": 2,
  "payload": {
    "started": true,
    "startedAt": "2026-10-30T00:00:02.000Z",
    "endsAt": "2026-10-30T00:00:17.000Z"
  }
}
```

初期設定は要求から2秒後に開始、そこから15秒で終了です。機器は固定の2秒・15秒を独自計算せず、必ず受け取った `startedAt / endsAt` を使います。端末時計の自動時刻同期を有効にし、ログの受信時刻・開始時刻・終了時刻と実際の音・光を確認します。

`FINAL_TRANSMISSION_STARTED` はHardwareへ送られません。このeventや `GAME_CLEARED` を再生開始・停止の条件にせず、停止波の共通時刻を使います。

## 5. 再接続時に受け取る状態

開始前・演出中に再接続すると、次のような完全snapshotが届きます。

```json
{
  "protocolVersion": "0.1",
  "type": "STATE_SYNC",
  "sessionId": null,
  "teamId": null,
  "timestamp": "2026-10-30T00:00:07.000Z",
  "stateVersion": 3,
  "payload": {
    "role": "HARDWARE",
    "activeEffects": [
      {
        "effectType": "STOP_WAVE",
        "startedAt": "2026-10-30T00:00:02.000Z",
        "endsAt": "2026-10-30T00:00:17.000Z"
      }
    ]
  }
}
```

| 端末現在時刻 | 期待する動作 |
|---|---|
| startedAtより前 | 予約して待機。受信した瞬間には再生しない |
| startedAt以上、endsAtより前 | 同じ終了時刻へ合流。音はstartedAtからの経過位置から再開、LEDは該当する途中状態を復元 |
| endsAt以上 | 再生を始めない。音・光を通常状態へ戻す |

開始前のsnapshotには、直前の `INTERFERENCE_WARNING_LIGHT` または `DIM_LIGHT` とSTOP_WAVE予約が一緒に入る場合があります。直前の点灯はstartedAtまで維持し、停止波開始時に置き換えます。この自動試験では警告・減光を発生させないため、通常はSTOP_WAVEだけです。

終了時には、接続中の機器へ `activeEffects: []` のSTATE_SYNCが届きます。終了後の再接続も空配列です。空配列は予約も含めて解除する完全な通常状態であり、「更新なし」ではありません。機器側もendsAtで終了し、Server通知の到着だけに依存しないでください。

eventとsnapshotで同じ時刻が届いても、再生し直したり終了時刻を延長したりしません。同じ予約はまとめて扱い、古いHubのstateVersionを適用しません。Hubの番号をWeb/ARのGameStateの番号と比較しないでください。

## 6. 実機の確認項目

各ケースで手順4のスクリプトを新しく実行します。自動試験の模擬接続とは別に、自分の実機だけを切断・再接続してください。

| ケース | 実機での合格条件 |
|---|---|
| 音PCとLEDを接続したまま実行 | 同じstartedAtで開始し、同じendsAtで終了する |
| 開始前に切断し、開始前に再接続 | 元の開始時刻を予約する。2秒の猶予は短いため切断操作を事前に準備する |
| 演出中に切断し、数秒後に再接続 | 受信時点の経過位置へ復元し、最初から15秒をやり直さない |
| 終了後に再接続 | 再生せず通常状態になる |
| eventとsnapshotを両方受信 | 音の二重再生・LEDの再スタートが起きない |
| 実機が切断したままendsAtを過ぎる | 手元の予約時刻で出力を終了する |

記録するものは、機種・clientId・受信したstartedAt/endsAt・実際の開始/終了時刻・再接続時の経過位置・音/光の結果です。deviceTokenを記録に含めないでください。機器間の許容開始差や終了後のLED明るさは実機確認で担当者と決定します。

## 7. うまく動かないとき

| 症状 | 確認すること |
|---|---|
| HTTP 400で接続できない | `/ws/hardware`か。URLにsessionId/teamIdを付けていないか |
| UNAUTHENTICATED / close 1008 | roleの綴り、完全なHELLO、10秒以内の送信、ローカルtokenを確認 |
| close 4002で切れる | 他端末や試験のclientIdと重複していないか |
| 接続・同期は成功するが停止波が来ない | このブランチのServerで手順4を実行したか。接続だけでは配信元sessionは自動選択されない |
| スクリプトがsourceのaccepted判定で止まる | 前回異常終了で配信元が残っている可能性がある。Server担当にローカルHubの配信元解除を依頼してから再実行する |
| STOP_WAVEは届くが音・光が出ない | 機器側の時刻比較・音源パス・再生デバイス・LED出力処理を確認 |
| 再接続すると最初から鳴る | STATE_SYNCを再生トリガーにせず、元のstartedAtからの経過位置で復元する |

試験後は音PC・LEDの出力を通常状態に戻し、ServerのターミナルをCtrl+Cで停止します。スクリプトは正常終了時にHubの配信元を解除します。

公開環境では `wss://<デプロイ先>/ws/hardware` とServer担当から受け取る `HARDWARE_DEVICE_TOKEN` を使います。ただし今回のtest専用HTTP入口は公開Workerにはありません。公開環境での試験には、このブランチのデプロイと、ゲーム開始・終了からHubの配信元を選択・解除する別途の結合が必要です。ローカルの試験手順をそのまま本番URLへ向けないでください。
