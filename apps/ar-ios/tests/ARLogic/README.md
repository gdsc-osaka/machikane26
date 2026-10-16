> 2026-10-10更新: ユーザーがGate A〜Dの実機確認完了と正常動作を報告（USER_REPORTED_PASS）。以下の実機待ち記述は報告前の履歴。機種・iPadOS・Playgrounds版・試験SHA・測定値は未取得であり、会場・耐久・本番モデル・実通信の検証は未完了。

# ARLogic Standalone Test Suite

> 2026-10-16更新: 大謎の正解をYaw 90°／135°／210°、Elevation全Step45°へ変更し、テスト入力も更新しました。以下の67/67合格は変更前のCI実績であり、今回の変更後の実行結果ではありません。

このディレクトリには、AR班の純粋ゲームロジックおよびトランスポート抽象（Foundation標準ライブラリのみ依存、Apple `simd` フレームワークへの依存を排除）を実機やUIフレームワークなしで検証できるスタンドアロンテストが含まれています。

> [!IMPORTANT]
> **実行ステータス**: **`VERIFIED_CI`（2026-10-08、67/67合格）**
> GitHub標準macOSランナー、Xcode 16.4 / Swift 6.1.2のSwift 5言語モードで実行。詳細とrun URLは[CI検証記録](../../docs/AR_CI_VERIFICATION.md)。WindowsではSwift未導入・PowerShell実行ポリシーにより実行未確認。iPadのAR動作と非同期GameStateシーケンスはこのテストの検証範囲外で、引き続き`PENDING_REAL_DEVICE`。

---

## 検証対象

1. **角度計算 & Wraparound & 許容誤差境界値（`AngleCalculator.swift`）**:
   - 未知物質中心とカメラ間の相対Yaw（方位角）、Elevation（仰角）、距離の算出（Foundationポータブル実装）
   - 179° と -179°（2°差）、0° と 350°（10°差）などの境界値角度差 wraparound 判定
   - 許容誤差の包含境界値（Exact inclusive edges: `target ± tolerance` の境界内判定および直後判定の除外）
2. **SCANボタン照準評価 & 3 Step進行（`FinalPuzzleStateMachine.swift`）**:
   - 未解禁状態・トラッキング未完了時のスキャン拒否
   - Filter不一致時の進行阻止（Step 1 BLUE、Step 2 RED、Step 3 PURPLE）
   - 現行Step設定（Yaw/Elevation）と許容範囲（全Step共通でYaw ±15.0° / Elevation ±12.0°）の検証。境界値は含める
   - 目標角度未達時の進行阻止（Step 1: 90°/45°、Step 2: 135°/45°、Step 3: 210°/45°）。計測値−150°と目標210°の等価性も検証
   - 毎フレーム自動進行せず、SCANボタン押下時のみ判定・進行する仕様の検証
   - Step 1 での模様Layer A剥離、Step 2 での模様Layer B剥離、Step 3 での星座ブースト発光
3. **大謎完了イベントの二重送信防止**:
   - Step 3 到達時に `FINAL_PUZZLE_COMPLETED` 送信フラグが**1回だけ**成立すること
   - 完了後の追加スキャンでイベントが再発火しないこと
4. **Staff強制復旧（`FINAL_PUZZLE_STEP_SET`）のアトミック検証 & 単調性保護**:
   - 不正UUID文字列、不正Step値（4）の即時アトミック拒否
   - Step 3での座標必須、Step 1での非nil座標拒否。座標範囲外デコードの実行テストは未追加
   - 同一 `overrideRequestId` の重複受信を破棄
   - 既に手動進行したStepより過去のStep指示を受信しても巻き戻さない単調増加保護（Monotonic Safeguard）
   - 通常プレイでStep 3クリア後にサーバー応答待ち（座標nil）の状態でStep 3指示を受信した場合の座標保存
5. **Session Reset（状態初期化）**:
   - `keepAppliedOverrides: true` 時のコンテキストスコープ別重複キャッシュ保持と、`false` 時の完全リセット挙動
6. **Transport Mockクライアント Round-Trip、Stop Wave & 送信ログ記録（`GameServerClient.swift`）**:
   - `ServerEventEnvelope` によるセッションID・チームIDの整合確認
   - 送信イベント（`INTERFERENCE_REMOVAL_PRESENTED`, `FINAL_PUZZLE_COMPLETED`）に対するMock応答
   - `STOP_WAVE_EFFECT_STARTED` のfractional RFC3339生成とパース。非同期`GAME_CLEARED`発火・Reset時キャンセルはこの同期テストでは検証せず、Gate Dで確認
   - クライアント送信ログ（`outboundLog`）の保存順序とサマリーの検証

---

## 実行方法（macOS / Linux / CI環境）

Windows用の実行スクリプトは`../../scripts/test-ar-logic.cmd`（PowerShell版は`.ps1`）、macOS CI用は`../../scripts/ci/test-ar-logic.sh`。最新の導入・CI結果取得・iPad転送手順は[AR_CI_DEVELOPMENT.md](../../docs/AR_CI_DEVELOPMENT.md)。以下の手動compileも利用可能。

```bash
swiftc \
  MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift \
  MachikaneAR.swiftpm/Sources/Game/Filter.swift \
  MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift \
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift \
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift \
  MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift \
  tests/ARLogic/main.swift \
  -o tests/ARLogic/ar_logic_tests

./tests/ARLogic/ar_logic_tests
```

Windows環境（Swift Toolchain導入済みPowerShell）:
```powershell
swiftc `
  MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift `
  MachikaneAR.swiftpm/Sources/Game/Filter.swift `
  MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift `
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift `
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift `
  MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift `
  tests/ARLogic/main.swift `
  -o tests/ARLogic/ar_logic_tests.exe

.\tests\ARLogic\ar_logic_tests.exe
```

終了コード0で全テスト合格となります。
