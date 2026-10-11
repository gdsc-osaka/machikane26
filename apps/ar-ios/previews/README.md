# 演出の参考プレビュー

[effects/](effects/) は42件の制作管理用ギャラリーで、制作中のE01/E09/E33と未作成の枠を含みます。本番ARやAndroidの実装ではありません。

全体repoルートから `python -m http.server 5173 --directory apps/ar-ios/previews/effects` を実行し、`http://localhost:5173/working/` を開きます。ルート相対URLを使うため、指定ディレクトリをHTTPルートにしてください。静的検証と視覚・実機合格を区別します。SitesのGit/配備設定は含めません。
