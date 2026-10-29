# 参照版と契約差分

参照SHAと移植元POCのファイル別SHA256は [INPUTS.json](INPUTS.json)。全体repoのServerコード・共通Schemaはこの改修で変更していない。未マージPRをそのまま全部取り込んでいない。

| 参照 | 採用・照合したもの | 扱い |
|---|---|---|
| main `6e096d3df9f0665ead4ec84ce447f6145dbc762b` | game-flow / message-catalog / Schema / iOS本体 | ゲーム正解はBLUE90→RED135→PURPLE210、全仰角45、Yaw±15/Elev±12。マーカーローカル。 |
| #17 `e28c8eaea059b3a9e7850c9cdb8aed769af3e44b` | 本番角度の由来 | マージ済み。 |
| #31 `15ce6ca1f20872a9273d2f400fa84a50aa490c41` | 採用演出・素材 | マージ済み。原版を保持し、新しいproduction参考を別配置。 |
| #32 `3ca543178835c583ad3500b8062be54e47c50dce` | 差分範囲を照合 | 実際はAndroid AR拡張。iOS最新本体と誤認して移植しない。 |
| #29 `dbc4a898bdb35cd83f1dbb2e815ca31695805cdc` | Staff救済・TEAM_RESET | brief記載SHAから更新されていた。契約差分を読み取り採用。旧文書/生成型のsync表記はmainのsensitivityを上書きしない。 |
| #33 `24bb67228c7a1dfb55242d61dfc3a415c37336a5` | 実機POCで使ったServer/運用処理 | 停止波・GAME_CLEARED公開済みの根拠にはしない。 |
| #34 `186cdcf2ba587b467b500ddde48ea4e9b75d2cb6` | 参加QR発行 | joinUrlをそのままQR化。期限・対象team・一時表示。再発行時はgameplay stateVersionが同じでも新issueRequestIdへ置換する。 |
| #26 `ce9292136856efade08e3c3f30b9d3e2d49f590b` | Participant接続仕様 | ARがWebのGAME_CLEAREDを独自購読する変更はしない。 |

## 通信状態・演出の責務

- `ServerConnectionService` / `ConnectionStateMachine`：認証、接続世代、再接続、同期、wire validation。既存POCから移植。
- `ARCommunicationState`：Serverフラグ、割当、保留request、受理待ち、QR、reset世代。UIやAR認識を持たない。
- `ProductionSession`：実測SCANの判定結果と演出の開始/完了を接続。通常UIからdebug Step送りは呼ばない。
- `GameState` + ARCoordinator：旧Mock応答を切り離した追跡専用clientを使う。現物の角度・姿勢・投影中心を公開する。

`INTERFERENCE_CLEARED`では除去を開始し、表示側の完了コールバックが同じsession/team/世代・前景・可視状態であることを確認してから `INTERFERENCE_REMOVAL_PRESENTED` を送る。設定画面や背景で見えていない演出のタイマーを完了扱いにしない。

Step1/2はローカルのみ。Step3は同じ論理requestIdでpending/reconnectを扱う。Server受理前に座標を出さない。Staffの新しい指示IDによる指定は元POCどおり受理する（2026-10-26ユーザー確認済み）。同一IDの重複では進んだStepを戻さない。これを旧Mock state machineの単調進行方針と混同しない。

TEAM_RESETはsessionスコープ・payloadの対象teamを照合し、旧途中Step/QR/pending/演出世代を破棄して再同期。ゲームphaseをローカルで巻き戻さない。通常の古いsnapshot拒否を全体的に解除せず、検証済みresetの接続世代に限って置換snapshotを一度許す。

QRはSTATE_SYNCへ保存されない。一度受けた同じ割当内での再同期で、受信済みQRを再生成することはない。期限切れは非表示、割当変更/resetで破棄。URL/codeは通常ログへ出さない。スキャン後の自動消去という未定義通知を追加していない。

## まだ確定していないもの

1. 新マーカーの印刷実幅と床の基準軸。設定画面で実測値を入力する。
2. 本番RA/DECの確定値。Mock12h/+35°を採用しない。
3. 未マージのQR/resetと、停止波/最終送信処理が実際に公開されたServer版。PRのコードがあることとデプロイ済みを分ける。
4. #29/#34が同じカタログ節へ追加している文書衝突の共通契約側での統合。AR改修で片方を消していない。
5. 実機通信POCの正確な試験SHA・機種等。報告済みの成功範囲はHELLO/同期/干渉除去/大謎受理/復旧で、本番演出や停止波の全通し合格ではない。
