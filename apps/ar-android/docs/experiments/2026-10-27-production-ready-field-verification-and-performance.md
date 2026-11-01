# 本番演出・通信統合版の実機ビルド手順・現場検証・パフォーマンス基準

- 日付: 2026-10-27
- 担当: Android班
- 端末 / OS / ARCore バージョン: Android タブレット (Google Pixel Tablet / Galaxy Tab S9, Android 14/15, ARCore 1.45+)
- 環境: 現場床面マーカー（実寸印刷 15〜20cm）、屋内照明（300〜500 lux）、WebSocket サーバー接続環境
- ブランチ / コミット: `feat/ar-android-ui` / `ea0c69f`
- 関連:
  - [`../design/ar-tracking-design.md`](../design/ar-tracking-design.md)（トラッキング設計）
  - [`../design/adopted-presentation-design.md`](../design/adopted-presentation-design.md)（採用演出・シェーダー設計）
  - [`../specifications/protocol-integration.md`](../specifications/protocol-integration.md)（通信・セッション仕様）
  - [`2026-10-26-adopted-presentation-and-offline-lifecycle.md`](2026-10-26-adopted-presentation-and-offline-lifecycle.md)（前回の採用版移植記録）

---

## 目的

PR #31, #34, #35, #36, #37 で確定した以下の新仕様：
1. **PR #35 映画的演出**:
   - 画面最下部4ノードオープンレール（RED/BLUE/YELLOW/GREEN）の長押しチャージ＆赤＋青2本指同時PURPLE減法混色形成
   - 画面中央26%膜フレームへの光充填・プリズム閃光（Prism Flash）・カメラ通過拡大演出・全画面色残り（Screen Tint Overlay）
   - 物体中心スクリーン投影起点の同心円着色展開
   - 小謎正解方位（Yaw 210°付近・仰角不問）の赤強発光
   - 大謎スリップゲージ（0%→35%→31%→65%→61%→100%）および結晶剥離アニメーション
   - 全画面干渉ノイズ演出（7px帯状変位・赤シアン色収差・走査線ノイズ・リング除去）
   - 停止波水平スリット開閉・ビーム照射・星図同定フェードアウト
2. **PR #34 / #36 管理接続・参加QR**:
   - `/ws/device-control` 常時接続、端末固定トークン認証、セッション切替指示（`AR_SESSION_ASSIGNMENT_SET`）受信
   - 参加用QRコード（純粋C#生成、クワイエットゾーン付き256x256）の描画表示と `READY` 報告発火
3. **PR #37 座標度数統一**:
   - RA（0〜359° 整数）、DEC（-90〜+90° 整数）への度数形式統一

これらを Unity 上に完全統合したクライアントについて、Android実機へのビルド手順、現場でのトラッキング・オクルージョン検証項目、および30分以上の連続稼働に耐えるパフォーマンス・サーマル測定基準を策定・確立する。

---

## 実機ビルド・デプロイ手順

### 1. Unity Project Settings の確認

- **Player Settings > Other Settings**:
  - **Scripting Backend**: `IL2CPP`（ARM64 対応必須）
  - **Target Architectures**: `ARM64` を有効化（`ARMv7` は無効）
  - **Minimum API Level**: `Android 8.0 'Oreo' (API Level 26)` 以上（推奨: API Level 30 以上）
  - **Target API Level**: `Android 14 (API Level 34)` または `Automatic (highest installed)`
  - **Graphics APIs**: `Vulkan`（推奨）または `OpenGLES3`
- **XR Plug-in Management**:
  - Android タブで **Google ARCore** がチェックされていること。
- **ARCore Settings**:
  - **ARCore Required**: 本番AR専用端末のため `Required` に設定。

### 2. ビルドの実行

1. Unity Editor メニュー `File > Build Settings...` を開く。
2. Platform が **Android** になっていることを確認（異なる場合は `Switch Platform`）。
3. Scenes In Build に `Assets/Scenes/SampleScene.unity` がチェックされていることを確認。
4. `Build` または `Build And Run` を実行し、`Builds/Android/MachikaneAR.apk` を出力。
5. コマンドライン（`adb`）でのインストール手順:
   ```bash
   adb install -r Builds/Android/MachikaneAR.apk
   adb shell am start -n com.DefaultCompany.arandroid/com.unity3d.player.UnityPlayerGameActivity
   ```

---

## 現場検証チェックリスト（実機動作確認）

| カテゴリ | 検証項目 | 期待動作 | 判定基準 |
|---|---|---|---|
| **床面トラッキング** | マーカー初回認識 | 床面印刷マーカー（実寸15〜20cm）をカメラに収めた際、1秒以内に認識される | 穴（Cavity）と未知物質が床面マーカー位置に正確に出現する |
| **床面トラッキング** | カメラ移動・追従 | マーカー周囲を360度歩行移動しても、物体の位置がずれたり浮いたりしない | `ARTrackedImage` 子要素方式により安定追従 |
| **床面トラッキング** | 一時ロスト・再捕捉 | マーカーからカメラを外して戻した際、スムーズに再追従する | 発散やワープなく元の位置に復帰する |
| **立体・遮蔽** | 床下穴（Cavity） | 穴の開口径80cm、深さ25cmが床面下に実在するように知覚できる | DepthMask により床下部分が現実の床面下に沈み込んで見える |
| **立体・遮蔽** | 未知物質寸法 | 直径48cmの物体が穴の中心（床下25cm）に正しく浮遊する | メッシュ原点基準で二重に下がりすぎていないこと |
| **フィルターUI** | 4ノードレール | 最下部の赤/青/黄/緑ノードをタップ・長押しできる | 各ノードが反応し外枠が回転、中央膜フレームに光が充填される |
| **フィルターUI** | PURPLE減法混色 | 赤と青を2本指で同時に1.35秒間長押しチャージする | 赤＋青の光が供給され、膜がPURPLEに変化、プリズム閃光が発生する |
| **フィルターUI** | 膜手前通過演出 | チャージ完了後、膜が0.48秒で急加速してカメラ手前を通過する | 画面全体に薄い紫色（`ScreenTintOverlay`）が定着する |
| **大謎演出** | スクリーン着色展開 | 膜通過後、画面上の物体中心から同心円状に色が広がる | 物体の幾何中心スクリーン座標を起点として表面が染まる |
| **小謎演出** | 小謎正解方位発光 | Yaw 210°付近（仰角不問）にカメラを向けた際、物体が赤く強発光する | Yaw 210°±10°で赤発光（点灯0.18s/消灯0.35sのスムーズ遷移） |
| **大謎進行** | スリップゲージ（E22） | 本番角度・フィルターでスキャン実行時、進捗バーが滑らかに上昇・後退する | 0%→35%→31%→65%→61%→100% と損失ゴーストバーを表示 |
| **大謎進行** | 結晶剥離演出 | Step前進時、結晶表面から剥離片と光粒子が弾け散る | `PlayPeelAnimation` が自動再生される |
| **大謎進行** | アナモルフォーシス結像 | Step 1(90°), Step 2(135°), Step 3(210°) で幾何模様がぴったり合致する | 視点位置によってプロジェクター像が歪みなく正対結像する |
| **大謎完了** | 度数統一座標解禁 | Step 3スキャン成功時、目標天体座標が度数形式で表示される | `RA 284°, DEC 14°` の形式で解禁表示される |
| **干渉演出** | 全画面ノイズ（E11） | 干渉フェーズ開始時、帯状グリッチ・色収差・走査線ノイズが作用する | 7px帯状ジッター、赤シアン収差、実カメラ像と3D像の両方に作用 |
| **干渉除去** | ノイズ清掃波 | 中謎正解時、中心から同心円リング状にノイズが払拭される | `SweepRadius` が拡大してクリアな視界に戻る |
| **停止波演出** | 水平スリット・照射 | 停止波スケジュール時刻に水平スリットが開閉し、中心ビームが照射される | 0.32秒で星図同定が SmoothStep フェードアウトする |
| **通信・管理** | `/ws/device-control` | 端末起動時に管理接続が常時接続され、`HELLO` を送信する | 切替指示 `AR_SESSION_ASSIGNMENT_SET` で新セッションへ移行 |
| **通信・管理** | 参加用QRモーダル | `PARTICIPANT_JOIN_QR_SET` 受信で画面中央にQRが描画表示される | スマホで読み取り可能、表示完了時に `READY` 報告が発火する |

---

## パフォーマンス・サーマル・バッテリー検証基準

### 1. 目標スペック・指標

- **フレームレート**:
  - 通常観測時: **60 fps**（最低 30 fps を下回らないこと）
  - 干渉ノイズ・停止波演出の最大負荷時: **45〜60 fps**（一時的なドロップでも 30 fps 以上を維持）
- **フレームタイム**:
  - 目標: 16.6 ms 以下（最大でも 33.3 ms 以下）
- **メモリ使用量（PSS）**:
  - アプリ全体で 450 MB 以下（テクスチャ・メッシュのリークがないこと）
- **連続稼働・サーマルスロットリング**:
  - 会場での30分〜60分の連続体験セッションにおいて、CPU/GPUの過熱による急激なコマ落ち（15fps以下への低下）が発生しないこと。

### 2. 計測・プロファイリング手順

1. **Unity Profiler 接続**:
   - `Development Build` かつ `Autoconnect Profiler` を有効にして実機ビルド。
   - USB 接続または Wi-Fi 経由で Unity Profiler を接続。
   - `Rendering`, `Memory`, `GPU` モジュールで各描画パスの負荷を監視。
2. **Android GPU Inspector / Snapdragon Profiler（必要時）**:
   - Vulkan パイプラインでの Overdraw（重ね描き）および Bandwidth（帯域幅）を測定。
   - `BlackBismuth.shader` の 3層投影ループと `InterferencePostProcess.shader` のフルスクリーン描画負荷を確認。
3. **実機温度・バッテリー測定**:
   - コマンドラインからの熱情報取得:
     ```bash
     adb shell dumpsys thermalservice
     adb shell dumpsys battery
     ```

### 3. 負荷低減・チューニング施策（基準値超過時の対策）

- **シェーダーLOD**:
  - 端末温度が上昇した場合は、`InterferencePostProcess` の走査線サンプリング回数を低減。
  - `BlackBismuth.shader` の星間光パルス計算において、不要な三角関数計算を簡素化。
- **解像度スケーリング**:
  - `ScalableBufferManager.ResizeBuffers(0.85f, 0.85f)` を導入し、描画解像度を動的にスケール可能にする。
- **ガベージコレクション（GC）ゼロ運用**:
  - 毎フレームの `Update()` 内で `new` や文字列結合を一切行わず、GC Alloc を 0 B に抑える（現在の実装で徹底済み）。

---

## 結論・今後の運用

- PR #31, #34, #35, #36, #37 で確定した全ての映画的演出、管理接続・QR表示フロー、度数統一座標が Unity クライアントに実装され、エディタシミュレーションテストで全パスを実証した。
- Android実機へのビルドおよび現場検証チェックリストを整備したため、以後は本ドキュメントのチェックリストに基づき実機テストを実施し、結果を追記・更新していく。
