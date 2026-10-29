# 座標入力のブラウザ結合試験

`apps/web/e2e/coordinates.spec.mjs` は参加者 Web、ローカル workerd、ローカル D1 を接続する。試験用の共有正解 RA 200°・DEC −25°をローカル D1 に投入し、Staff ログインとセッション準備、模擬 AR の表示解禁と QR 発行、参加者登録を経由する。参加者 Web で DEC の符号を間違えた後に修正し、送信フレーム、正誤判定、`TEAM_READY`、画面の確定表示を確認する。AR ネイティブアプリの描画と実機動作はこの試験の対象外。

リポジトリルートで `npm ci` を実行し、Chromium が未導入なら `npm exec --workspace @machikane26/web -- playwright install chromium` を実行する。その後、別々のターミナルで次を起動する。

```sh
cd apps/game-server
npx wrangler d1 migrations apply game-server-db --local --config tests/wrangler.jsonc --persist-to .wrangler/integration-tests
npm run dev:test
```

```sh
NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://localhost:8788/ws npm run dev --workspace @machikane26/web -- --port 3000
```

最後にリポジトリルートで実行する。

```sh
npm run test:coordinates --workspace @machikane26/web
```

412×915 と 393×759 の Chromium で計 2 件が通れば、ブラウザから Server までの座標通信の確認は完了。実機 iPad、Safari、本番 Worker、本番 D1 の合格を意味しない。試験は `--local` の D1 だけを書き換えるため、本番の正解値をログやスクリーンショットに記録しない。
