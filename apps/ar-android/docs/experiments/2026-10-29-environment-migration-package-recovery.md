# 端末移行に伴うパッケージ依存関係復元・コンパイルエラー解消および .gitignore 修正

- 日付: 2026-10-29
- 担当: Android班
- 端末 / OS / ARCore バージョン: Windows 11 (開発機移行), Unity 6 (6000.6.3f1)
- 環境: 新規移行先開発PC
- ブランチ / コミット: `feat/ar-android-ui`
- 関連:
  - [`../TODO.md`](../TODO.md)
  - [`2026-10-27-production-ready-field-verification-and-performance.md`](2026-10-27-production-ready-field-verification-and-performance.md)

## 目的

これまで開発を行っていた端末とは別の端末に移行した際、ライブラリ参照起因のコンパイルエラー（CS0246: `Newtonsoft`, `JsonProperty` 等が見つからない）が大量に発生していた。
原因を究明し、依存関係を復元してコンパイルエラーを解消するとともに、今後の端末移行や共同開発で再発しないよう根本原因を解決する。

## やったこと

1. **エラーログ調査**:
   - `Logs/Editor.log` を確認し、`Assets/Scripts/Network/GameServerProtocol.cs`、`GameServerClient.cs`、`DeviceControlClient.cs` で `using Newtonsoft.Json;` および `JsonProperty` 属性が未解決になっている（`CS0246`）ことを特定。
2. **原因調査**:
   - リポジトリルートの `.gitignore` を確認したところ、252行目に `**/[Pp]ackages/*`（NuGet用）が存在していた。
   - このため、Unity プロジェクト配下の `apps/ar-android/Packages/` フォルダ全体が誤って Git 除外されており、`Packages/manifest.json` がリポジトリで管理されていなかった。
   - 新端末にリポジトリを clone して Unity を初回起動した際、デフォルトの最小構成の `manifest.json` が新規生成され、必要な外部パッケージが欠落していた。
3. **パッケージ構成の復元**:
   - `Packages/manifest.json` に以下のパッケージを登録:
     - `com.unity.nuget.newtonsoft-json`: `"3.2.2"` (JSONシリアライズ)
     - `com.unity.render-pipelines.universal`: `"17.6.0"` (URPレンダリングパイプライン)
     - `com.unity.xr.arcore`: `"6.6.2"` (Android ARCore実行)
     - `com.unity.ugui`: `"2.6.0"` (UI / TextMesh Pro)
     - `com.unity.inputsystem`: `"1.20.0"` (新Input System)
     - `com.unity.xr.arfoundation`: `"6.6.2"` (AR Foundation)
4. **恒久対策（.gitignore 修正）**:
   - リポジトリルートの `.gitignore` に以下を追加し、Unity のパッケージ管理ファイルが除外されないよう修正:
     ```gitignore
     !**/[Pp]ackages/manifest.json
     !**/[Pp]ackages/packages-lock.json
     ```
5. **Unity バッチモード検証**:
   - Unity をバッチモード（`-batchmode -quit`）で起動し、パッケージ解決およびコンパイルを実行。CS0246 エラーが完全に解消されることを確認。
   - `GameLifecycleSimulationTest.RunTest` をバッチモードで実行し、全12ケースのライフサイクル進行テスト（観測、干渉、中謎解除、大謎進行、停止波、管理接続、QR生成、度数統一座標等）がすべて PASS することを確認。

## 結果

- **C# スクリプトコンパイル**: エラーゼロ（正常コンパイル）
- **GameLifecycleSimulationTest**: 12/12 ケースすべて PASS
  - `[PASS] 1. 観測フェーズ開始確認`
  - `[PASS] 2. 干渉開始（ノイズ表示）確認`
  - `[PASS] 3. 中謎解除（ノイズ除去演出）確認`
  - `[PASS] 4. 大謎解禁確認`
  - `[PASS] 5.1〜5.3 Step 1〜3 TryScanFinalPuzzle 成功確認 (RA 210°, DEC -60°)`
  - `[PASS] 6. 最終送信待機状態確認`
  - `[PASS] 7. 停止波スケジュール確認`
  - `[PASS] 8. ゲームクリア確認`
  - `[PASS] 9. セッションリセット確認`
  - `[PASS] 10. 管理接続セッション切替パース確認`
  - `[PASS] 11. 参加用QRメッセージパース & 純粋C# QRコードテクスチャ生成確認`
  - `[PASS] 12. 度数統一座標 (RA 284°, DEC 14°) 検証確認`
  - `=== [全テスト成功] サーバー不在時のゲーム全体ライフサイクルが正常に進行可能であることを実証完了 ===`

## 分かったこと・原因

- モノレポ構造において、上位階層の `.gitignore` に `**/[Pp]ackages/*` というワイルドカード指定が存在すると、Unity プロジェクト配下の `Packages/manifest.json` も除外対象となってしまう。
- Unity では `Packages/manifest.json` と `Packages/packages-lock.json` が Git 管理対象として必須であり、これを `.gitignore` で明示的に除外解除（`!` 指定）することで、別端末へのクローン時にも同一のパッケージ環境が自動復元される。

## 次にやること / 設計への反映

- 変更点（`.gitignore`、`Packages/manifest.json`、`Packages/packages-lock.json`）を Git にコミットし、他メンバーや別端末でも即座に正常起動できるようにする。
