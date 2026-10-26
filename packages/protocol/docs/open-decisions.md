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

- `color` と `pattern` の具体的な選択肢
- Observation履歴をHTTPとWebSocketのどちらで再取得するか
- `OBSERVATION_RECORDED` をStaff Webにも配信するか

現在は `color` と `pattern` を暫定的にstringとしてSchema化しています。

### 2.2 Analysis開始

- Analysis開始条件を「件数」で見るか、「必須pointIdが揃ったこと」で見るか
- 条件未達でもStaffが強制開始できるか
- Analysis開始eventをどのroleへ送るか
- request / result / eventの正式なtype名

### 2.3 wavelength・sensitivity（感度）

- 両方正解後に操作をロックするか
- Participant Webへ「正解・AR確認待ち」をどう表示するか
- request / resultの最終payload

現在の推奨は、両方正解後に更新をロックし、追加更新を `INVALID_STATE` とすることです。

### 2.4 停止波・ゲーム結果

- 停止波演出を何秒間行うか
- `GAME_CLEARED` 時に各teamの `result` をどう確定するか

開始時刻・終了時刻をServerが保存し、終了時刻に `GAME_CLEARED` とする流れは確定しています。

### 2.5 session切り替え

- 新規session作成・一括切替HTTP APIの詳細入力、操作進捗APIの最終形式
- 管理用DO・管理入口・D1割当更新の実装と、timeout・再試行間隔の具体値
- 切替準備後のゲーム開始・終了通知、例外開始の条件

Staffが次sessionを準備し、固定AR4台へ指示するフローは採用済み。割当指示・CONNECTED／READY／FAILED・受理RESULTは[メッセージカタログ](./message-catalog.md)と[Schema](../schemas/device-control.schema.json)へ確定済みとして移した。代替message名で再設計しない。

### 2.6 最終入力座標・AR実機調整

- ARへ表示しParticipant Webへ入力する、本番RA・DECの値（現在の12h／+35°はMock）
- 確定した大謎の正解角度に対する、会場・本番モデルでの結像と許容幅の検証

大謎の目標角度（Yaw 90° → 135° → 210°、Elevation全Step45°）と中謎の正解（590 nm／High）は決定済みです。角度の許容幅は従来のYaw ±15°／Elevation ±12°を維持し、実機検証の完了とは分けて扱います。

## 3. Hardware

- `SUCCESS_SOUND` / `DIM_LIGHT` 以外に追加するeffect typeの一覧
- `SUCCESS_SOUND` / `DIM_LIGHT` 以外のeffectごとのparameters
- 完了通知が必要な演出
- Hardware再起動後にeffectIdを保持する期間
- session非依存Hardwareへ送るEnvelopeのsessionId
- 取り逃した一度限りの演出を再送する必要があるか

実機試験までは、継続中の演出だけを `STATE_SYNC` へ含め、一度限りの演出は自動再実行しない方針です。

## 4. 認証・端末運用

- Staffセッション失効前の警告と再ログインUI
- Participant Access期限切れ後の画面
- QR join codeとParticipant Accessを再発行するStaff UI
- AR / Hardware用device credentialを発行・失効するStaff UI
- production / developmentの実際のドメイン、Cookie、許可Origin

## 5. 通信運用

- ping間隔
- 切断と判定する時間
- 再接続backoffの上限
- WebSocket messageの最大サイズ

これらはCloudflare Workersと実機での接続試験後に確定します。
