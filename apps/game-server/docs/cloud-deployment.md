# 公開・Secret管理

WebとGame Serverの統合先は既存の `machikane26` Workerです。公開設定の正本はルートの `wrangler.jsonc`。ビルド・Secret登録・Cloudflare画面の設定・公開後の確認は [統合Workerの手順](../../../cloudflare/README.md) を参照してください。

`apps/game-server/wrangler.jsonc` はServer単独のローカル開発・型生成用です。このファイルを指定して本番へデプロイしません。workspaceの `npm run deploy` も統合先へ委譲しますが、先にルートで `npm run build:cloudflare` が必要です。テスト専用configも公開しません。

## 公開状況

統合コードは未デプロイです。下表は以前のServer単独Workerの確認記録で、統合先の成功記録ではありません。

| 項目 | 前回の確認記録（2026-10-17） |
|---|---|
| 旧URL | `https://machikane26-game-server.gdsc-osaka.workers.dev` |
| Cloudflare Version ID | `038ecdd7-bd65-4106-a5c5-05148db04715` |
| 契約 | 旧Schema。AR同期にrevealedCoordinatesあり |
| 検証 | NodeのHELLO・初回同期・再同期成功。実ARは未確認 |
| D1 | game-server-dbをbinding。確認時tableは0件、SQL migration未適用 |

新契約の公開・往復確認後、Server commit・Schema commit・Version ID・確認日時を記録します。それまではR-1完了としません。Secretの値やHELLO全文は記録しません。

旧WorkerやDO・D1の削除は、統合先の確認と明示的な了承後に行います。
