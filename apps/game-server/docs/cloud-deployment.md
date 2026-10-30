# 公開・Secret管理

WebとGame Serverの統合先は既存の `machikane26` Workerです。公開設定の正本はルートの `wrangler.jsonc`。ビルド・Secret登録・Cloudflare画面の設定・公開後の確認は [統合Workerの手順](../../../cloudflare/README.md) を参照してください。

`apps/game-server/wrangler.jsonc` はServer単独のローカル開発・型生成用です。このファイルを指定して本番へデプロイしません。workspaceの `npm run deploy` も統合先へ委譲しますが、先にルートで `npm run build:cloudflare` が必要です。テスト専用configも公開しません。

## 公開状況

2026-10-28に統合Workerへ最終送信・停止波と、operator API／CLIの拡張をデプロイしました。

| 項目 | 今回の公開記録（2026-10-28 16:44 JST） |
|---|---|
| Worker / URL | `machikane26` / `https://machi26.gdgoc-osaka.jp` |
| Cloudflare Version ID | `82602fc1-8f66-4301-8203-fd19010d5cbe` |
| Server code | `0c9a31d`を基点に、今回のoperator API／CLI拡張の未コミット差分を含む |
| Schema code | `0c9a31d`（今回Schema変更なし） |
| 専用session ID | `ar-integration-20261028-run-01` |
| Secret | 既存のAR・operator・Hardware用Secretを維持。追加・変更なし |
| 事前検証 | Server 83件・統合設定／router 4件、全体型チェック、lint、OpenNextビルド成功。ローカル統合Workerでprepareから停止波終了後のAR再同期まで成功 |
| 公開確認 | Webの200、`/ws`の426、prepare・最終送信・停止波APIの未認証401を確認。未認証要求はDOアクセス前に拒否される |
| 実機試験 | AR担当が[実機テスト手順](./ar-stop-wave-test.md)のprepareから実施する。Server担当は新sessionをprepareしていない |
| D1 | 既存bindingを維持。今回のデプロイではリモートSQL migrationを適用していない |

下表は以前のServer単独Workerの確認記録です。

| 項目 | 前回の確認記録（2026-10-17） |
|---|---|
| 旧URL | `https://machikane26-game-server.gdsc-osaka.workers.dev` |
| Cloudflare Version ID | `038ecdd7-bd65-4106-a5c5-05148db04715` |
| 契約 | 旧Schema。AR同期にrevealedCoordinatesあり |
| 検証 | NodeのHELLO・初回同期・再同期成功。実ARは未確認 |
| D1 | game-server-dbをbinding。確認時tableは0件、SQL migration未適用 |

公開・往復確認後はServer commit・Schema commit・Version ID・確認日時を更新します。今回の公開確認を実ARによる往復確認の代わりにはしません。Secretの値やHELLO全文は記録しません。

旧WorkerやDO・D1の削除は、統合先の確認と明示的な了承後に行います。
