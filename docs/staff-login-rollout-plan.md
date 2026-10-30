# スタッフログインと本番 Secret の導入計画

作成日: 2026-10-30。対象: 統合 Worker `machikane26` と `/staff`。この文書は実装・公開の手順であり、パスワードや Secret の値は記録しない。

## 実装・統合状況

#52の認証実装をStaffセッション管理へ統合済み。`/staff/login`、session確認API、`StaffAuthGate`によるログアウト・失効検出を共通で使い、認証確認後にセッション準備・切替の管理APIとゲームWebSocketを起動する。管理APIで401を受けた場合も同じ認証ガードへ戻す。旧Basic認証とfixture Cookieは削除済み。本番のSecret登録・D1適用・公開後確認は実装とは別に実施する。

## 決まったことと現状

- スタッフは**新しい共通パスワード**へ切り替える。個人別アカウントは今回作らない。新パスワードの値と配布方法は運営が安全な経路で決める。
- Server の `POST /api/auth/staff/login` と `/logout` は実装済み。ログインは PBKDF2 hash の `STAFF_PASSWORD_HASH` を照合し、D1 の `staff_sessions` に10時間有効なセッションを作り、`HttpOnly` Cookie `machikane26_staff_session` を返す。スタッフ用 WebSocket と管理 API はその Cookie を検証する。
- Web の `/staff` と `/staff/cue` は、共通の`StaffAuthGate`で認証を確認する。未認証時は`/staff/login`へ進む。旧`STAFF_PASSWORD`によるBasic認証と`fixture-staff` Cookie挿入は撤去済み。
- 2026-10-30 の Cloudflare Secret 名の確認では `STAFF_PASSWORD` はあり、`STAFF_PASSWORD_HASH` はない。`wrangler.jsonc` に `STAFF_LOGIN_LIMITER` の binding はある。Secret の値や本番 D1 の migration 適用状況は確認していない。
- `STAFF_PASSWORD_HASH` がないとログイン API は 503 を返す。旧 Basic 認証だけでは D1 のスタッフ Cookie は発行されない。

## 完了条件

1. 未ログインで `/staff` または `/staff/cue` を開くと、ブラウザの Basic 認証ダイアログを出さずに `/staff/login` へ進む。
2. 新しい共通パスワードでログインすると Cookie が発行され、スタッフ画面へ進める。用意したテスト session では同じ Cookie でスタッフ WebSocket に接続できる。Cookie の値を JavaScript へ渡さない。
3. 誤入力、試行制限、Server/D1 障害を区別して画面に表示する。パスワードや内部エラーの詳細は表示・ログ出力しない。
4. ログアウトで D1 セッションを失効し、開いているスタッフ WebSocket が使えなくなる。期限切れは `expiresAt` の時点、別端末での失効は次の照会時（最大60秒を目標）までに画面操作を止め、再ログインを案内する。
5. 参加者画面と参加者 Cookie の経路に変更を加えず、ローカル統合 Worker と本番で同じ認証フローを使う。
6. Cloudflare 本番 Worker に新パスワードの hash を Secret として登録し、本番のログイン、ログアウト、失効を確認する。旧 Basic 認証用 Secret は切り戻し期間後に削除する。

## 実装順序と小さいコミット

以下はそれぞれ独立してレビューできる単位でコミットする。Web のコードを書く前に、リポジトリで使う Next.js の `node_modules/next/dist/docs/` の該当ガイドを読む。

| 順 | 変更 | 確認 |
|---|---|---|
| 1 | Server に `GET /api/auth/staff/session` を追加する。D1 で Cookie を検証し、有効なら `expiresAt`、無効なら 401、D1 障害なら 503 を `Cache-Control: no-store` で返す。統合 Worker の router に正確な path を追加する。ローカル Next の既存 `/api/auth/staff/:path*` rewrite が届くことを確認する。 | Cookie なし・有効・失効・期限切れ・D1 障害のテスト。参加者 API の経路が変わらないこと。 |
| 2 | Web に `/staff/login` を追加する。パスワードを `POST /api/auth/staff/login` に送信し、成功後に session 確認を経て `/staff` へ進む。送信中の二重送信を防ぎ、401/429/503 を明示する。 | 実ブラウザで入力、誤入力、再試行、アクセシビリティ、スマホ幅を確認。 |
| 3 | スタッフ画面共通の認証状態を追加する。初期表示とページ再読み込み時に session を確認し、確認前は操作 UI と WebSocket を起動しない。現在の `lib/api.ts` は module import 時に WebSocket を作るので、認証後に生成・失効時に破棄する形へ改める。`expiresAt` のタイマー、最大60秒間隔とタブ再表示時の session 再照会で、開いたままの失効も検出する。401 では状態を破棄してログインへ進む。503 や通信障害では操作を止め、再試行を案内する。`/staff/cue` も同じ扱いにする。 | 未認証時に操作要求や WebSocket が発生しないこと、アイドル中の期限切れ・別端末での失効、照会障害を確認。 |
| 4 | ログアウト操作を追加する。`POST /api/auth/staff/logout` の結果を待ち、状態とスタッフ WebSocket を破棄する。同一ブラウザの別タブには `BroadcastChannel` 等でログアウトを通知する。通信障害時は成功を装わず操作を止め、再試行を案内する。 | D1 の失効、既存 WebSocket と再接続の拒否、別タブの操作停止を確認。 |
| 5 | 旧 Basic 認証の `proxy.ts` と開発用 `fixture-staff` Cookie を廃止する。ログインページは公開し、スタッフ操作の権限判定は Server の D1 セッションに統一する。 | 本番相当ビルドで Basic ダイアログが出ず、Cookie なしの管理 API・WebSocket が拒否されること。 |
| 6 | パスワード hash 作成スクリプトに標準入力または非表示入力を追加し、平文をコマンド引数やシェル履歴に残さず生成できるようにする。運用手順を更新する。 | hash の照合テスト、平文・hash が Git とビルド出力に混入していないこと。 |

## 実装状況（2026-10-30）

順 1〜6 はコードとテストまで完了した。本番 Cloudflare への Secret 登録・deploy・公開後検証（下の「Cloudflare 本番への適用」）は未実施。

- Server: `GET /api/auth/staff/session`（200 `expiresAt`／401／503、`no-store`）を追加し、統合 Worker の router に正確な path で追加した。ログアウトは D1 で失効できないと 503 を返し、Cookie を消さない。
- Web: `/staff/login`、スタッフ画面共通の `StaffAuthGate`、ログアウトを追加した。ログイン画面とゲートは同じ判定（`apps/web/src/features/staff/auth.ts` の `checkStaffSession`）を使う。期限は応答の `Date`（Server の時計）から測り、端末の時計のずれで早く追い出したり期限後も開いたままにしたりしない。照会は表示時・45秒ごと・focus・タブ再表示時に行い、応答が止まれば10秒で操作を止める。再ログイン後は開いていた画面（`/staff/cue` など、決まったパスのみ）へ戻る。ログアウトの失敗は「まだログイン中」と示し、ログアウトの再試行を促す。別タブへは `BroadcastChannel` で通知する。
- Web の WebSocket は認証後に初めて作り、失効・ログアウト・照会障害で破棄する。`proxy.ts`（Basic 認証）と `fixture-staff` Cookie の挿入は削除した。
- hash 作成スクリプトは `--stdin` のみ受け付け、引数の平文を受け付けない。
- `npm run preview:cloudflare` と統合試験 Worker（8790）は、Wrangler が同じ host の Origin を本番ドメインへ書き換えないよう `--local-upstream` を固定した。ブラウザからのログインにはルート `.dev.vars` の `DEV_ALLOWED_ORIGINS` と `STAFF_PASSWORD_HASH` が要る。
- 注意: スタッフ画面は Server のスタッフ session を確認してから表示するため、Server なしの `next dev`（モック）では「ログイン状態を確認できません」で止まる。画面の確認は `/api/auth/staff/*` を中継する Server を起動するか、下の E2E のように応答を差し替えて行う。

### 実施済みの確認

| 確認 | コマンド | 結果 |
|---|---|---|
| Server 単体（session endpoint、hash の `--stdin`） | `npm test --workspace machikane26-game-server` | PASS |
| 実 workerd・ローカル D1：ログイン → session → WS → ログアウト → session 401・WS 1008 切断・再接続 401 | `npm run dev:test` ＋ `node tests/staff-login-integration.mjs`（game-server） | PASS |
| 統合 Worker の経路（session は Server、`/staff/login`・`/staff/cue` は Next） | `npm run test:cloudflare` | PASS |
| 本番相当ビルドの統合 Worker：`/staff*` に Basic 認証なし、ログイン → session → WS → ログアウト → 拒否 | `npm run build:cloudflare` → `npm run dev:cloudflare:test` ＋ `npm run test:cloudflare:integration` | PASS |
| Web 単体（session 判定・時計のずれ・戻り先の制限・失敗理由・照会タイムアウト） | `npm test --workspace @machikane26/web` | PASS |
| ブラウザ E2E（応答を差し替え）：未認証の転送、誤入力・429・503、二重送信、戻り先、再読み込み、アイドル中の期限切れ、別端末での失効（60秒以内）、タブ再表示、照会障害・応答停止と再試行、別タブへのログアウト、ログアウト失敗、スマホ幅 | `npm run test:staff-auth --workspace @machikane26/web` | PASS（11件） |
| 実ブラウザ（Chromium）で本番相当ビルドの統合 Worker・`preview:cloudflare` に対し、誤入力 → ログイン → `/staff/cue` へ戻る → 再読み込み → ログアウト。Cookie は HttpOnly で `document.cookie` に出ない | 手動スクリプト（記録のみ） | PASS |
| 型・lint | `npm run typecheck`、`npm run lint` | PASS |

人が見て確かめるもの（表示とフォーカス、文言、ネットワーク切断・復帰、実機スマホ）は未実施。

ログインの成功は「Cookie が保存された」だけで判定しない。`GET /api/auth/staff/session` とスタッフ WebSocket の接続まで確認する。画面の認証状態は権限の根拠ではなく、Server の Cookie 検証を正本にする。

## ローカル検証

### 自動テストとして追加するもの

- Server の session endpoint の単体テストと、実 `workerd`・ローカル D1 を使った「ログイン → session 確認 → スタッフ WebSocket → ログアウト → session/WS 拒否」の結合テスト。
- Web のブラウザ E2E で、未認証の直接アクセス、ログイン成功、誤入力、429/503、ページ再読み込み、開いたままの期限切れ、別端末での失効、照会障害、別タブへのログアウト通知を確認する。Cookie の中身やパスワードはテストログに出さない。
- 統合 Worker の `/api/auth/staff/*` が Server へ届き、`/staff/login` は Next.js へ届く経路テスト。参加者の join/session と静的ファイルの回帰も含める。

### ローカルで人が確認するもの

- 実際のブラウザでログイン、再読み込み、別タブ、ログアウト、ネットワーク切断・復帰を操作し、表示とフォーカス、エラー文言、スマホ幅の崩れを確認する。
- `npm run typecheck`、`npm run lint`、Web/統合 Worker ビルドを通す。Secret 未設定のローカル環境ではログインが 503 で閉じることも確認する。
- スタッフ画面は既定で同一originの実Serverへ接続する。モックは`NEXT_PUBLIC_STAFF_MODE=mock`の明示時だけ使用する。ログイン後は管理APIが返す現在sessionへ接続し、未設定・開始前・終了後・状態取得失敗中にはゲーム操作を止める。QR自動要求とAR実機確認は別の結合範囲とする。

## Cloudflare 本番への適用

1. 統合 Worker `machikane26` の対象アカウント・公開 version と、D1 の `staff_sessions` migration の適用状況を確認する。現行 Basic 認証の動作を記録する。
2. 運営が新しい共通パスワードを決め、安全な方法でスタッフへ配布する。平文を Issue、PR、チャット、Git、ビルド変数に貼らない。非表示入力に対応したスクリプトで PBKDF2 hash を作る。
3. `STAFF_PASSWORD_HASH` を**統合 Worker の runtime Secret**に登録する。`STAFF_PASSWORD` とは別名で、平文ではなく hash を登録する。Cloudflare Dashboard の Workers & Pages → `machikane26` → Settings → Variables and Secrets から Secret として追加し、反映された version を確認する。CLI の `wrangler secret put` は即時 deploy を伴うため、使用するなら同じ変更管理手順で扱う。Secret 名は `wrangler secret list` で確認できるが、値は再取得できない。
4. Secret と D1 を先に用意し、旧 Basic 認証を除いたコードを deploy する。公開ドメインで未認証→ログイン→スタッフ Cookie→WebSocket→ログアウト→再接続拒否を確認する。異常時は直前の Worker version へ切り戻し、旧 `STAFF_PASSWORD` は保持しておく。
5. 本番の確認が終わり、切り戻し期間を終えてから旧 `STAFF_PASSWORD` Secret を削除する。パスワードを変更した場合は発行済み `staff_sessions` も失効させる。hash の更新だけでは既存 Cookie は期限まで有効なため。

公開時の Secret 設定は Cloudflare の [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) に従う。Secret を `.env*` や Next.js のビルド変数として置かない。`STAFF_LOGIN_LIMITER` の production binding と D1 を維持する。

## 依存と残る運用判断

- **決定済み:** 新しい共通パスワードに切り替える。実値と配布先は運営が管理する。
- **実装前に確認:** 本番 D1 migration の適用状況と Worker version。未適用なら migration を先に適用する。
- **実装済み・実機結合待ち:** 現在sessionへの接続、次sessionの準備・切替、4台のAR切替進捗を操作するスタッフUI。**別タスク:** QR自動要求・再発行とAR実機確認。ログイン成功だけでは全体の実機結合完了とはならない。
- **別タスク:** 個人別アカウント、権限分離、監査用の操作主体識別。今回は既存仕様の共通パスワードを維持する。
