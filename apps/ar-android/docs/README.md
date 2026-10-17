# ar-android ドキュメント

Unity（AR Foundation 6.6 / ARCore）製 Android AR クライアントの要件・仕様・設計・試行錯誤の記録です。
人間と AI エージェントの両方が参照することを前提に、内容ごとにファイルを分けています。

## フォルダ構成

```text
docs/
├─ README.md                      … この目次
├─ open-questions.md              … 未決事項・要確認事項
├─ requirements/                  … 何を作るか（要件）
│  ├─ project-overview.md         … ゲーム全体での AR の役割
│  └─ ar-requirements.md          … AR 表示・トラッキングの機能／非機能要件
├─ specifications/                … 何がどう振る舞うか（仕様）
│  ├─ script-responsibilities.md  … スクリプトごとの役割と依存関係
│  └─ protocol-integration.md     … サーバー通信・フェーズと AR の対応
├─ design/                        … どう作るか（設計）
│  ├─ architecture.md             … 全体構成・初期化順・イベントの流れ
│  ├─ game-state-design.md        … ゲーム状態の持ち方と強制変更への対応
│  ├─ ar-tracking-design.md       … AR トラッキング詳細設計（ARTrackedImage 子要素方式）
│  ├─ ar-content-management.md    … コンテンツの生成・切り替え・表示ポリシー
│  └─ diagnostics.md              … 診断 HUD・ログ・実機テスト手順
└─ experiments/                   … 試行錯誤の記録（時系列）
   ├─ README.md                   … 記録のルールとテンプレート
   ├─ 2026-10-09-ios-poc08-hybrid-tracking.md
   ├─ 2026-10-09-arcore-drift-outlier-lock.md
   ├─ 2026-10-09-first-ar-field-test-plan.md
   ├─ 2026-10-17-arcore-initial-offset-lock.md
   └─ 2026-10-17-return-to-tracked-image-child.md
```

## 読む順番

| 目的 | 読むファイル |
|---|---|
| 初めて触る | `requirements/project-overview.md` → `specifications/script-responsibilities.md` → `design/architecture.md` |
| トラッキングを実装・調整する | `design/ar-tracking-design.md` → `design/diagnostics.md` → `experiments/` |
| 通信・フェーズを実装する | `specifications/protocol-integration.md` → `design/game-state-design.md` |
| 表示するコンテンツを追加する | `design/ar-content-management.md` |

## 外部の正本

通信仕様とゲーム進行の正本はリポジトリ直下の `packages/protocol/` にあります（この `docs/` から見て `../../../packages/protocol/`）。

- [ゲーム進行](../../../packages/protocol/docs/game-flow.md)
- [通信の横断ルール](../../../packages/protocol/docs/protocol-design.md)
- [メッセージカタログ](../../../packages/protocol/docs/message-catalog.md)
- [未決事項（全体）](../../../packages/protocol/docs/open-decisions.md)
- [JSON Schema](../../../packages/protocol/schemas/websocket-message.schema.json)

このフォルダの内容と `packages/protocol/` が食い違う場合は **`packages/protocol/` を優先** し、このフォルダを直してください。

## 記述ルール

- パスは相対パスで書く（絶対パスは書かない）。
- 仕様・設計を変えたら、コードと同じ変更でこのフォルダも更新する。
- 数値パラメータ（閾値など）は「初期値」と明記し、実機で調整したら `experiments/` に経緯を残したうえで設計書の値を更新する。
- 状態ラベル: 各ファイルの冒頭に `Status: Draft / Review / Fixed` を書く。
