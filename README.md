# machikane26

街兼祭向けゲームシステムのモノレポです。参加者・スタッフ向けWeb、ゲームサーバー、ARクライアント、ハードウェアクライアント、通信仕様を同じリポジトリで管理します。

## 構成

```text
apps/
  web/          Next.js App RouterによるWebフロントエンド
  game-server/  Cloudflare Workers / Durable Objectsによるゲームサーバー（予定）
  ar-ios/       Swift / ARKitクライアント（予定）
  ar-android/   Kotlin / ARCoreフォールバック（予定）
  hardware/     C# / C++ によるハードウェア制御クライアント
packages/
  protocol/     言語非依存の通信仕様の正本
  ts-contracts/ protocolをTypeScriptから利用する型・schema（予定）
```

現在、npm workspaceとして実装があるのは `apps/web` と `apps/game-server` です。未実装領域には、不要な雛形を生成せず責務と着手時の方針だけを記載しています。

## 開発

Node.jsとnpmを用意し、リポジトリルートで実行します。

```bash
npm install
```

npm 12以降ではesbuild・workerdなどのinstall scriptがブロックされた旨の警告が出ますが、Web・game-serverの起動には影響しません。

### ローカルでの起動

| 対象 | コマンド（リポジトリルートで実行） | URL |
|---|---|---|
| Web | `npm run dev:web` | http://localhost:3000 |
| game-server | `npm run dev:server` | http://localhost:8787 |
| AR演出プレビュー | `python -m http.server 5173 --directory apps/ar-ios/previews/effects` | http://localhost:5173/working/ |

Webとgame-serverを同時に使うときは、ターミナルを2つ開いてそれぞれ起動します。1コマンドでまとめて起動する方式は、WindowsでCtrl+C後にプロセスが残ってポートを占有するため採用していません。

game-serverのDurable ObjectとD1は、`wrangler dev` がローカル（`apps/game-server/.wrangler/state`）に再現します。Cloudflare上のリソースには接続しません。

### 別の端末から接続する

iPadやHardware用PCからgame-serverへ接続するときは、同じLANに置いたうえで次のコマンドで起動し、接続先にPCのIPアドレスを指定します。初回はWindowsファイアウォールの許可が必要です。

```bash
npm run dev --workspace machikane26-game-server -- --ip 0.0.0.0
```

### Node.js以外の環境

| 対象 | 手順 |
|---|---|
| Hardware（C#） | [apps/hardware/Compilation.txt](apps/hardware/Compilation.txt) を参照。音源の `.wav` はリポジトリに含まれないため、別途用意して実行ファイルと同じフォルダ（`bin/Debug/net10.0/`）に置きます |
| AR（iPad） | [apps/ar-ios/README.md](apps/ar-ios/README.md) を参照。アプリはiPadのSwift Playgroundsで実行します。Windowsでは、Swiftツールチェーンがあれば純ロジックのテストだけを実行できます |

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
