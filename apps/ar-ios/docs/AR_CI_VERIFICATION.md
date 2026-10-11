# macOS CI 検証記録

2026-10-08。対象は個人repo`TITANdayo/machikaneAR_TITANdayo`のみ。
Base: PR #2 head `12dd2c86160e1f33626e0b58961f00f28d739f34`。
Branch: `codex/macos-build-validation`。

## 実行結果

| 試験 | commit | GitHub run | 結果 |
|---|---|---|---|
| 原.swiftpm直接buildと比較用project | `2936d9e` | [初回](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/37705991752) | 原アプリbuild成功、ロジック67/67。比較projectは画像梱包検査で失敗。全runはfailure |
| 直接buildへ一本化 | `a0b87c4` | [正常](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/37706282315) | success。全アプリcompile/link、bundle検査、ロジック合格 |
| 意図的Swift型エラー | `f978d5a` | [失敗検出](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/37706461682) | failure、xcodebuild exit65。ロジック合格でもアプリエラーは検出 |
| 型エラー除去後のpush | `4e73783` | [旧run](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/37706656526) | build/test step合格後、同branchの手動run開始でcancelled。全run成功証拠には使わない |
| 型エラー除去後の手動起動 | `4e73783` | [正常復旧](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/37706707209) | success。67/67、原.swiftpm全体build、bundle検査合格 |

`gh workflow run ar-build.yml --repo TITANdayo/machikaneAR_TITANdayo --ref codex/macos-build-validation`でworkflow_dispatch成功。run headShaを確認してから受入。手動起動により同branchの旧runがcancelledになり、concurrencyも確認した。

## コンパイルとログ取得の証拠

標準`macos-15`ランナーの実ログ: macOS 15.7.9、Xcode 16.4 (16F6)、Apple Swift 6.1.2、iOS 18.5 SDK。App Playgroundの`MachikaneAR`schemeで15件の本番Swift sourceを含むiOS arm64 build。署名を無効化し、有料Developer契約・certificateなし。

正常復旧ログに`** BUILD SUCCEEDED **`、`TEST SUMMARY: 67 / 67 passed`、3画像の`Bundled:`、camera説明・iPad専用設定の検査成功を確認。

意図的エラーとして`Sources/CINegativeProbe.swift`へ一時的に:

```swift
let ciIntentionalCompileError: Int = "CI_INTENTIONAL_COMPILE_ERROR"
```

`gh run view 37706461682 --log-failed`から`CINegativeProbe.swift:2:38: error: cannot convert value of type 'String' to specified type 'Int'`、`BUILD FAILED`、exit65を取得。失敗runでもartifactをdownloadできた。ファイルを削除して再commit/pushし、手動runで成功を再確認した。最終source・Package.swift・Info.plist・元の3画像はbaseと差分なし。二重管理するXcode projectは残していない。

正常復旧artifactは7,764 bytesのテキストログだけ。保持期限は2026-10-11。DerivedData/app/xcresultなし。課金設定・repo公開範囲を変更していない。正確なアカウント残枠・Student資格は未確認。

## ローカル検証・未実行

- PASS: bash構文検査、Windows PowerShell parser構文検査、Git差分空白検査。
- 初回の比較用Xcode project生成検査はPASSだったが、直接build可能と実行で分かったため最終構成から削除した。
- Windowsでのロジックテスト実行: **未確認**（Swift未導入）。PowerShell版はscript実行ポリシーで拒否された。追加したCMD版は実際に実行し、Swiftなし時の導入URL表示・exit1を確認。PowerShellポリシーや権限を変更せず、CMD版・公式導入方法とCIによる代替実行を用意した。
- iPadOS・実機Playgroundsのバージョン: ユーザー確認待ち。公開情報と実機toolchainを混同しない。
- Playgrounds内build、AR tracking/camera/rendering、Gate A〜D、長時間性能: **PENDING_REAL_DEVICE**。TODO実機チェックは変更しない。
- 原アプリbuildには既存のinterface orientation警告とAppIntentsなしのmetadata警告がある。コンパイルエラーではない。iPadでの実行成功を意味しない。

## Gemini委譲

agy_ar / gemini-3.8-flash-medium / max_children=0を使用。job`1630a1e0-2e1e-4240-b2f1-b6909bd696e8`はGoogle account eligibilityチェックで10秒後に失敗（exit1、reportなし、source変更なし、denied_actionsなし）。認証確認が必要な外部環境の失敗であり、実装能力の失敗とは判定しない。

`GEMINI_FALLBACK`: SolがCI/script/docを実装・review・検証した。別モデル・子agentは起動せず、Google認証やagy権限設定は変更していない。Git操作はSol。既存未コミットのBlender成果物と更新資料は保持し、commitに混ぜていない。
