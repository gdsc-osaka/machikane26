# 移譲準備記録

2026-10-11。元repo HEAD 811a6c27191ac3501b3c74156bc33c6fd1c29cea とローカル未追跡制作成果を選別。受入先確認SHA 4ef8ef100220c07e266c086a00c4a0b165ac1961。アプリ実装とblend/PNG/PDFは原本を保持。ドキュメントと生成スクリプトを移譲コピー上で修正。

[検証結果](HANDOFF_VALIDATION.json)と[ファイル一覧・SHA256](../HANDOFF_MANIFEST.json)を参照。manifest自身と検証結果・記録は循環を避けるためハッシュ対象外。移譲先CI、Blenderの再生成・再open、iPad/Android実機、本番モデル・距離補正・会場・耐久は未検証。個人repoの過去合格は移譲先の合格証拠ではない。

CI workflow・ルート設定は今回含めません。追加・置換対象は `apps/ar-ios/**` のみ。共通protocolや他班コードは変更しない。公開やpushはこの準備に含めない。
