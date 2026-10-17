# Push前の収録範囲レビュー（2026-10-11）

対象はapps/ar-iosのみ。CI workflow・ルート設定・共通protocol・他班コードは変更しません。

- 除外: 個人エージェント設定、内部Git、ビルド/実行キャッシュ、署名・環境設定、Blenderバックアップ、Draft01と旧寸法final、旧PoCアプリ、Sites配備設定。
- 保持: 本体とテスト、ローカル検証スクリプト、現行マーカー、制作依存を含むDraft02〜07、E01制作元、参考ブラウザプレビュー、Android移植資料、過去の検証記録。
- 原本: Swift/Package/Info.plistとblend/PNG/PDFのハッシュ一致を確認。最大ファイルは約22.1MiB。
- パターン検査: private key、GitHub/API key、認証情報付きURLの該当なし。個人設定・署名ファイル・キャッシュの収録なし。
- 静的確認: 同梱リンク、Python構文とパス、プレビュー依存とJS構文、印刷キットと受入先ignore規則を確認。新環境でのSwiftビルドとBlender再open、実通信・本番モデル・会場・耐久は未完了。

専用ブランチからPRで受入レビューし、マージはユーザーが行います。全体repoへのCI追加は別途相談します。
