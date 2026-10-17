<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 参加者向けWeb

まちかね祭2026 の謎解き企画、参加者向けWebの実装ルール。

## 参照デザイン

**以下はこのリポジトリの外**（リポジトリを置いたディレクトリと同じ階層の `design/`）にある。
容量が大きいため追跡していないので、必要な人はチームの共有先から取得すること。

- `design/web_redesign_svg/svg/` — 画面デザインの一次資料（SVG。色・サイズ・文言が実数値で入っている）
- `design/参加者用webフロー.docx` — 参加者Webの画面フロー（最優先）
- `design/AR体験再設計案_新バージョン.docx` — 体験全体の設計（メイン参照）
- `design/まちかね祭 2026 企画書 旧バージョン.docx` — 運用面の補足（枠時間・チーム構成など）

## ボタンのルール

**ボタンを縦につぶれた細長い形にしない。** 参照SVGのボタン比率を基準にする。

| 種別 | 参照SVGの寸法 | 比率 |
|---|---|---|
| Primary | 292.7 × 42.3（画面幅の約75%） | 約 6.9:1 |
| Secondary / Sub / Back | 160〜203 × 30.8（約45%） | 約 5.2〜6.6:1 |

守ること:

1. **高さを `h-[Npx]` で固定しない。** `min-h-*` ＋ 縦 padding（`py-*`）で確保する。固定高さは文字量に追従できず、つぶれの原因になる。
2. **幅いっぱいに引き伸ばさない。** 参照でも Primary は画面幅の約75%、Secondary は約45%。単独ボタンは内容幅＋中央寄せ。横に2つ並べるときだけ `flex-1`。
3. **ボタンは `src/app/(participant)/_components/ui.tsx` の部品を使う。** 各画面で `<button className="rounded-full ...">` を書かない。
   - `PrimaryButton`: 次の画面へ進む主操作（リンク）
   - `ActionButton`: 送信・決定などの主操作。`state` を `ready` / `disabled` / `busy` / `done` で渡す。`disabled` は点線の枠・矢印なしで、ラベルには次にすることを書く（例:「チームを選んでください」）
   - `SubButton`: ガイドを開くなどの補助操作。戻る・やめる操作は `back` を付け、左向きの矢印を前に出す
   - **主操作は1画面に1つ。** ほかは `SubButton` にする
4. 最低タップ領域として高さ 44px 以上を確保する。
5. **押せることが一目で分かる見た目にする。** 枠線・背景・影で地の色から浮かせ、hover / focus / `:active` で変化をつける。押した結果がすぐ画面に出ない操作（保存など）は、ラベルや色を一時的に変えて押したことを伝えてから次へ進む。
6. **余った縦スペースに置くボタンは `ActionArea`（`ui.tsx`）に入れる。** 上下の余白を 0.85 : 1.15 で配分し、上下がほぼ同じ（下がわずかに広い）位置に来る。残り時間ブロックは `.stack-bottom` のまま画面下に残す。

## 待機表示のルール

参加者が操作しなくてよい「待ち」（スタッフの合図、研究室の判定、次の画面への切り替え）は、`_components/waiting-notice.tsx` の `WaitingNotice` で表示する。

- 何を待っているか（`title`）と、次に何が起きるか（`detail`）を書く。既定の `detail` は「画面は自動で切り替わります。このままお待ちください。」
- 正解・完了のあとに切り替わるのを待つときは `tone="success"`
- 操作すれば進む状態（入力の不足、不正解かもしれない状態）には使わない。待たせ続けず、何をすればよいかを書く

## レイアウトのルール

- **端末の縦横比に追従させる。** 特定機種に合わせた固定値を使わない。高さは `100dvh`、余白は `clamp()` ベースの `.pad-page` / `.stack-page` / `.stack-card` / `.stack-bottom`（`globals.css`）を使う。
- **負のマージンで本文を上に寄せない。** ヘッダーが `sticky` なので、本文がヘッダー下に潜り込んで見切れる。
- 残り時間ブロックは `.stack-bottom` で画面下に固定する。ボタンは一緒に下へ寄せず、`ActionArea` で本文と残り時間の間に置く。
- **図は SVG のまま `viewBox` で縮尺を取る。** div と border-radius で組み直すと比率・配置・テキスト位置が崩れる。参照SVGの座標をそのまま写し、`transform` で原点だけ合わせる（例: `_components/matter-illust.tsx`, `_components/alert-emblem.tsx`）。

## 確認

変更後は `npm run typecheck` / `npm run lint` / `npm run build` を通し、スマホ幅（Pixel 412×915 / iPhone 393×759）で実際の表示を確認する。

## Game Server との通信

設計と未確定事項は [`docs/game-server-connection.md`](docs/game-server-connection.md) を読む。

- 画面は `@/features/participant` の hooks（`useParticipantState` / `useParticipantClient`）だけを使う。WebSocket やモックを画面から直接触らない。
- **参加者 Web に正解を書かない。** 正誤は Game Server が判定する。モックの正解は `features/participant/mock/puzzle.ts` だけに置く。
- **画面遷移を `router.push` で進めない。** 段階は Server の状態で決まり、`StageGuard` が切り替える。同じ段階の中の移動（説明 ⇔ ガイド、座標入力 → 不一致、送信 → 待機など）だけ画面側で行う。
- 通信の型は `@machikane26/ts-contracts`（protocol の JSON Schema から生成）を使い、手で書かない。
- protocol にない message を本物の通信に足さない。`packages/protocol` を先に更新する。
