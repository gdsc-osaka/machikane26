# Serverの公開・Secret管理

更新日: 2026-10-17

Server担当向け。AR担当には [接続ガイド](./real-ar-integration.md) とtokenを個別共有します。Workerは試験・本番で分けず `machikane26-game-server` の1つです。

## 公開状況

**このブランチは#19の座標契約へ変更済みですが、再デプロイしていません。** 下表は前回の確認記録で、最新のリモート状態を保証するものではありません。

| 項目 | 前回の確認記録（2026-10-17） |
|---|---|
| URL | `https://machikane26-game-server.gdsc-osaka.workers.dev` |
| Cloudflare Version ID | `038ecdd7-bd65-4106-a5c5-05148db04715` |
| 契約 | 旧Schema。AR同期にrevealedCoordinatesあり |
| 検証 | NodeのHELLO・初回同期・再同期成功。実ARは未確認 |
| D1 | game-server-dbをbinding。確認時tableは0件、SQL migration未適用 |

新契約で引き渡す前にServer担当が再公開し、Server commit・Schema commit・Version ID・確認日時を記録します。新しい記録に置き換えるまではR-1完了としません。独自ドメイン `machi26.gdgoc-osaka.jp` のDNS／routeは今回変更しません。

## 再公開

`apps/game-server` で実行します。

```powershell
npx wrangler whoami
npm test
npm run typecheck
npm run prepare:cloud
npm run deploy -- --dry-run --outdir .wrangler/cloud-dry-run
npm run deploy
```

Schemaを変えた場合は先に `npm run protocol:generate` で生成物を更新します。bindingを変えた場合は `npm run cf-typegen` も実行します。通常の再公開にWorker削除やD1のSQL migration適用は不要です。Gitのマージだけでは公開コードは更新されません。

デプロイ先は `wrangler.jsonc` のルート設定です。テスト専用の `tests/wrangler.jsonc` はデプロイしません。通常entryにはテスト用HTTP操作も、それを有効化するflagもありません。

## Secret

`prepare:cloud` は32バイトの乱数tokenをGit対象外の `.wrangler/game-server.secrets.json` へ初回だけ作成し、既存ファイルは検証して維持します。`deploy` は同ファイルの `AR_DEVICE_TOKEN` をSecretとして登録します。

秘密ファイルはローカルでは平文です。Git・PR・通常ログに載せず、AR担当へは秘密の共有経路を使ってください。別PCでの再公開時は既存の秘密ファイルを安全に引き継ぎます。新規生成してデプロイするとtokenが変わり、既存ARは認証できなくなります。ローテーションは全AR担当と調整します。`.dev.vars` はローカル用で、Cloudflareへ自動反映されません。

## 公開後の確認

```powershell
npm run tail
```

[接続ガイド](./real-ar-integration.md) の順に、HELLO／RESULT・初回同期・再同期を確認します。`STATE_SYNC` に旧fieldが含まれないことも確認してください。AR tokenは送信しますが、HELLO全文やtoken値をログに出しません。全messageの構造化ログは未実装のため、必要時だけ安全な識別情報を追加します。

単一Workerではコード・Secret・bindingの変更は全sessionへ影響します。他担当の公開作業と調整し、試験は `ar-integration-*` のsession IDで行います。リセット目的でD1全体や全DOを削除しません。

Cloudflareの仕様は [WebSocket](https://developers.cloudflare.com/workers/runtime-apis/websockets/)・[Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) を参照します。
