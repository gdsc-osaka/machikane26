# プロジェクト概要（AR の役割）

Status: Draft

## 1. このアプリの位置づけ

まちかね祭 2026 の謎解きゲームで使う **AR クライアント（Android）** です。
Game Server と WebSocket で通信し、チーム（A〜D）ごとに 1 台割り当てられます。

詳細なゲーム進行は正本 [game-flow.md](../../../../packages/protocol/docs/game-flow.md) を参照してください。ここでは AR に関係する部分だけを要約します。

## 2. ゲーム全体のうち AR が関わる場面

```mermaid
flowchart TD
    A["端末割り当て (Staff Web)"] --> B["CLIENT_HELLO → STATE_SYNC"]
    B --> C["観測 / Analysis (AR は待機)"]
    C --> D["INTERFERENCE_STARTED: ノイズ表示を開始"]
    D --> E["INTERFERENCE_CLEARED: ノイズ除去演出"]
    E --> F["演出完了 → INTERFERENCE_REMOVAL_PRESENTED を送信"]
    F --> G["大謎 3 Step (AR 内で判定・妨害線を消す)"]
    G --> H["FINAL_PUZZLE_COMPLETED を送信"]
    H --> I["座標 (RA/DEC) と星座演出を表示"]
    I --> J1["FINAL_TRANSMISSION_STARTED: 停止波準備・待機"]
    J1 --> J2["STOP_WAVE_EFFECT_STARTED: 停止波演出 (startedAt に合わせて一斉開始)"]
    J2 --> K["次 session へ割り当て直し (ローカル状態を破棄)"]
```

## 3. AR の責務（正本 protocol-design.md より）

| 項目 | AR の担当 | Server の担当 |
|---|---|---|
| filter 適用（UIボタン長押し・混色）・角度計測 | ○（物理カードスキャンは廃止） | |
| 大謎の途中 Step 判定・進行・妨害線演出 | ○（メモリ内で管理） | |
| 大謎の完了受理・座標公開 | | ○ |
| session 進行・phase | 従う | ○（正本） |
| 中謎（wavelength・sensitivity）の判定 | | ○（590nm / High） |

- フィルター適用は物理カードのスキャンではなく、**画面上のUIボタン長押し（色を混ぜる場合は2つのボタンを同時長押し）** で行います（デザイン詳細待ちのため実装は保留、カードスキャン機能は削除）。
- 大謎の正解は Step 1: 青（Yaw 90°）、Step 2: 赤（Yaw 135°）、Step 3: 紫（Yaw 210°、赤＋青同時長押し）、仰角は全Step 45°固定（許容範囲: Yaw ±15° / Elevation ±12°）。
- 大謎の途中 Step は **メモリ内だけ** で持つ。通信が再接続されても保持し、アプリ再起動では Step 0 に戻る。
- 演出仕様は先行の PR31 採用版プレビューおよび [`adopted-presentation-design.md`](../design/adopted-presentation-design.md) に準拠します。
- Staff は `FINAL_PUZZLE_STEP_SET` で進捗を強制的に変えられる（`overrideRequestId` で重複判定）。
- 古い通知で表示を巻き戻さない。過去の一度きりの演出は、再接続しただけでは再生しない。

## 4. 技術スタック

| 項目 | 内容 |
|---|---|
| エンジン | Unity 6 系（URP 17.6） |
| AR | AR Foundation 6.6.2 / ARCore XR Plugin 6.6.2（ARKit も導入済みだが対象は Android） |
| 入力 | Input System 1.20 |
| UI | uGUI + TextMesh Pro |
| 通信 | WebSocket + UTF-8 JSON（実装方式は [protocol-integration.md](../specifications/protocol-integration.md)） |

## 5. 現在のシーン構成（SampleScene）

- `AR Session`
- `XR Origin`（`ARTrackedImageManager` / `ARPlaneManager` / `ARAnchorManager` / `ARRaycastManager` が付いている）
  - `Camera Offset` / `Main Camera`
- `Directional Light`（`ARLightEstimator` で光の推定を反映）
- `Canvas`（デバッグ用ボタン、Position / Rotation / Tracking State などのテキスト）
- `Game Manager Object`

参照画像ライブラリは `Assets/ARImages/ReferenceImageLibrary.asset`（現在は `augmented-images-earth`、物理サイズ 約 7.1cm 四方）。
