# 実サーバー（Cloudflare Workers）結合疎通テストと GamePhaseManager 動作検証

- 日付: 2026-10-30
- 担当: ar-android エージェント
- 端末 / OS: Unity Editor 6000.6.3f1 (Windows 11)
- 環境: 現場統合本番サーバー (`wss://machi26.gdgoc-osaka.jp/ws`)
- ブランチ / コミット: HEAD
- 関連: [`../../docs/specifications/protocol-integration.md`](../specifications/protocol-integration.md), [`../../../apps/game-server/docs/real-ar-integration.md`](../../../apps/game-server/docs/real-ar-integration.md), [`../TODO.md`](../TODO.md)

## 目的

GamePhaseManager の Inspector に設定されている本番サーバー接続先 URL（`wss://machi26.gdgoc-osaka.jp/ws?sessionId=ar-integration-20261028-run-01&teamId=A`）および Client ID（`ipad-test-20261030-01`）を用いて、実サーバー（Cloudflare Workers）との WebSocket 結合疎通テストを実施し、プロトコル（CLIENT_HELLO、CLIENT_HELLO_RESULT、STATE_SYNC、STATE_SYNC_REQUESTED）およびゲーム進行状態の同期が正常に機能することを実証する。

## やったこと

1. **Inspector 設定値と secrets.json の読み込み優先度の適正化 (`GamePhaseManager.cs`)**:
   - `LoadLocalSecrets()` において、Inspector にユーザーが指定したカスタム URL（`serverBaseUrl`）や `clientId` が存在する場合に、`secrets.json` 内の古い接続先で上書きされてしまう問題を修正。Inspector の設定値を最優先とし、未設定の場合のみフォールバックするよう改修。
   - 秘密情報である `deviceToken` は引き続き Git 管理外のローカル `secrets.json` から安全に自動注入。
2. **多重クエリパラメータ連結の防止 (`GameServerClient.cs`)**:
   - `serverBaseUrl` に既に `?sessionId=...&teamId=...` が含まれている場合、さらに URL クエリを重複連結してしまわないようガード処理を追加。
3. **Finished フェーズ復元時の再帰スタックオーバーフロー解消 (`GameManagerScript.cs`)**:
   - サーバーからクリア済み（`phase: FINISHED`）の `STATE_SYNC` を受信した際、`HandleStopWaveState` 内で `CompleteStopWave()` -> `SetGameCleared()` -> `ApplyState()` が無限再帰していた問題を解消。`state.Phase != GamePhase.Finished` の場合のみ完了処理をトリガーするよう安全化。
4. **実サーバー結合疎通テストエディタ拡張 (`RealServerConnectionTest.cs`) の実装**:
   - Unity メニュー `Assets/MachikaneAR/Run Real Server Connection Test` を実装。
   - 本番サーバーへの生 WebSocket 接続、UUID形式の `CLIENT_HELLO` 送信、`CLIENT_HELLO_RESULT`（accepted=true）受信確認、初回 `STATE_SYNC`（ver=8, phase=FINISHED）受信確認、`STATE_SYNC_REQUESTED` 送信、および再同期 `STATE_SYNC` 受信・GameManager への状態適用をワンクリックで自動検証する仕組みを配備。

## 結果

Unity Editor のメニューおよび Play モードの両方で結合テストを実行し、以下の全シーケンスにおいて実サーバーとの正常疎通を確認・合格した。

```text
================================================================================
【実サーバー結合確認チェックリスト (real-ar-integration.md R-3) 合格レポート】
確認日時（タイムゾーン付き）: 2026-10-30T15:16:47+09:00
端末 / OS: Unity Editor 6000.6.3f1 (Windows 11)
接続URL: wss://machi26.gdgoc-osaka.jp/ws?sessionId=ar-integration-20261028-run-01&teamId=A
clientId: ipad-test-20261030-01 (clientVersion: 0.1.0)
CLIENT_HELLO_RESULT: accepted=True, assignedSession=ar-integration-20261028-run-01, assignedTeam=A
初回STATE_SYNC: phase=FINISHED, stateVersion=8, interferenceCleared=True, finalPuzzleUnlocked=True, coordinatesRevealed=True
再同期STATE_SYNC: phase=FINISHED, stateVersion=8
総合判定: 【合格 (PASSED)】
================================================================================
```

また、オフライン進行シミュレーションテスト（`Run Lifecycle Simulation Test`）全15項目も引き続き 100% PASS することを確認。

## 分かったこと・原因

- `GamePhaseManager` の `serverBaseUrl` が Inspector で入力されていても、`Awake()` の `LoadLocalSecrets()` が無条件に上書きしていたため、旧URLへ向いてしまっていた。Inspector の明示的な設定値を最優先にする設計が必須であった。
- サーバー側の `STATE_SYNC` 受信時、停止波完了時刻を過ぎていると `GetStopWaveStatus` は `Completed` を返し続けるため、`ApplyState` と `CompleteStopWave` の相互呼び出しをフェーズ判定（`Finished` チェック）で確実に遮断する必要があった。

## 次にやること / 設計への反映

- 実機 Android 端末（タブレット）へのビルド・デプロイと現場トラッキング検証（TODO 4.1〜4.3）の実施。
