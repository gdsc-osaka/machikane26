# 採用版をノートPCで起動・編集・録画する

更新: 2026-10-23。対象はゲージ修正済みの全編13区間（演出時間101.95秒）。ブラウザー演出の制作環境です。Swift/RealityKit本体、iPad追跡、本番通信、会場ハードウェアを完成扱いしません。

## 初回セットアップ（Windows PowerShell）

GitとNode.js 22以上を用意します。DSH、Google Cloud認証、OneDrive、Codex、Sitesへのログインはローカル制作に不要です。

```powershell
git clone https://github.com/gdsc-osaka/machikane26.git
Set-Location 'machikane26/apps/ar-ios/tools/adopted-preview'
npm.cmd ci
npm.cmd run install:browser
npm.cmd run verify
npm.cmd start
```

http://127.0.0.1:8793/ を開きます。「全編を通して確認」で再生します。停止はCtrl+C。ポートが使用中なら `npm.cmd start -- --port=8794`。macOS/Linuxでは同じ手順のnpm.cmdをnpmへ読み替えます。初回のみnpmパッケージ、Chromium、FFmpegのダウンロード通信が必要です。OS別の実行検証範囲は検証記録を参照してください。

## 次回の再開

```powershell
git status
# 未コミットの編集がある場合は保存・commitしてからpullする
git pull --ff-only
Set-Location 'apps/ar-ios/tools/adopted-preview' # repoルートから
npm.cmd ci
npm.cmd run install:browser
npm.cmd start
```

依存が変わらなければ毎回のci/browser installは省略できます。mainから短命の作業ブランチを作り、必要なファイルだけcommitします。

## 編集するファイル（ビルド不要）

| 相対パス（apps/ar-ios/previews/adopted/から） | 役割 |
|---|---|
| adopted-player.js | 全編の区間・順序・尺 |
| opening/scene.js, opening/renderer.js, opening/cavity.js | 冒頭の連続性と穴の着色保持 |
| revised/config.json, revised/renderer.js | 相対投影と視点。仰角45°、元PURPLEを維持 |
| revised/E22.js, revised/E23.js, revised/progress-hud.js | 光粒子散乱とゲージ進行・スリップ |
| finale/scene.js | 星図照合から水平HUD・停止波への接続 |
| e37/v7/modules/ | HUD内の停止波本体 |
| modules/ | 比較用の採用原版。通常は変更しない |

テキストエディターで修正してブラウザーを再読み込みします。distから移した手編集ソースなので、このディレクトリを生成物扱いで消さないでください。ルート相対URLを使うため、file://やrepoルートをHTTPルートにして開かず、同梱サーバーを使います。

## 横長・無音の録画

サーバーを別途起動しなくても、recordコマンドが専用ポートを確保して全編を連続再生します。

```powershell
npm.cmd run verify
npm.cmd run record -- --output=output/review-01.webm
npm.cmd run verify:video -- output/review-01.webm
```

1280×720、30fpsのWebM/VP9、無音、標準2200kbps。実際の滑らかさはPC性能にも依存します。映像のカット編集はしません。区間切替の読み込みで演出時間より録画尺が少し長くなる場合があります。出力先は無視対象output/で、同名ファイルは上書きしません。JSONとデコード確認用コンタクトシートも残ります。

20,000,000バイト以上ならコマンドが失敗状態を返します。画質と容量は編集内容にも依存するため、次のように新しい名前でビットレートを下げて再録画します。

```powershell
npm.cmd run record -- --bitrate=1800k --output=output/review-02.webm
npm.cmd run verify:video -- output/review-02.webm
```

短い動作確認だけなら `npm.cmd run record -- --seconds=3 --output=output/check.webm`。JSONにpartial:trueが付き、全編合格とは区別します。既存の17.73MB通し動画は[採用版サイト](https://machikane-ar-adopted.titandayo.chatgpt.site/review/?v=full-gauge-10)から取得できます（サイト閲覧権限が必要）。動画はGitに重複保存しません。

## 依存関係・トラブル対応

- Playwright 1.64.1 / ffmpeg-static 5.3.0をpackage.jsonとlockfileで固定。npm ciで取得します。新しいnpmのスクリプト許可制にもffmpeg-staticの固定版だけを許可しています。
- Browserが無ければnpm run install:browserを再実行。LinuxでOSライブラリ不足なら、必要な権限を確認してnpm exec playwright install --with-deps chromiumを使います。
- FFmpegの取得がネットワーク制約で失敗した場合は、利用可能なFFmpegの実行ファイルを環境変数FFMPEG_PATHに指定できます。Nodeからspawnするので、パスにスペースがあっても別途引用符を値に含めません。
- 通常は同梱Chromium。明示的に既存Edgeを使いたいときだけPREVIEW_BROWSER_CHANNEL=msedgeを指定できます。既存ブラウザーの認証プロファイルは使いません。
- ブラウザー自動検証・録画はローカルサーバー以外へのリクエストを拒否します。追加AI利用はありません。
- iOS本体のビルド・実機確認は既存のmacOS CI/iPad手順に従います。WindowsだけでiOSビルドができるという意味ではありません。

## Blenderと資料

採用E37の編集元はapps/ar-ios/assets/effects/E37/production/e37/v7/blender/です。v7の生成は兄弟v5の入力blend/manifestも使うため、必要なv5も保持しています。未知物質はassets/unknown_substanceのDraft02〜07の入力チェーンを保持します。過去のdraft01は現行採用版ではありません。

Blender 5.2系で該当blendを開いて編集します。未知物質のスクリプトはAR_ASSET_ROOTへcheckout内assets/unknown_substanceの絶対パスを指定し、作業用の入力blendを開いてから実行します。元のOneDriveパスは不要です。E37のPNG再生成時は生成物を目視してからpreviews/adopted/e37/v7/assets/へ同期します。今回、Blenderの再レンダーとiOS書き出しは実行していません。

## 同期の方針

チーム向け採用仕様は全体repoで管理し、個人repoでの改修は差分をPRで戻します。二つのリポジトリのSwift本体を丸ごと上書きして揃えません。SOURCE_MANIFEST.jsonは配布時点の採用版由来とファイルSHA256です。作業開始後の意図的な編集はgit diffで管理します。SitesのID・資格情報、ADC/OAuth、DSHセッションは同期対象外です。
