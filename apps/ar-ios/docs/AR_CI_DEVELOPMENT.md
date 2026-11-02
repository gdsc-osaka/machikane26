# ローカル検証と過去のCI

## GitHub Actions（手動実行）

`.github/workflows/ar-ios-build.yml`は手動実行専用です。private repoではmacOS runnerの実行時間がLinuxの10倍で消費されるため、push・PR・mainへのマージでは起動しません。

1. Actionsタブ →「AR iOS build (manual)」→「Run workflow」で、ブランチと`mode`を選んで実行します。
   - `build-and-package`（既定）: macOS 15 / Xcode 16.4でARLogicテストとunsigned buildを通し、成功したときだけZIPを作ります。
   - `package-only`: ビルド検証なしでZIPだけ作ります（Ubuntu・約1分）。
2. 実行結果ページのArtifactsから **`MachikaneAR-iPad-<commit>.zip`** をダウンロードします。`tools/playgrounds/package-ipad.mjs`がコミット済みのバイトから作ったZIPを、Actionsの再圧縮なしでそのまま配布します。ZIP直下は`MachikaneAR-<commit>.swiftpm/`だけです。
3. iPadの「ファイル」でZIPをタップして展開し、`MachikaneAR-<commit>.swiftpm`をSwift Playgroundsで開きます。フォルダー名にコミットが付くので、旧版と同じ「ダウンロード」フォルダーに展開しても名前が重複しません。不要になった旧版は削除してください。

workflowは`package-ipad.mjs --versioned-root`でフォルダー名にコミットを付けます。オプションなしで実行した場合は、従来どおり`MachikaneAR.swiftpm/`になります。

`ar-build-logs-*`は診断ログ（`.log`）だけなので、Swift Playgroundsでは開けません。ZIPの保持期間は7日、ログは3日です。Xcodeビルドの成功は、iPadでの取り込み・実機動作の確認を意味しません。

## ローカル

全体repoルートから次を実行します。macOSはXcodeとSwiftが必要です。

```sh
cd apps/ar-ios
bash scripts/ci/test-ar-logic.sh
bash scripts/ci/build-ios.sh
```

Windowsではapps/ar-iosから `scripts\test-ar-logic.cmd` または `./scripts/test-ar-logic.ps1` を実行します。swiftcが必要で、ARKit本体のビルドはmacOSで行います。

[個人repoの過去のCI検証](AR_CI_VERIFICATION.md)は移譲先の検証結果ではありません。[当時のCI手順](https://github.com/TITANdayo/machikaneAR_TITANdayo/blob/811a6c27191ac3501b3c74156bc33c6fd1c29cea/docs/AR_CI_DEVELOPMENT.md)も履歴です。

[アプリ転送手順](../MachikaneAR.swiftpm/README.md)・[実機確認](AR_VERTICAL_SLICE_VERIFICATION.md)を参照。新環境のビルド、Blender再生成、本番モデル・会場・耐久は未検証です。
