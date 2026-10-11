# ローカル検証と過去のCI

今回の移譲はCI workflowを含みません。全体repoへのCI導入は担当者と別途相談します。

全体repoルートから次を実行します。macOSはXcodeとSwiftが必要です。

```sh
cd apps/ar-ios
bash scripts/ci/test-ar-logic.sh
bash scripts/ci/build-ios.sh
```

Windowsではapps/ar-iosから `scripts\test-ar-logic.cmd` または `./scripts/test-ar-logic.ps1` を実行します。swiftcが必要で、ARKit本体のビルドはmacOSで行います。

[個人repoの過去のCI検証](AR_CI_VERIFICATION.md)は移譲先の検証結果ではありません。[当時のCI手順](https://github.com/TITANdayo/machikaneAR_TITANdayo/blob/811a6c27191ac3501b3c74156bc33c6fd1c29cea/docs/AR_CI_DEVELOPMENT.md)も履歴です。

[アプリ転送手順](../MachikaneAR.swiftpm/README.md)・[実機確認](AR_VERTICAL_SLICE_VERIFICATION.md)を参照。新環境のビルド、Blender再生成、本番モデル・会場・耐久は未検証です。
