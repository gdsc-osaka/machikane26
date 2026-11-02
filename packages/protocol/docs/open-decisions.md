# 未決事項

Status: Open  
対象: PM / 謎制作 / Web / AR / Hardware / Game Server

## 1. この文書の使い方

ここには、実装または運用の前に追加判断が必要な項目だけを置きます。決定した項目はこの文書から削除し、必要に応じて次へ反映します。

- ゲーム進行が変わる: [共通仕様](../../../docs/game-flow.md)
- messageが確定する: [message-catalog.md](./message-catalog.md) とJSON Schema
- 認証・接続方針が変わる: [protocol-design.md](./protocol-design.md)
- 保存方法が変わる: [game-server DB設計](../../../apps/game-server/docs/database-design.md)

過去の検討経緯は残さず、現在決める必要がある内容と現在の推奨だけを記載します。

## 2. ゲーム進行・message

### 2.1 Observation

観測の入力は水平角（`yaw`）だけになり、`color`・`pattern` はなくなりました。角度判定は設定された正解Yawを中心に角度の最短距離（0°と360°を同一視）で±10°（境界含む: 例として正解210°に対し200°・210°・220°は正解、199°・221°は不正解）を許容する仕様で決定済みです。

### 2.2 Analysis開始

- Analysis開始条件を「件数」で見るか、「必須pointIdが揃ったこと」で見るか
- 条件未達でもStaffが強制開始できるか
- Analysis開始eventをどのroleへ送るか
- request / result / eventの正式なtype名

### 2.3 停止波・ゲーム結果

- 初期演出時間15秒・準備猶予5秒（Novaのカウントダウンに合わせる）を採用。実際の演出尺、許容開始差と本番の準備猶予は実機測定後に調整する。
- 演出終了時はreadyに関係なく全teamをCLEAREDにする。クリア画面・後日談も共通とし、readyは座標正解の進捗として維持する。結果の方針は決定済み。

開始時刻・終了時刻をServerが保存し、終了時刻に `GAME_CLEARED` とする流れは確定しています。

演出終了時は`phase=FINISHED`・`gameClearedAt=endsAt`とし、`status=ACTIVE`を維持します。正式session終了はStaffの次枠切替操作へ組み込む後続処理です。詳細は[AR–Server要検討事項のD-2・D-5](../../../docs/ar-server-open-decisions.md)を参照してください。

### 2.4 session切り替え

- 新規session作成・一括切替HTTP APIの詳細入力、操作進捗APIの最終形式
- 管理用DO・管理入口・D1割当更新の実装と、timeout・再試行間隔の具体値
- 新sessionの開始要求`GAME_START_REQUESTED`、HardwareHub配信元更新後に`WAITING / OBSERVATION`から`ACTIVE / OBSERVATION`へ進める順序、開始時に全team READYを要求しない方針は確定済み（[message-catalog 10.1](./message-catalog.md)）。
- 旧sessionの正式終了は次sessionへの切替に含め、現在の配信元だった場合はHubから解除する。

Staffが次sessionを準備し、固定AR4台へ指示するフローは採用済み。割当指示・CONNECTED／READY／FAILED・受理RESULTは[メッセージカタログ](./message-catalog.md)と[Schema](../schemas/device-control.schema.json)へ確定済みとして移した。代替message名で再設計しない。

### 2.5 最終入力座標・AR実機調整

- ARへ表示しParticipant Webへ入力する本番RA・DECの値は、スタッフが安全な設定経路で登録する（Mock値は本番に使用しない）。
- 確定した大謎の正解角度に対する、会場・本番モデルでの結像と許容幅の検証

大謎の目標角度（Yaw 90° → 135° → 210°、Elevation全Step45°）と中謎の正解（590 nm／High）は決定済みです。角度の許容幅は従来のYaw ±15°／Elevation ±12°を維持し、実機検証の完了とは分けて扱います。

## 3. Hardware

- `INTERFERENCE_WARNING_LIGHT` / `DIM_LIGHT` 以外に追加する継続出力のeffect typeとparameters
- 完了通知が必要な演出
- Hardware再起動後にeffectIdを保持する期間
- 取り逃した一度限りの演出を再送する必要があるか

`INTERFERENCE_WARNING_LIGHT`（干渉中のLED警告点灯）と `DIM_LIGHT`（全team完了後の減光）は `STATE_SYNC.activeEffects` で復元します。成功音など一度限りの演出は自動再実行しません。時間制限のある停止波の復元は段階4で定義します。

## 4. 認証・端末運用

- Staffセッション失効前の警告と再ログインUI
- Participant Access期限切れ後の画面
- 参加用QRを発行するStaff Webのボタン（通信は message-catalog 7 で確定。Staff Web 側の画面が未実装）
- 参加者がQRで参加登録した後に、ARのQR表示を消す通知が必要か（いまは `expiresAt` か次のQRで消える）
- ARが再接続したときにQRを自動で出し直すか（いまはServerが生のjoin codeを持たないため、Staffが発行し直す）
- AR / Hardware用device credentialを発行・失効するStaff UI
- production / developmentの実際のドメイン、Cookie、許可Origin

## 5. 通信運用

- ping間隔
- 切断と判定する時間
- 再接続backoffの上限
- WebSocket messageの最大サイズ

これらはCloudflare Workersと実機での接続試験後に確定します。
