> 2026-10-10更新: ユーザーがGate A〜Dの実機確認完了と正常動作を報告（USER_REPORTED_PASS）。以下の実機待ち記述は報告前の履歴。機種・iPadOS・Playgrounds版・試験SHA・測定値は未取得であり、会場・耐久・本番モデル・実通信の検証は未完了。

# AR Vertical Slice 実装・検証記録

> 2026-10-16更新: 以下の再確認手順は、新しい正解角度（Yaw 90°／135°／210°、Elevation全Step45°）に更新しました。冒頭の過去のCI・実機合格報告は旧角度の実績であり、新しい角度での合格を示しません。変更後のGate B／C再確認が必要です。

作成日: 2026-10-07
対象リポジトリ: `TITANdayo/machikaneAR_TITANdayo`
作業ブランチ: `codex/ar-standalone-vertical-slice` (Base SHA: `7073279383c11fff5155d89d777f0b88d5887a4d`)
全体リポジトリ参照protocol: `gdsc-osaka/machikane26` commit `5a1ae38131c7b5d381db4ed77f0d423e9536e13c`

> [!IMPORTANT]
> **検証ステータス**: **`IMPLEMENTED_TEST_PENDING` / `PENDING_REAL_DEVICE`**
> 現在のWindows作業環境には Swift コンパイラ（`swiftc`）および iOS / ARKit ランタイム環境がないため、コードの静的差分確認のみを実施しています。型検査・単体テスト実行・Swift Playgrounds/iPad実機動作は未実行（PENDING）です。

> 2026-10-08追記: 上記は10-07の記録。現在はGitHub macOSのXcode 16.4で元App Playgroundの全体ビルドと67/67ロジックテストを確認済み（[CI記録](AR_CI_VERIFICATION.md)）。この文は10-08の履歴。10-10のGate A〜Dユーザー合格報告は冒頭を参照。本番描画・会場・耐久は未検証。

---

## 1. プロトコル整合（Protocol Alignment）

全体リポジトリ `packages/protocol` の現行仕様（Schema / Message Catalog / Game Flow）に対し、本リポジトリの型定義および抽象化層を整合させました。

| 項目 | 旧AR実装 / Drive検討案 | 現行Protocol（本実装） | 備考 |
| :--- | :--- | :--- | :--- |
| **ゲームフェーズ** | `STANDBY`, `SMALL_RIDDLE`, `MEDIUM_RIDDLE`, `LARGE_RIDDLE`, `COMPLETED` | `OBSERVATION`, `ANALYSIS`, `INTERFERENCE`, `FINAL_TRANSMISSION`, `FINISHED` | ローカルの表示状態（ノイズ、ステップ、スリップ）と通信フェーズを分離 |
| **接続通知** | `CLIENT_READY` (独自) | `CLIENT_HELLO` (来週実通信用) | 現行protocolのEnvelope・型に準拠（今週はMock内部管理） |
| **干渉開始** | `UNKNOWN_SIGNAL_RECEIVED` | `INTERFERENCE_STARTED` | AR画面にノイズ・警告表示、Filter強制クリア＆ロック |
| **干渉解除** | `INTERFERENCE_CLEARED` + 指定床ID | `INTERFERENCE_CLEARED` (`cleared: true`) | 特定床マーカー強制を廃止しprotocol準拠 |
| **解除提示通知** | `STAR_PATTERN_OBSERVED` | `INTERFERENCE_REMOVAL_PRESENTED` | payloadはSchema通り空オブジェクト `{}` |
| **大謎完了通知** | `TRACE_COMPLETED` | `FINAL_PUZZLE_COMPLETED` | payloadは空 `{}`。3 Step完了時に1回のみ送信 |
| **Staff強制復旧** | `STAFF_FORCE_*` | `FINAL_PUZZLE_STEP_SET` | `overrideRequestId` (UUID), `step` (1..3), `coordinates` のアトミック事前検証 |
| **座標提示形式** | AZ xxx° / EL xx° (方位/仰角) | `ra: Int` (0..23), `dec: Int` (0..90) | 赤経・赤緯形式。範囲外値をデコード時に拒否 |
| **停止波演出** | AR独自タイマー | `STOP_WAVE_EFFECT_STARTED` | `startedAt`を保持し、`endsAt`で演出終了。未来の開始時刻への同期は未実装 |
| **クリア通知** | なし（ARローカル完了） | `GAME_CLEARED` (`clearedAt`) | Web向け配信だがMock受信して演出対応 |
| **非ゴール** | `STATE_SYNC` | 型定義のみ保持、動作なし | 今週のVertical Slice対象外として実装を切り離し |

---

## 2. アセット・簡易表示と本番仕様の差分

| 項目 | 旧PoC (POC08) | 本実装 (Draft04 X-Ray準拠) | 本番目標 (Blender最終モデル) |
| :--- | :--- | :--- | :--- |
| **観測孔寸法** | 開口径70cm、縁2.5cm | **開口径80cm (radius 0.40m)**、薄い床面スキャン境界 (1.5cm) | X-Ray透過表示。地表の盛り上がった物理ヘリや瓦礫はなし |
| **未知物質寸法** | 直径42cm、地下40cm | **直径48cm (radius 0.24m)**、**地下25cm (depth 0.25m)** | 幾何学アメジスト状凹凸結晶・母岩 |
| **3層模様構造** | なし (単色球体) | **コア (常時暗色) + プレースホルダー星 + Overlay A (表面バンド) + Overlay B (表面バンド90°回転)** | 3層模様のテクスチャ/発光マスク |
| **模様剥離演出** | なし | **Filterなしで全非表示。Step 1でOverlay A剥離、Step 2でOverlay B剥離、Step 3で星拡大プレースホルダー（※実Bloom未実装・Bloom pending）** | 結晶表面からの消滅アニメーション |
| **距離視差補正** | なし | 未実装（Configに基準値45°/1.1mを記録し、ゲーム正解角度と分離） | 仮想投影カメラによる動的補正 |
| **角度依存色** | なし | Filter連動マテリアル（NONE非表示、BLUE青、RED赤、PURPLE紫発光、コアは常時暗色） | ビスマス結晶風の面法線角度依存虹色PBR |

---

## 3. 人間実機検証チェックリスト（Gate A〜D）

現在作業環境（Windows）にはiOS SDK・ARKit・Swift Playgrounds実行環境がないため、実機検証ステータスはすべて **`PENDING_REAL_DEVICE`** です。ローカル環境での確認は静的コード差分確認（git diff check）のみであり、テストスイート実行および実機動作は未実行（PENDING）です。iPad実機（iPad Air M3等）での確認手順・記録欄を以下に定めます。

### Gate A: 小謎 ＆ 中謎（Filter認識・混色・干渉ノイズ 〜 解除シークエンス）
- [ ] **A-1. 起動 & 初期状態（Filterなし）**: iPadでMachikaneARを開き、カメラ許可およびAR空間認識が起動。`floor_a1.png` を映すと地下25cmに暗色未知物質が出現し、**Filterなしでは模様（星・Overlay A・B）が一切表示されないこと**を確認。
- [ ] **A-2. Filter認識 & 混色**: `filter_blue.png` を映してBLUE適用で青色発光と3層模様が出現。続けて `filter_red.png` を映してダイアログで「いいえ」を選択し、混色により `PURPLE` 状態へ移行することを確認。
- [ ] **A-3. 干渉発生**: Debug Menuから `INTERFERENCE_STARTED` を実行。画面に赤枠 `INTERFERENCE DETECTED` 警告が表示され、Filterが解除・ロックされること。
- [ ] **A-4. 干渉解除**: Debug Menuから `INTERFERENCE_CLEARED` を実行。ノイズ除去中表示に変わり、約1.2秒後に自動的に `INTERFERENCE_REMOVAL_PRESENTED` が送信され、大謎（SIGNAL TRACE）が解禁されること。※解除中や解禁後に重複 `INTERFERENCE_CLEARED` が来ても再初期化されないこと。

### Gate B: 大謎角度HUD ＆ SCANボタン照準（連打・鮮度・無効角度）
- **現行実装の角度判定基準**:

  | Step | Filter | Target Yaw | Target Elevation | 許容範囲 |
  |---|---|---:|---:|---|
  | 1 | BLUE | 90° | 45° | Yaw ±15° / Elevation ±12° |
  | 2 | RED | 135° | 45° | Yaw ±15° / Elevation ±12° |
  | 3 | PURPLE | 210°（計測表示−150°） | 45° | Yaw ±15° / Elevation ±12° |

  Yaw/Elevationはアンカーローカル（マーカーローカル）の角度で、Yawの0°は+Z、正のYawは+X方向、正のElevationは物質を見下ろす位置です。許容範囲の境界値は含み、距離はSCAN判定に使いません。Blenderの45°・1.1mは制作確認用です。
- [ ] **B-1. 角度HUD & クロスヘア表示**: 大謎解禁後、画面中央に照準クロスヘア、下部に `YAW`, `ELEV`, `DIST` および `[ SCAN ]` ボタンが表示されること。
- [ ] **B-2. 相対角度の変化 & 実表示オフセット一致**: iPadを左右・上下に動かしてYaw/Elevが変化し、マーカーローカル基準および追従オフセットと直感的に一致すること。
- [ ] **B-3. 鮮度期限（Pose Freshness $\le 0.5$s）& トラッキング喪失**: iPadを伏せるなどしてトラッキングが途切れた直後、または観測値が0.5秒以上途絶えた状態で `[ SCAN ]` を押してもスキャンが拒否（`TARGET NOT TRACKED`）されること。
- [ ] **B-4. SCAN連打防止**: SCANボタンを連続で素早く連打しても、同一フレーム・同一条件で多重にStepが進行しないこと。
- [ ] **B-5. 総当たり防止**: 対象StepのTarget Yaw/Elevationからそれぞれ±15°/±12°を超えた状態で `[ SCAN ]` を押してもStepが進行せず、「SCAN MISALIGNED」または「NEED BLUE」等の警告ステータスが表示されること。境界値ちょうどは成功扱いとする。

### Gate C: 3 Step ローカル進行 ＆ 模様剥離
- [ ] **C-1. Step 1 (BLUE)**: BLUEフィルターカードを適用し、Yaw 90° ±15° / Elevation 45° ±12°の範囲で `[ SCAN ]` を押す。スキャン成功し、外側表面バンドOverlay Aが剥離して進捗が35%になり、スリップ表示が開始すること。
- [ ] **C-2. Step 2 (RED)**: REDフィルターに交換し、Yaw 135° ±15° / Elevation 45° ±12°の範囲で `[ SCAN ]` を押す。スキャン成功し、外側表面バンドOverlay Bが剥離して進捗が65%になること。
- [ ] **C-3. Step 3 (PURPLE)**: BLUE+REDの混色でPURPLEフィルターにし、Yaw -150°（210°と等価）±15° / Elevation 45° ±12°の範囲で `[ SCAN ]` を押す。スキャン成功し、星座星プレースホルダーが拡大発光し、進捗が100%になること。
- [ ] **C-4. 座標提示 & 二重送信防止**: `FINAL_PUZZLE_COMPLETED` がMockへ送られ、`RA 12h / DEC +35°` の座標バナーが表示されること。完了後にもう一度 `[ SCAN ]` を押しても追加イベントが送信されないこと。

### Gate D: 全体通し、Staff強制復旧、フィナーレ ＆ リセット
- [ ] **D-1. Staff強制復旧（同ID Replay検証）**: Debug Menuから `FINAL_PUZZLE_STEP_SET(step: 2)` を実行し、Step 2（進捗65%）へ即座に復旧すること。Debug Menuの `Replay Last Override (Same ID)` を押して同一IDが重複無視されることを確認すること。
- [ ] **D-2. 停止波演出**: Debug Menuから `STOP_WAVE_EFFECT_STARTED` を実行し、全画面の宇宙停止波HUD演出が開始すること。設定された `endsAt`（fractional RFC3339）到達でMockから `GAME_CLEARED` が発火し、演出が自動終了して `MISSION COMPLETE` が表示されること。
- [ ] **D-3. Reset中のTimer無効化**: 干渉解除タイマー（1.2s）や停止波タイマーの動作中にDebug Menuから `Reset Session Baseline` を実行し、直前のタイマー発火による不要な状態遷移が一切起きず、クリーンに初期化されること。
- [ ] **D-4. セッション初期化**: リセット後に再度床マーカー認識・観測孔配置が行え、新しいセッションIDで正常にゲームが最初から開始できること。

---

## 4. 来週のWebSocket実通信差し替えポイント

本実装では `GameServerClient` プロトコルによる抽象化を導入しており、ARKit追跡やRealityKit描画コードは通信処理から分離されています。

来週の実通信結合時：
1. `MachikaneAR.swiftpm/Sources/Networking/WebSocketGameServerClient.swift` を作成し、`GameServerClient` を実装。
   - `URLSessionWebSocketTask` による接続・切断・再接続
   - `CLIENT_HELLO` 送信 ＆ `CLIENT_HELLO_RESULT` 受信ハンドシェイク
   - 最新schemaのwire Envelopeのシリアライズ／デシリアライズ。本実装の`ServerEventEnvelope`はローカル照合用で、wire形式ではない
2. `GameState.init` のデフォルト引数を `WebSocketGameServerClient` に切り替える。
3. 抽象プロトコル境界に沿って接続し、必要に応じてUIや状態同期を調整します。

受信コールバックとclient操作はmain queueで直列化する契約とする。実通信側もmain queueへdispatchしてからGameStateへ渡す。`GAME_CLEARED`は現行protocolではWeb向け配信であり、今回のMock用AR入力をそのまま実接続の配信契約にしない。来週はAR向け`endsAt`・`STATE_SYNC`と上位protocolを再確認する。`CLIENT_HELLO`やwire codec、再接続、状態同期の実装は今回含まない。

### Task A〜Hの対応先

| Task | 実装・確認先 | ステータス |
|---|---|---|
| A | `Sources/Protocol/GameProtocol.swift`、旧posterは検出診断のみ | IMPLEMENTED_TEST_PENDING |
| B | `Sources/Networking/GameServerClient.swift` | IMPLEMENTED_TEST_PENDING |
| C | `Sources/UI/DebugMenuView.swift` | PENDING_REAL_DEVICE |
| D | `Sources/Game/GameState.swift`干渉シーケンス | IMPLEMENTED_TEST_PENDING |
| E | `AngleCalculator.swift`、`FinalPuzzleConfig.swift`、ARCoordinator・SCAN HUD | IMPLEMENTED_TEST_PENDING |
| F | `FinalPuzzleStateMachine.swift`、完了送信ラッチ | IMPLEMENTED_TEST_PENDING |
| G | 同state machineのoverride検証・session/team別dedup | IMPLEMENTED_TEST_PENDING |
| H | Mock停止波タイマー、GameState、フィナーレHUD | IMPLEMENTED_TEST_PENDING |

上記パスの`Sources`は`MachikaneAR.swiftpm/Sources`。純粋ロジック用テストは`tests/ARLogic`に追加したが未実行。GameStateの1.2秒タイマー、0.5秒鮮度、AR tracking、Mockの終了タイマーを実行して検証した証拠はまだない。

---

## 5. 全体リポジトリ（monorepo）移譲状況

- **移譲可否**: **保留（移譲前）**
- **理由**:
  1. 今週の作業スコープは個人リポジトリ `TITANdayo/machikaneAR_TITANdayo` 内でのVertical Slice実装と検証です。
  2. Gate A〜Dの実機検証結果が未取得（`PENDING_REAL_DEVICE`）のため、DoD基準に従い全体リポジトリ `apps/ar-ios` への反映は実機確認完了後の後続タスクとします。
  3. 全体リポジトリ側の共通protocol定義や他班コードを本タスクで変更していません。

実機合格後の移譲候補は`MachikaneAR.swiftpm`全体（`Package.swift`、`Info.plist`、Swift source、既存3マーカー画像）、アプリREADME、Gate結果記録、`tests/ARLogic`。移譲時に`apps/ar-ios`の最新構成へパス・resource解決を再確認する。全Blender Draftや透かし比較画像、`.tmp`、agent設定は一括移譲しない。採用USDZはまだなく、Draft06/07の17星・接続線と本アプリの16個の汎用星placeholderは異なる。表示座標RA12h/DEC+35°はMock値で天文学的同定結果ではない。
