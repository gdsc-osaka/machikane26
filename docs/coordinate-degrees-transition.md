# 座標の度数形式への移行

`COORDINATES_SUBMITTED` は RA 0〜359°、DEC −90〜90° の整数を送る。参加者 Web の入力と AR の表示も同じ単位にする。Server は正誤だけを返し、正解値を公開クライアントやログに出さない。

マイグレーション `0004_coordinate_degrees.sql` は旧 `team_puzzle_configs` の値を推測変換せず、`legacy` として残す。`0006_create_shared_game_puzzle_configs.sql` は全セッション・全チーム共通の `game_puzzle_configs` を作るが、旧値から自動投入しない。現在の判定は共有設定の `id = 1` だけを読む。旧テーブルは参照せず、共有設定がない場合はセッション準備を拒否する。

新しい回を始める前に、運営が本番用の正解座標と AR が表示する固定座標の一致を確認し、Server 側の共有設定を登録する。Staff の `POST /api/admin/sessions` は `requestId` のみを受け取り、チーム別の正解値を受け取らない。設定を変更する Staff Web フォームはない。既存の回を途中で新しい単位へ切り替えず、運用中の回を終えてから新しい回を準備する。

本番適用時は D1 のバックアップと対象環境を確認し、マイグレーションと共有設定の登録後に Web・Server・AR の座標形式を結合確認する。ローカルの負の DEC ブラウザ結合試験は [実行手順](../apps/web/docs/coordinate-integration-test.md) を参照する。
