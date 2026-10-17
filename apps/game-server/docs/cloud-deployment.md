# Game Serverの公開・運用（Server担当向け）

更新日: 2026-10-17

AR担当へ渡す文書は [最小WebSocket接続ガイド](./real-ar-integration.md)。この文書はServerのマージ・再公開・Secret管理を行う担当向け。

## 公開状況

以下は2026-10-17の作業時点の確認記録。マージ後のソースと公開版が自動的に一致するとは限らないため、変更を公開したら記録を更新する。

| 項目 | 確認値 |
|---|---|
| Worker | `machikane26-game-server`（試験用と本番用を分けない） |
| URL | `https://machikane26-game-server.gdsc-osaka.workers.dev` |
| Cloudflare Version ID | `038ecdd7-bd65-4106-a5c5-05148db04715` |
| 公開ソース | `e7dc041` ＋ Cloudflare公開・Worker統一の未コミット変更。引き渡し時に確定commitを追記する |
| Schema | 上記ブランチの `packages/protocol/schemas/`。PR #19の座標契約変更は未適用 |
| 検証 | NodeでHELLO・初回STATE_SYNC・再同期成功。実ARは未確認 |
| 公開時の制限 | `APP_ENV=production`、`TEST_SIGNAL_ENABLED=false`、AR Secretのみ設定。Hardware token・Web本番認証は未接続 |
| D1 | 既存 `game-server-db` をbinding。情報確認時tableは0件。SQL migrationは未適用、現在の通信処理もD1未使用 |
| DO | HELLO認証後、初期session・teamをDO Storageへ保存する最小実装あり |

独自ドメイン `machi26.gdgoc-osaka.jp` のDNS・routeは変更していない。旧試験用Workerは削除済みで、旧DOの試験状態は移行していない。AR tokenは引き継いだ。

## マージからAR引き渡しまで

1. 依存順に **A-1 → A-2 → 今回のCloudflare公開・ドキュメント整理** をマージする。PRのbaseと差分を確認し、親PRの変更を重複実装しない。PR #19も含める場合は先にSchema差分とServer／ARへの反映範囲を合わせる。
2. マージ後の同じソースで、`apps/game-server` の `npm test`・`npm run typecheck` を実行する。bindingを変更した場合は `npm run cf-typegen` も実行する。
3. コード・設定・Schemaが公開版から変わった場合は、後述の手順で再デプロイし、HELLO・初回STATE_SYNC・再同期の往復を予備確認する。マージ操作だけではCloudflareの公開コードは更新されない。
4. 公開状況の確定commit・Schema commit・Version IDを更新する。コードが変わらず再公開しない場合も、公開版との対応を確認して記録する。
5. AR担当へ [接続ガイド](./real-ar-integration.md)・使用するSchema commit・AR tokenを渡す。tokenだけは秘密の共有経路を使う。以後はR-2／R-3を進め、全ゲーム機能の完成を待たない。

Gitのマージや再デプロイの前に、他担当が同じWorkerへ公開していないか確認する。単一Workerではsessionを分けてもコード・Secret・bindingは共通であり、変更は全sessionへ影響する。試験は `ar-integration-*` のsession IDで行い、リセット目的でD1全体や全DOを削除しない。

## 再公開

以下は `apps/game-server` で実行する。

```powershell
npx wrangler whoami
npm run prepare:cloud
npm run deploy -- --dry-run --outdir .wrangler/cloud-dry-run
npm run deploy
```

`wrangler.jsonc` のルート設定だけを使用する。試験用named environmentは設けない。通常の再公開にWorkerの削除やD1のSQL migration適用は不要。D1のSQL migrationは保存層を進める段階で別途扱う。

`prepare:cloud` はGit対象外の `.wrangler/game-server.secrets.json` を初回だけ作成し、既存ファイルがあれば維持する。旧 `.wrangler/ar-integration.secrets.json` があればそのtokenを引き継ぎ、どちらもなければ32バイトの乱数tokenを生成する。`deploy` は `--secrets-file .wrangler/game-server.secrets.json` でAR tokenとコードを公開する。

秘密ファイルはローカルでは平文のため、Git・PR・ログには載せない。別PCで新規生成するとtokenが変わるので、既存値を安全に引き継ぐ。ローテーションするときは全AR担当と合わせる。`.dev.vars` のローカルtokenはCloudflareへ自動反映されない。旧ローカル秘密ファイルはバックアップであり、deployでは使用しない。

## ログと検証

```powershell
npm run tail
```

接続ガイドのR-3と同じ順で往復を確認し、ARログとServer側のエラー・例外を突き合わせる。現在、全messageのtype・requestIdを出力する構造化ログは実装していない。切り分けに必要な場合だけ安全なログを追加し、HELLOのJSON全体・tokenは記録しない。

`test-a1-signal.mjs` 等は [ローカル回帰試験](./local-signal-test.md) 用であり、公開先の実AR接続に起動は不要。公開先で `/_test/.../interference/start` が404になるのは意図した設定。演出確認のために無断で有効化しない。

Cloudflareの仕様は [WebSocket](https://developers.cloudflare.com/workers/runtime-apis/websockets/)・[Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) を参照する。
