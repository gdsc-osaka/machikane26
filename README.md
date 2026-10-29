# machikane26

街兼祭向けゲームシステムのモノレポです。参加者・スタッフ向けWeb、ゲームサーバー、ARクライアント、ハードウェアクライアント、通信仕様を同じリポジトリで管理します。

## 構成

```text
apps/
  web/          Next.js App RouterによるWebフロントエンド
  game-server/  WebSocket・認証境界・Durable Objectsによるゲームサーバー
  ar-ios/       Swift / ARKitクライアント
  ar-android/   Kotlin / ARCoreフォールバック（予定）
  hardware/     C# / C++ によるハードウェア制御クライアント
packages/
  protocol/     言語非依存の通信仕様の正本
  ts-contracts/ protocolをTypeScriptから利用する型・schema（予定）
docs/           複数アプリ・班にまたがるゲーム進行・運用仕様
```

WebとGame Serverはコードの責務を分けたまま、`cloudflare/worker.ts` を入口に1つの `machikane26` Workerへ公開します。公開設定の正本はルートの `wrangler.jsonc` です。

## 開発

Node.jsとnpmを用意し、リポジトリルートで実行します。

```bash
npm install
npm run dev:web
```

ブランチを切り替えたりpullしたりしたあとは、もう一度 `npm install` を実行してください。workspace のパッケージ（`packages/*`）が増えたときに入れ直さないと、Webが起動できません（`npm run dev:web` は足りないパッケージを表示して止まります）。

AR のブラウザ演出プレビューは、別ターミナルで次を実行し `http://localhost:5173/working/` を開きます。iPad アプリの動作確認とは別です。詳細は [AR プレビュー手順](apps/ar-ios/previews/README.md) を参照してください。

```bash
python -m http.server 5173 --directory apps/ar-ios/previews/effects
```

iPad アプリの取り込み・実行は [AR iOS 手順](apps/ar-ios/README.md)、Hardware（C#）のビルド・デバッグは [Hardware 手順](apps/hardware/Compilation.txt) を参照してください。

検証コマンド:

```bash
npm run lint
npm run typecheck
npm run build
```

## Cloudflareでの統合実行

```bash
npm run build:cloudflare
npm run preview:cloudflare
```

`http://localhost:8787` でWeb、同じポートの `/ws` でGame Serverを確認できます。端末認証にはルートの `.dev.vars` が必要です。Secret登録・GitHub自動デプロイ設定・回帰試験は [統合Workerの手順](./cloudflare/README.md) を参照してください。`preview:cloudflare` はローカル実行で、Cloudflare上のWorker Previewsとは別です。

## 設計方針

- Web / AR / Hardwareは、原則としてWebSocketでgame-serverと通信します。
- 複数のアプリ・班にまたがるゲーム進行や運用の仕様は `docs/` に置きます。
- 通信メッセージの言語非依存な正本は `packages/protocol` に置きます。
- TypeScript向けの派生型・Zod schemaは `packages/ts-contracts` に置きます。
- game-serverでは、ゲームロジックと外部通信を混ぜないDDD-liteを採用します。
- 実際の責務が生まれる前に細かなレイヤーや抽象化を増やしません。
