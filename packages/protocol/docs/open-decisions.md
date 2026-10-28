# 未決事項

Status: Open  
対象: PM / 謎制作 / Web / AR / Hardware / Game Server

## 1. この文書の使い方

ここには、実装または運用の前に追加判断が必要な項目だけを置きます。決定した項目はこの文書から削除し、必要に応じて次へ反映します。

- ゲーム進行が変わる: [game-flow.md](./game-flow.md)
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

- 初期演出時間15秒・試験用準備猶予2秒を採用。実際の演出尺、許容開始差と本番の準備猶予は実機測定後に調整する。
- 演出終了時はreadyに関係なく全teamをCLEAREDにする。クリア画面・後日談も共通とし、readyは座標正解の進捗として維持する。結果の方針は決定済み。

開始時刻・終了時刻をServerが保存し、終了時刻に `GAME_CLEARED` とする流れは確定しています。

演出終了時は`phase=FINISHED`・`gameClearedAt=endsAt`とし、`status=ACTIVE`を維持します。正式session終了はStaffの次枠切替操作へ組み込む後続処理です。詳細は[AR–Server要検討事項のD-2・D-5](../../../docs/ar-server-open-decisions.md)を参照してください。

### 2.5 session切り替え

- 次sessionをStaffが明示するか、Serverが自動選択するか
- AR割り当てを切り替えrequestに含めるか、Staff画面で事前設定するか
- `SESSION_SWITCH_REQUESTED`、result、`SESSION_FINISHED`、`SESSION_ASSIGNED` の最終payload

現在の推奨は、次sessionをStaffが明示し、AR割り当てをStaff画面で事前設定することです。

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
