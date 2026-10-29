# iPadでの起動（2026-10-26 Metal互換修正版）

1. GitHubの配布Releaseから MachikaneAR-iPad-*.zip をダウンロードします。個人リポジトリなので、SafariでGitHubへログインしてください。
2. 「ファイル」アプリでZIPをタップして展開し、中の MachikaneAR.swiftpm をSwift Playgroundsで開きます。ZIP直下にはこのアプリフォルダーだけが入っています。
3. 古いエラー版は別に残し、今回ダウンロードしたコピーを開いてください。端末設定では実Server URL・clientId・端末token、床マーカーの実幅/設置軸を設定します。秘密情報はこのファイルやGitHubへ書きません。

前版の「Metal shader file ... not supported」は、iPadのSwift Playgroundsが .metal ソースを扱えない構成で配布したことが原因です。本版は生の .metal ファイルを含めず、Sources/MetalLibrary/ に事前コンパイル済みiOSライブラリを同梱し、MTLDevice.makeLibrary(URL:)で読み込みます。対応する編集元は Sources/Resources/adopted-surface.metal.txt。変更時はmacOS/Xcodeでライブラリを再生成してください。Xcodeビルドの成功とiPad実機での起動確認は区別しています。

以下は以前の変更履歴です。通常の起動先はProductionContentViewで、旧Mock版の完了報告は現在の採用モデル/公開Server統合の合格を意味しません。

---

> 2026-10-10更新: ユーザーがGate A〜Dの実機確認完了と正常動作を報告（USER_REPORTED_PASS）。以下の実機待ち記述は報告前の履歴。機種・iPadOS・Playgrounds版・試験SHA・測定値は未取得であり、会場・耐久・本番モデル・実通信の検証は未完了。

# MachikaneAR（iPad Swift Playgrounds 用 ARKit アプリ）

> **2026-10-26 本番統合候補**: 通常の起動先をProductionContentViewへ変更。実通信POC、新床マーカー、90/135/210°の採用メッシュ投影、非常設の長押しフィルター形成を接続した。下記は旧Mock版の履歴。現在の操作と未検証事項は [本番統合手順](../docs/production-20261026/README.md) を参照。実iPad/公開Serverの通し合格は未確認。

> 2026-10-16更新: 大謎の正解角度をYaw 90° → 135° → 210°、仰角全Step45°へ変更しました。許容幅はYaw ±15°／Elevation ±12°を維持します。過去のCI・Gate合格は変更前の実績であり、変更後の再検証は別途必要です。本番RA/DECは未確定です。

`MachikaneAR.swiftpm` は、Apple 標準 API（ARKit、RealityKit、SwiftUI）だけで動く iPad アプリ Playground です。外部パッケージ、Unity、WebAR、MindAR、A-Frame は使っていません。`.swiftpm` フォルダーをそのまま Swift Playgrounds に渡して開く想定です。

---

## 2026-10-07 AR単体 Vertical Slice 更新内容

実 Game Server が未結合の段階でも、アプリ内部の `MockGameServerClient` を使用して、**小謎（床下Portal・Filter認識）→ 中謎（干渉発生・ノイズ解除）→ 大謎（角度照準・SCANボタン・3 Step模様剥離）→ 座標同定提示（RA/DEC）→ 停止波フィナーレ演出 → GAME_CLEARED** までのゲームフロー（Vertical Slice）を単体で通せる構造を実装しました。

> [!NOTE]
> 現在のWindows作業環境では Swift コンパイラ（`swiftc`）および iOS / ARKit ランタイムが利用できないため、実装の確認はコードレビューおよび静的差分確認のみであり、コンパイル・テスト実行・iPad実機動作は **`IMPLEMENTED_TEST_PENDING`** / **`PENDING_REAL_DEVICE`** です。

> 2026-10-08更新: GitHub標準macOS CIでこの`.swiftpm`をXcode 16.4 / iOS 18.5 SDKへ直接unsigned buildし、アプリ全体のコンパイル・リンクと67/67ロジックテストを確認しました。上の未コンパイル注記は10-07時点の履歴です。この注記は10-08時点の履歴。10-10にGate A〜Dのユーザー実機合格報告あり。機種・OS・Playgrounds版・試験SHAは未取得。[Windows→CI→iPad手順](../docs/AR_CI_DEVELOPMENT.md)、[CI検証記録](../docs/AR_CI_VERIFICATION.md)を参照してください。

### 1. プロトコル準拠と通信抽象化
- `GameServerClient` プロトコルによるネットワークとAR追跡・描画の完全分離。
- 全体リポジトリ `packages/protocol` の現行仕様（`OBSERVATION`, `ANALYSIS`, `INTERFERENCE`, `FINAL_TRANSMISSION`, `FINISHED`）に型レベルで整合。
- `ServerEventEnvelope` によるセッションID・チームIDの照合ラッパーを導入し、古いセッションや異チームのイベントによる誤動作を防止。
- `INTERFERENCE_REMOVAL_PRESENTED`, `FINAL_PUZZLE_COMPLETED` の payload は Schema 準拠の空オブジェクト `{}`。
- 座標は現行仕様の赤経・赤緯形式（`ra`: 0..23, `dec`: 0..90）。カスタムデコーダにより範囲外値をアトミックに拒否。
- `STATE_SYNC` 実装は今週の非ゴール（Non-goal）として型定義のみ保持し、実挙動は結合フェーズへ分離。

### 2. X-Ray 観測孔・3層未知物質モデル
- **Draft04 X-Ray 寸法**: 観測開口径 80cm（radius 0.40m）、未知物質直径 48cm（radius 0.24m）、地下中心深さ 25cm。地表の盛り上がった物理ヘリ・瓦礫を排除した薄型スキャン境界。
- **ベース結晶**: フィルター色に置き換わらない常時暗色メタリック結晶（`SUBSTANCE_CORE`）。
- **模様表示ルール**:
  - `Filter == .none`（初期状態）では模様全体（`PATTERN_ROOT`）が完全に非表示。
  - フィルター適用時のみ、残存しているすべての模様（星、外側幾何学リング A・B）が単一のフィルター色で発光。
- **外側表面バンド ＆ 剥離ギミック**:
  - Layer A / Layer B は不透明球体内部を貫通せず、表面（$R+0.004$）の $h=\pm 0.08$ に配置された外側表面円環バンド（`annulus`）として視認。Layer B は90度回転されて幾何学的に交差。
  - Step 1 成功で外側幾何学バンド A が消滅、Step 2 成功で外側幾何学バンド B が消滅。
  - Step 3 成功（または PURPLE Filter）時はプレースホルダー星のスケールが2.5倍に拡大（※RealityKit/Playgroundsでの実際の Bloom ポストプロセス発光は未実装・**Bloom pending**）。
- **マテリアルキャッシュ**: 毎フレームの新規マテリアル生成を廃止し、Filter/Step 変化時のみ更新することでメモリチャーンを抑制（Coordinator側でインスタンス別キャッシュ管理）。

### 3. 大謎：角度照準HUD ＆ SCANボタン
- **相対角度算出（`AngleCalculator.swift` / `ARSessionCoordinator.swift`）**:
  - ワールドカメラ座標をアンカーローカル座標系（`simd_inverse(anchor.transform)`）に変換し、移動補正 offset が加味された物質中心（アンカーローカル基準）に対する相対ベクトルから Yaw（マーカーローカル方位角）と Elevation（仰角）を算出。画面上の実表示オフセットとマーカーローカル角度が完全に一致。
  - **Yaw（方位角）**: [-180.0°, 180.0°]。0° = マーカーローカル基準の+Z軸方向、+ = +X方向（右）、- = -X方向（左）。※地理的なコンパス・方角（North/South）の主張は含みません。
  - **Elevation（仰角）**: [-90.0°, 90.0°]。カメラが見下ろす際に正（+）の値。
  - **Wraparound**: 179° と -179° の最短角差（2°）などを正しく吸収。
  - **制作基準値とゲーム正解角度の分離**: Blender 制作基準の45°／1.1mは3Dアセット制作検証用。ゲームの仰角目標も全Step45°に決定したが、制作座標・距離とゲーム判定の基準は `FinalPuzzleConfig` で分けて定義。
  - **現行の角度許容範囲**: 全Step共通で Yaw ±15.0°、Elevation ±12.0°。`target ± tolerance` の境界値を含めて正解とし、距離はSCANの正誤判定に使わない。
- **総当たり防止「SCAN」ボタン**:
  - 画面内の端末移動による偶然のクリアを防止するため、**[ SCAN ] ボタンを押した瞬間の snapshot のみで正誤判定**を実施。
  - 判定条件：カメラトラッキング正常 ＋ 要求 Filter 一致 ＋ 目標 Yaw/Elevation 許容範囲内 ＋ **直近 0.5 秒以内の新鮮な観測値（pose freshness $\le 0.5$s）**。
  - 条件未達時は Step 進行せず、HUD に理由を提示。
- **中央照準クロスヘアガイド**:
  - 画面中央に軽量な照準レティクル（円環＋十字線）を表示。干渉ノイズ中やフィナーレ演出中は非表示として表示競合を防止。

### 4. 3 Step ローカル進行 ＆ 座標提示
- Step 1: BLUE Filter ＋ 目標角度 1 (Yaw 90°, Elev 45°) → 進捗 35% ＋ Layer A 剥離 ＋ 時間経過（dt）ベースのスリップ減衰開始。
- Step 2: RED Filter ＋ 目標角度 2 (Yaw 135°, Elev 45°) → 進捗 65% ＋ Layer B 剥離。
- Step 3: PURPLE Filter（BLUE+RED混色）＋ 目標角度 3 (Yaw 210°＝計測表示−150°, Elev 45°) → 進捗 100% ＋ 星座星拡大プレースホルダー。
- `FINAL_PUZZLE_COMPLETED` を Mock へ一度だけ送信し、提示座標 `RA 12h / DEC +35°` を HUD に表示。同一イベントの二重送信を防止。

### 5. Staff強制復旧（`FINAL_PUZZLE_STEP_SET`）
- `overrideRequestId` のUUID形式検証、Step 1..3範囲検証、Step 3座標必須検証、Step 1/2座標nil検証によるアトミックな不正ペイロード拒否。
- `sessionId`・`teamId` ごとの重複受信の破棄。
- プレイヤーが進めた進行度を巻き戻さない単調性保護（Monotonic Safeguard）。
- 通常進行でStep 3クリア後にサーバー応答待ち（座標nil）の状態でStep 3指示を受信した場合の座標注入に対応。

### 6. Debug Menu
- 画面右上のツールボタン（レンチアイコン）からいつでも Debug Menu を開けます。
- セッションリセット、Mock イベント（干渉開始、干渉解除、Step強制指定、重複テスト用同一ID再送信、停止波演出、ゲームクリア）の手動発火、送信用イベントログ、現在の Config 目標値の確認が可能です。

---

## iPad へ転送して開く

1. このフォルダーを ZIP にせず、Files、iCloud Drive、Working Copy などで iPad に転送します。
2. iPad の「ファイル」で `MachikaneAR.swiftpm` を長押しし、「Swift Playgrounds で開く」を選びます。
3. 初回ビルド時にカメラの許可を求められたら許可します。
4. ▶︎ を押してアプリを実行します。

## マーカーと実寸

| 識別名 | ファイル | `physicalWidth` |
| --- | --- | ---: |
| `FLOOR_A1` | `Sources/Resources/floor_a1.png` | `0.20` m（20 cm） |
| `FILTER_BLUE` | `Sources/Resources/filter_blue.png` | `0.10` m（10 cm） |
| `FILTER_RED` | `Sources/Resources/filter_red.png` | `0.10` m（10 cm） |

## 実機検証チェックリスト

Gate A〜D の実機確認手順および期待結果は [docs/AR_VERTICAL_SLICE_VERIFICATION.md](../docs/AR_VERTICAL_SLICE_VERIFICATION.md) を参照してください。
