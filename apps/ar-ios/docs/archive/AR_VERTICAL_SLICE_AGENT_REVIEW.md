# Vertical Slice: Solレビュー・検証記録

日付: 2026-10-07。作業先は `TITANdayo/machikaneAR_TITANdayo` のみ。

## ベースと作業範囲

- PR #1: OPEN / Draft、head `experiments/ipad-poc-suite` / `7073279383c11fff5155d89d777f0b88d5887a4d`。GitHub APIとremote refsで確認し、このHEADから `codex/ar-standalone-vertical-slice` を作成した。
- protocol参照: `gdsc-osaka/machikane26` main `5a1ae38131c7b5d381db4ed77f0d423e9536e13c`。指定したdocs/schemaとAR移譲先READMEを読み取り、共通schemaのphase/座標範囲も確認した。全体repoの変更・push・PR作成は行っていない。
- 既存のAGENTS、モデル仕様更新、Gemini設定資料、Draft03〜07などの未コミット成果物はcommit対象に含めない。アプリは既存3画像とコード生成placeholderを使用する。

## Geminiへの委譲と評価

モデルは `gemini-3.8-flash-medium`、MCP `agy_ar`、全呼出し `max_children=0`。子agentなし。Git書込みと公開はSolが担当する。

| 作業 | 結果 | レビュー・対処 |
|---|---|---|
| 初回調査 | BLOCKED、source変更なし | 未許可のPowerShell一覧コマンドで終了。exit 0でも成功に扱わなかった |
| 再調査 | BLOCKED、source変更なし | `git ls-files`への余分な引数が未許可。native file toolsで参照するよう指示 |
| Task A〜H初期実装 | 返却あり、受入前修正が必要 | 公開型・未定義型、Filterなしの模様、追跡状態の文字列依存、Resetと非同期処理などを指摘 |
| レビュー修正・初回 | BLOCKED | このrepoにindexのないCodeGraph MCPを呼び出して拒否。不要な呼出しを止めnative file toolsへ限定 |
| レビュー修正・再試行 | 返却あり、追加修正が必要 | 座標検証、override、Filter表示、Reset連携を改善。重複解除、観測値の期限、entity間キャッシュなどは追加レビューで発見 |
| 最終限定修正 | completed / deniedなし、コードレビュー受入 | 観測鮮度、マーカーローカル角度、重複解除、Reset世代・timerスコープ、模様表面バンドを確認。コンパイルと実機は未確認 |
| 微小追加修正 | completed / deniedなし、コードレビュー受入 | 重複干渉開始を無視し、AR delegateをmain queueへ明示。追跡関数のアルゴリズム保持を比較 |

全ての `completed` / exit 0を実機合格と解釈していない。Geminiによる実装はSolのレビューで修正を重ねる方式。現在の評価では、範囲を限定した実装・修正に適し、状態遷移・非同期・描画について独立したレビューが必要。`GEMINI_FALLBACK` は発動していない。

## 権限拒否

agyのheadless実行で以下が拒否された。権限規則の変更、別構文での迂回、Git書込みのGemini委譲は行っていない。

1. `Get-ChildItem -Recurse ".tmp\protocol-reference" | Select-Object FullName`
2. repo-qualified `git ... ls-files .tmp/protocol-reference/`
3. `codegraph` MCP `codegraph_explore` (`query: GameServerClient`)

Sol側では初回のgh設定ファイル読取とWSL一覧がsandboxで拒否され、指定作業の読取りとして個別の承認付き実行で確認した。検証補助の既存Python実行はWindowsアプリケーション制御でブロックされたため使用していない。拒否された検証を合格とは記録しない。

## 実行した検証と限界

- Git状態、branch、PR #1、remote refs、protocol main SHAの確認。
- `git diff --check`: 最終修正後PASS。これは空白エラーの検査で、Swiftの構文・型検査ではない。
- 既存マーカー3画像をWindows `System.Drawing.Image`でデコード: PASS。青・床1254×1254、赤1536×1536。赤は拡張子PNGだがJPEG内容である。元のImageIO loaderを維持し、リソースを変更していない。
- Draft04/06/07のBlender成果物の存在を確認。アプリには読み込んでいない。
- 保護対象6文書のSHA-256を開始時内容と照合: 最終修正後6/6 PASS。
- `snapToHorizontalPlane`と`updateSmoothCorrection`を開始時ベースと比較: コメント・空白を除いたアルゴリズム2/2一致。delegate queue、観測値計算、Reset連携の変更は周辺に追加した。ソース保持は実機追跡回帰の合格とは異なる。
- Windows PATHと既存Ubuntu WSLの双方でSwift / swiftcなし。Swift型検査・テスト実行、Apple SDK buildは未実施。`tests/ARLogic` は実アプリsourceを使う未実行テストであり、PASSの証拠には使わない。

**実装検証: IMPLEMENTED_TEST_PENDING。Gate A〜D、追跡回帰、描画負荷: PENDING_REAL_DEVICE。**

高度な距離補正、角度依存虹色、本番3層発光マスク、USDZ、Draft06/07の星座接続の実アプリ統合は未完了。制作基準45°/1.1mはゲーム最終正解にしていない。実WebSocket/STATE_SYNC/他班結合は今回の対象外。

Gate手順・移譲候補は [AR_VERTICAL_SLICE_VERIFICATION.md](../AR_VERTICAL_SLICE_VERIFICATION.md)。Gate結果が未取得のため、今週のゴール達成・移譲準備完了とは判定しない（この記述は2026-10-07時点の履歴）。

## 最終受入の範囲

Task A〜Hのソース・関連文書を確認し、Mock経路の実装としてDraft PRへ進める。全体protocolのwire実装完了やSwift build成功の受入ではない。旧poster経路は検出診断だけにし、大謎進行に依存しない。Step 1/2に送信せず、Step 3成功時は送信前にラッチを立てる。overrideは入力検証後にsession/team別IDを記録し、巻戻しを防ぐ。Gate A〜Dの合格、床追跡回帰、描画性能、暫定正解角度の調整は引き続き保留。

Geminiの初期報告には実装到達の過大な表現があり、実際のdiffで公開型、表示ルール、Reset、タイマーの問題を見つけて修正指示を返した。最終報告は未実行テストを明記。今後も具体的な許可ファイルと受入条件を付け、非同期・状態遷移のレビューをSolが担当する。追加子タスクなし、fallbackなし。
