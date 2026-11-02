# 後日談の閲覧条件

後日談（`/after-story` 以下）は、URLを知っている人なら誰でも読める公開ページとする。

- 参加者Cookie・クリア済みかどうかは確認しない。プライベートブラウズ／シークレットモードで参加した人がブラウザを閉じてCookieを失っても、URLを保存・共有しておけば会場の外から読める。
- 閲覧期限（2026年12月31日末、`2027-01-01T00:00:00+09:00`）だけは残す。期限は固定値で、Webは `features/participant/after-story-deadline.ts` の `AFTER_STORY_PUBLIC_UNTIL`、統合WorkerはGame Serverの `AFTER_STORY_AVAILABLE_UNTIL` を使う（両者が同じ時刻であることを `cloudflare/tests/router.test.cjs` で確認する）。
- 本番は統合Workerが`/after-story`配下のHTML・RSC・prefetchをNext.jsより先に受け、期限後は `410`（「後日談の閲覧期限が終了しました」）を返す。期限内の応答にも `Cache-Control: no-store` を付け、期限後に共有キャッシュから配信されないようにする。
- Webは `AfterStoryDeadlineGate` が期限を見て、開いたまま期限が来たら本文を閉じる（タブ復帰時にも確認）。
- 検索エンジンには載せない。layoutの metadata で `robots: { index: false, follow: false }`、統合Workerで `X-Robots-Tag: noindex, nofollow` を付ける。
- 入口はクリア画面の「後日談を読む」ボタン（全teamのクリア確定後・期限内のみ表示）。ボタンの下に「URLを保存・共有すれば、あとからでも読めます」と案内する。ページ自体はクリア前でも、URLを直接開けば読める（ネタバレ防止は入口を出す時機で行う）。

以前あったCookie認証の閲覧確認API（`GET /api/auth/participant/after-story`）は廃止した。ローカルのNext.js単体でも本文を表示できる。

DB migration・Secret・WebSocket messageの追加はない。
