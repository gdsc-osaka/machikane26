# 参加者Webの停止波演出

- E37 v7 の `web-aim-launch`（15秒・無音）を `public/stop-wave/` から読み込みます。素材は `apps/ar-ios/docs/web-handoff-20261027/E37-StopWave-Web-v7.zip` の配布版で、画像と manifest は相対位置を変えないでください。
- `STOP_WAVE_EFFECT_STARTED` は予約通知です。`startedAt` まで待ち、端末の現在時刻との差で途中復帰します。`endsAt` までに映像の15秒が終わったら最終フレームを保持し、サーバー側の時間が短ければその時点で描画を止めます。映像を引き伸ばしません。
- `GAME_CLEARED` または終了済み snapshot が届くまで、停止波送信画面に留まります。参加者のスワイプはローカルの反応であり、サーバーに発射を要求したりクリアを確定したりしません。
- 読込に失敗した場合は再読み込みまたはスタッフへの連絡を案内します。描画は切断中も時刻基準で進みますが、接続ダイアログを最前面に出します。再接続後の描画は最新の snapshot に従います。設定で動きを減らす場合は代表フレームを表示します。
- 開始時刻・終了時刻の永続化、配信と `GAME_CLEARED` を扱うサーバー実装は PR #45 で main に統合済みです。`stopWaveEffectStartedAt` / `stopWaveEffectEndsAt` と終了時の `GAME_CLEARED` に従います。参加者入れ替えによる `sessionStatus=FINISHED` は、ゲームクリアとは別の終了画面として扱います。Web、AR、Hardwareの複数実機での同期検証は未完了です。ローカルMockの成功は実Server結合の成功ではありません。
- iOS Safari・Android Chromeの実機FPSと、短い白フラッシュの見え方、通信断・再接続、素材の読み込み失敗時を会場ネットワークで確認してください。
