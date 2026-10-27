# ar-android エージェント向けガイド

このディレクトリは **Unity（AR Foundation + ARCore）製の Android AR クライアント** です。
（`README.md` には Kotlin と書かれていますが、現在の実装は Unity です。）

## 作業前に必ず読むもの

1. [`docs/README.md`](docs/README.md) — ドキュメントの目次と読む順番
2. 作業内容に応じて、`docs/` 配下の該当ファイル
   - スクリプトの責務: [`docs/specifications/script-responsibilities.md`](docs/specifications/script-responsibilities.md)
   - AR トラッキング設計: [`docs/design/ar-tracking-design.md`](docs/design/ar-tracking-design.md)
   - 通信・ゲーム進行: [`docs/specifications/protocol-integration.md`](docs/specifications/protocol-integration.md)
3. 通信仕様の正本はリポジトリ直下の `packages/protocol/`（このディレクトリから見て `../../packages/protocol/`）
4. 先行実装・アセット仕様の参照先: `../ar-ios/`（このディレクトリから見て `../ar-ios/`。iOS版の先行ロジック・演出仕様・3DモデルのBlenderプロジェクトやPBR素材が存在）

## ルール

- 開発作業を行う際は、必ず `../ar-ios` フォルダを閲覧・参照し、先行実装のロジックやアセット（未知物質の寸法・テクスチャ・演出等）と整合性を保つ。
- 作業が一区切りついた段階で、適宜自動で git へのコミットを行う。
- **コミットメッセージは必ず日本語で行い、英語は使わない方針とする。**
- **タスク管理と進捗更新**: 実装計画は [`docs/TODO.md`](docs/TODO.md) で管理する。実装が完了したタスクは計画から削除（または完了セクションへ移動・削除）し、新たなタスクが生じた場合は適宜追記して、常に最新の残り作業が明確になるよう進捗に合わせて内容を変更する。
- 設計・仕様を変えた場合は、コードと同じ変更で `docs/` を更新する。
- 実機で試した結果（成功・失敗とも）は `docs/experiments/` に記録する。テンプレートは [`docs/experiments/README.md`](docs/experiments/README.md)。
- ドキュメント内のパスは **相対パス** で書く。絶対パス（`C:\Users\...` など）は書かない。
- `docs/` は Unity の `Assets/` 外にあるため、Unity のインポート対象にならない。`.meta` ファイルは不要。
- `Library/`, `Temp/`, `Logs/`, `UserSettings/` は編集しない。
