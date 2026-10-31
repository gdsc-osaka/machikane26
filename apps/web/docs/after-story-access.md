# 後日談の閲覧条件

- 有効な参加者Cookieがあり、そのCookieのsessionがクリア済みで、閲覧期限内の場合だけ読むことができる。
- クリア確定はServerの`gameClearedAt`または`phase=FINISHED`で判定する。停止波演出の開始だけでは許可しない。
- Staffが次枠へ切り替えて旧sessionを終了しても、クリア済み・期限内なら閲覧できる。未クリアの強制終了は許可しない。
- `GET /api/auth/participant/after-story`がD1の参加者登録・最新閲覧期限と、対象sessionのDO状態を照合する。session・teamのquery指定は使わない。
- 本番は統合Workerが`/after-story`配下のHTML・RSC・prefetchをNext.jsより先に検証する。未登録・期限切れはsetupへ、未クリアは自身のゲーム画面へ戻す。認証済みの応答も共有キャッシュへ保存しない。
- Webはページ移動時・30秒ごと・タブ復帰時に再確認し、閲覧中に期限が来たら本文を閉じる。クリア画面の入口も期限後は表示しない。

ローカルのNext.js単体では閲覧確認APIがないため本文は表示しない。実Game Serverを起動し、`NEXT_PUBLIC_GAME_SERVER_WS_URL`を絶対URLで指定すると、既存の開発用rewriteでAPIへ接続できる。画面試験では同APIをスタブできる。本番のHTTP入口での拒否は統合Workerの試験で確認する。

DB migration・Secret・WebSocket messageの追加はない。
