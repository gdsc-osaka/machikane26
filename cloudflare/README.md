# Web・Game Serverの統合Worker

## 構成と実装範囲

本番設定はルートの `wrangler.jsonc`、公開先は既存の `machikane26` です。

- `/ws` と `/api/ops/ar-integration/*`: `router.ts` → `apps/game-server/src/worker.ts` → session単位の `GameState`。
- `/ws/hardware`: `router.ts` → `apps/game-server/src/worker.ts` → 会場共通の `HardwareHub`。HardwareはsessionId・teamIdなしで接続する。
- `/after-story` と `/after-story/*`: `router.ts` が閲覧期限（2026年12月31日末）だけを確認してNext.js handlerへ渡す。参加者Cookieは確認しない公開ページで、`X-Robots-Tag: noindex, nofollow` と `Cache-Control: no-store` を付ける。期限後は `410`（[後日談の閲覧条件](../apps/web/docs/after-story-access.md)）。
- その他: OpenNextが生成するNext.js handler。画面・既存HTTP API・静的ファイルを扱う。
- D1: 既存 `game-server-db` を再利用。SQL migrationの適用・保存層の実装は今回に含めない。
- DO: 統合先に `GameState` を作成する設定。旧WorkerのDO状態を自動移行する設定ではない。

干渉開始から停止波・ゲームクリアまでの状態遷移と、対象sessionに限定した運営APIを実装し、2026-10-28に公開しました。Version IDと検証結果は[公開記録](../apps/game-server/docs/cloud-deployment.md#公開状況)を参照してください。Staff WebSocket認証は未接続で、今回の停止波を含むAR実機確認は担当者による試験待ちです。Participant WebのCookie認証は実装済みです。OpenNextのキャッシュは未構成です。ISR・revalidationを導入する際は共有キャッシュを設計してください。

## ローカル実行

Node.js 22で、リポジトリルートから実行します。

```powershell
npm ci
npm run build:cloudflare
```

`.dev.vars.example` をルートの `.dev.vars` にコピーし、ローカル用tokenを設定して起動します。ブラウザからスタッフログインを試すには `STAFF_PASSWORD_HASH` も設定します。`DEV_ALLOWED_ORIGINS=http://localhost:8787` がないと、ログインはOrigin確認で403になります（Wranglerは同じhostのOriginを `--local-upstream` に書き換えるため、previewはそれを `localhost:8787` に固定しています）。`apps/game-server/.dev.vars` は統合Workerでは使いません。

```powershell
npm run preview:cloudflare
```

Webは `http://localhost:8787`、ARは `ws://localhost:8787/ws?sessionId=ar-integration-001&teamId=A`、Hardwareは `ws://localhost:8787/ws/hardware` です。Hardwareは`HARDWARE_DEVICE_TOKEN`でHELLO認証します。`next dev` は引き続きWeb画面の開発用ですが、統合入口のWebSocketは起動しません。

再ビルド前にはpreviewをCtrl+Cで停止してください。Windowsでは起動中の静的ファイル監視がビルド出力をロックする場合があります。OpenNextはWindowsで互換性の警告を出すため、環境依存の問題が出た場合はWSLを使用します。

## 検証

```powershell
npm test --workspace machikane26-game-server
npm run test:cloudflare
npm run typecheck
npm run lint
```

ビルド後、ターミナル1で `npm run dev:cloudflare:test`、ターミナル2で `npm run test:cloudflare:integration` を実行します。8790番の統合WorkerでHTML・静的ファイル・運営APIの認証／対象制限・prepare/start/clear/final/stop-wave・AR/Hardwareへの配信と予約再送・AR完了通知と再同期、Participantの参加登録（ローカルD1に `dev-issue-join-codes.mjs` で回とjoin codeを登録し、Cookieで `/ws` に接続）、Staffのログイン画面（Basic認証なし）とログイン・session確認・Staff WebSocket・ログアウト後の拒否を検証します。なお現行スクリプトのHardwareはsession単位のGameStateへ接続する旧経路を使うため、新しい `/ws/hardware` の結合確認には使えません。起動時に新しいローカルsessionを発行し、IDを `.wrangler/unified-tests/ar-integration-session-id` に保存します。試験tokenは起動スクリプトのローカル引数にだけ含め、本番configには入りません。状態は `.wrangler/unified-tests` に保存します。終了時はCtrl+Cで停止します。これは模擬クライアントの結合試験であり、実ARの合格判定とは別です。

ローカル手動操作にはServer担当用CLIを使えます。別ターミナルでWorkerを起動した後、PowerShellでsession IDと試験tokenを環境変数へ設定します。

```powershell
$env:AR_INTEGRATION_SESSION_ID = (Get-Content .wrangler/unified-tests/ar-integration-session-id -Raw).Trim()
$env:AR_INTEGRATION_OPERATOR_TOKEN = "local-unified-ops-token"
npm.cmd run ops:ar-integration --workspace machikane26-game-server -- prepare
npm.cmd run ops:ar-integration --workspace machikane26-game-server -- start
npm.cmd run ops:ar-integration --workspace machikane26-game-server -- clear A
```

最終送信への移行と停止波の開始も同じoperator tokenで操作できます。新しいSecretは不要です。

```powershell
npm.cmd run ops:ar-integration --workspace machikane26-game-server -- final
npm.cmd run ops:ar-integration --workspace machikane26-game-server -- stop-wave
```

`final`は干渉中のsessionを最終送信へ進め、`stop-wave`は7秒後に始まる15秒の演出を予約します。いずれもWorkerに設定した専用sessionだけが対象です。停止波の返信には`stopWave.startedAt`と`stopWave.endsAt`を含み、再操作で時刻を延長しません。公開AR試験の準備と確認手順は[停止波の実機テスト手順](../apps/game-server/docs/ar-stop-wave-test.md)を参照してください。

`prepare` は新規の専用sessionだけを `ACTIVE / ANALYSIS` に進め、進行済みsessionを巻き戻しません。各結合試験の起動で新しいsession IDを作るため、手動試験では現在のファイルに記録されたIDを使ってください。

C1の救済操作も同じoperator tokenで実行します。

```powershell
npm.cmd run ops:ar-integration --workspace machikane26-game-server -- step A 2
npm.cmd run ops:ar-integration --workspace machikane26-game-server -- force-clear A
```

`step A 2`は接続中ARの完了済みStep数を2に指定し、Step 3から再開させます。指定値は1〜3で、3では座標表示を解禁します。`force-clear A`はARの応答を待たずに中謎解除と大謎解放を確定します。既存の`clear A`はARの表示完了通知を待つ通常の通信試験用です。通信契約は[メッセージカタログ](../packages/protocol/docs/message-catalog.md)を参照してください。公開版で使うには、この実装を含むcommitのデプロイが必要です。

自動結合試験を実行するとそのsessionは最後まで進行します。続けてCLIを試す場合は、ローカルWorkerをCtrl+Cで止めて `npm run dev:cloudflare:test` を再起動し、新しいsession IDを読み直してください。

bindingを変更したら、ルートで `npm run cf-typegen` を実行します。統合Workerの型とNext.jsのDOM型は別のtsconfigで検証します。

Next.js / eslint-config-nextはOpenNextの依存条件に合わせて16.4.1です。OpenNextの間接依存 `@node-minify/core` が古いglobを固定しているため、ルートのoverrideで修正版10.5.0へ揃えています。上流が修正されたらoverrideを再評価してください。現時点のnpm auditにはESLintのbraces依存系統のhigh警告が5件残ります（同一問題の伝播を含む）。互換性を崩す `npm audit fix --force` は実行しません。

## 手動で行うCloudflare設定

このコード変更だけでは公開環境は更新されません。以下を担当者が設定します。
スタッフの新しいログイン画面への切り替えと Secret 登録の順序は、[スタッフログイン導入計画](../docs/staff-login-rollout-plan.md)を参照してください。

1. `machikane26` の「設定 → 変数とシークレット」で `AR_DEVICE_TOKEN` と `AR_INTEGRATION_OPERATOR_TOKEN` をSecretとして登録する。Hardwareを接続する場合は `HARDWARE_DEVICE_TOKEN` も登録する。`AR_INTEGRATION_SESSION_ID` は今回専用のsession IDを通常のWorker変数として登録する。確認完了後はoperator Secretとsession変数を削除する。既存tokenを使うなら安全な経路で引き継ぎ、Git・PR・ビルド変数・ログに書かない。旧WorkerのSecretは自動では引き継がれない。
2. 同じ画面で `STAFF_PASSWORD_HASH` をSecretとして登録する。値はスタッフ共通パスワードのPBKDF2ハッシュで、パスワード自体は登録しない（database-design 4.10）。未登録のあいだスタッフのログインは常に503で、開いたままにはならない。ハッシュは次で作る。ログインはWorkerの `STAFF_LOGIN_LIMITER` で接続元IPごとに30回/分に制限する（Cloudflare拠点ごとの概算値）。

   ```sh
   python3 -c 'import getpass, subprocess; subprocess.run(["npm", "run", "staff:hash-password", "--workspace", "machikane26-game-server", "--", "--stdin"], input=getpass.getpass("Staff password: "), text=True, check=True)'
   ```

   パスワードは非表示入力から標準入力へ渡す。コマンド引数、シェル履歴、Git、ビルド変数に平文を置かない。

   パスワードを変えるときはこのSecretを更新し、発行済みのStaffSessionを失効させる。Secretを変えるだけでは、すでに配られたCookieは期限（10時間）まで有効なままで、旧パスワードを知っている人が入れる。

   ```sh
   npx wrangler d1 execute game_server_db --remote \
     --command "UPDATE staff_sessions SET revoked_at = datetime('now') WHERE revoked_at IS NULL AND expires_at > datetime('now')"
   ```

   コードから同じことをするのは `revokeAllStaffSessions`（`src/storage/staff-session.ts`）で、いまHTTPの入口は無い。
3. 同Workerのビルド設定を下表へ変更する。Gitリポジトリの再接続やWorker名の変更は不要。
4. コードが本番ブランチへ入った後にビルド・デプロイを実行し、両方の成功を確認する。

| 項目 | 値 |
|---|---|
| Gitリポジトリ | `gdsc-osaka/machikane26`（変更なし） |
| プロダクションブランチ | `main`（変更なし） |
| ルートディレクトリ | `/` |
| ビルドコマンド | `npm run build:cloudflare` |
| デプロイコマンド | `npm run deploy:cloudflare` |
| 非本番ブランチのビルド | 今回は無効 |
| Worker Previews | 今回は有効化不要 |

ビルドはNext.jsとOpenNextの成果物を生成し、デプロイはその成果物を公開します。デプロイだけでは再ビルドしません。ローカルから公開する場合も同じ順番です。`npm run deploy:cloudflare` は本番を更新するため、動作確認目的で実行しないでください。ローカルのSecretファイルをアップロードする処理はありません。

OpenNextはNext.jsの `.env*` の値をサーバー成果物へ含める場合があります。秘密の値はCloudflareのruntime Secretで管理し、本番ビルド用の `.env*` やビルド変数には設定しないでください。

カスタムドメインは既存の `machi26.gdgoc-osaka.jp` を同じWorkerへ維持する設定です。D1のDB IDも既存のものです。DOの作成用migrationはWorkerのデプロイ時に処理されますが、D1のSQL migrationは自動適用しません。

## 公開後の引き渡し

Web表示を確認し、`wss://machi26.gdgoc-osaka.jp/ws?sessionId=ar-integration-001&teamId=A` で [AR接続ガイド](../apps/game-server/docs/real-ar-integration.md) の往復を確認します。Server・Schemaのcommit、Cloudflare Version ID、日時を記録してから、AR担当へ接続URLとtokenを個別共有します。

旧 `machikane26-game-server` は確認完了まで削除しません。旧Workerが残っていても、新しい設定がそこへ転送することはありません。統合先で正常動作を確認し、削除の了承を得てから整理します。

方式の参照: [OpenNext導入](https://opennext.js.org/cloudflare/get-started)、[カスタムWorker](https://opennext.js.org/cloudflare/howtos/custom-worker)、[Workers Builds設定](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/)。
