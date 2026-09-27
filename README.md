# machikane26

街兼祭向けゲームシステムのモノレポです。参加者・スタッフ向けWeb、ゲームサーバー、ARクライアント、ハードウェアクライアント、通信仕様を同じリポジトリで管理します。

## 構成

```text
apps/
  web/          Next.js App RouterによるWebフロントエンド
  game-server/  Cloudflare Workers / Durable Objectsによるゲームサーバー（予定）
  ar-ios/       Swift / ARKitクライアント（予定）
  ar-android/   Kotlin / ARCoreフォールバック（予定）
  hardware/     Node.js系ハードウェア制御クライアント（予定）
packages/
  protocol/     言語非依存の通信仕様の正本
  ts-contracts/ protocolをTypeScriptから利用する型・schema（予定）
```

現在、実装があるworkspaceは `apps/web` のみです。未実装領域には、不要な雛形を生成せず責務と着手時の方針だけを記載しています。

## 開発

Node.jsとnpmを用意し、リポジトリルートで実行します。

```bash
npm install
npm run dev:web
```

検証コマンド:

```bash
npm run lint
npm run typecheck
npm run build
```

## 設計方針

- Web / AR / Hardwareは、原則としてWebSocketでgame-serverと通信します。
- 通信メッセージの言語非依存な正本は `packages/protocol` に置きます。
- TypeScript向けの派生型・Zod schemaは `packages/ts-contracts` に置きます。
- game-serverでは、ゲームロジックと外部通信を混ぜないDDD-liteを採用します。
- 実際の責務が生まれる前に細かなレイヤーや抽象化を増やしません。
