# 演出の参考プレビュー

[effects/](effects/) は42件の制作管理用ギャラリーで、制作中のE01/E09/E33と未作成の枠を含みます。本番ARやAndroidの実装ではありません。

全体repoルートから `python -m http.server 5173 --directory apps/ar-ios/previews/effects` を実行し、`http://localhost:5173/working/` を開きます。ルート相対URLを使うため、指定ディレクトリをHTTPルートにしてください。静的検証と視覚・実機合格を区別します。SitesのGit/配備設定は含めません。


## E37 15秒完成版（2026-10-17）

[E37専用スタジオ](effects/e37/v7/preview/index.html)と[引き継ぎ](../docs/effects/E37_FINAL_2026-10-17.md)を追加。Webは上部、ARは右側のコンパス。無音のCanvas2D制作プレビューで、本体AR実装ではありません。他41演出の登録内容は保持しています。

E26/E27/E28のtelemetry採用版とE37軌道改修版を追加同期（2026-10-17）。各effects/E##/ページから閲覧可能。ネイティブARは未実装・未検証です。


## 最新の採用版（2026-10-21 snapshot）

[adopted/](adopted/README.md)に全編13区間・ゲージ改修・水平HUDを追加。従来effects/の42件ギャラリーは保持。[起動・録画手順](../docs/production/ADOPTED_PREVIEW_RESUME.md)。
