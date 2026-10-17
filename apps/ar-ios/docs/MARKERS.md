# ARマーカー一覧と印刷手順

床・Filterカードの認識画像と印刷物の一覧です。コード上のカタログ（予約名を含む）と、**実際に画像が存在するもの**を区別します。実機・本番用の認識品質（C107の照明・反射・印刷実寸）は未確認です。

> [!IMPORTANT]
> 現行の3画像は**試験用**で、本番確定アートではありません。本番床マーカー・Filterカードの認識品質、会場C107の照明・反射・印刷実寸での確認はTODOのまま未検証です。

## 1. 実在する画像（3枚）

場所: `MachikaneAR.swiftpm/Sources/Resources/`（[MarkerLoader](../MachikaneAR.swiftpm/Sources/AR/MarkerLoader.swift)はBundleから`<resourceName>.png`を読む）

| 識別名 | ファイル | 種別 | `physicalWidth` | 備考 |
|---|---|---|---:|---|
| `FLOOR_A1` | `floor_a1.png` | 床（観測点） | 0.20 m（20cm） | payload `A-1` |
| `FILTER_BLUE` | `filter_blue.png` | Filterカード | 0.10 m（10cm） | payload `blue` |
| `FILTER_RED` | `filter_red.png` | Filterカード | 0.10 m（10cm） | payload `red`。**拡張子は.pngだが中身はJPEG**（§3） |

## 2. 予約のみ（画像は本体Resourcesに存在しない）

[`MarkerDefinition.catalog`](../MachikaneAR.swiftpm/Sources/AR/MarkerDefinition.swift)に宣言されていますが、画像がない項目は`MarkerLoader`が**エラーにせずスキップ**します（先行定義を許す設計）。

| 識別名 | 種別 | 宣言上の`physicalWidth` | 状態 |
|---|---|---:|---|
| `FLOOR_A2` / `FLOOR_A3` / `FLOOR_A4` | 床 | 0.20 m | 予約。画像なし |
| `FILTER_YELLOW` | Filter | 0.10 m | 予約。画像なし。ロジック側は`MarkerFilter.yellow`を受け付けるが、`FinalPuzzleConfig`の3 Stepでは使わない |
| `POSTER_A` / `POSTER_B` / `POSTER_C` / `POSTER_D` | ポスター | 0.30 m（コメントでは約30〜60cm） | 予約。画像なし。認識時は`POSTER DETECTED`の表示だけで、ゲーム進行には使わない |

A1〜A4の共通外観、紙の謎・星海図・モデルの接続関係は他班と未確定です。新しい画像を追加する際は、カタログ登録と画像の両方を揃え、`physicalWidth`は**印刷した実寸**に合わせます。

## 3. 本体画像と印刷版の関係

- `filter_red.png`は**拡張子がPNGでも先頭バイトがJPEG（`FF D8 FF E0`）**。印刷用コピーはPNG（`89 50 4E 47`）。SHA256も異なる（床とBLUEは本体と印刷用コピーが一致）。画素単位の同一性は未検証です。
- **本体のsource画像を勝手に変換・置換しない**こと。[`generate_printables.py`](../archive/Experiments/Printables/generate_printables.py)は、本体のREDを変更せず、印刷用のPNGコピーだけ`Image.open(...).save(...)`で作り直します。
- 印刷用PDF: [`FLOOR_A1_FILTERS_A4_100percent.pdf`](../archive/Experiments/Printables/FLOOR_A1_FILTERS_A4_100percent.pdf)（床とBLUE/REDを実寸で再現）。

## 4. 寸法・印刷・測定

- 床マーカー: 画像領域 200×200mm。Filterカード: 100×100mm。A4に床1枚、別ページにBLUE/REDを並べます。
- **必ず100%（実寸）で印刷**。ページ縮小・「用紙に合わせる」は禁止。
- 紙は**非反射（マット）**を推奨。光沢紙・ラミネートは反射で認識が落ちる可能性があるため、会場照明で確認してから決める（未検証）。
- 測定は**画像領域（黒い図柄の外枠）の実幅**で行う。紙の余白ではなく、定規で測った画像幅をカタログの`physicalWidth`（m）と一致させる。PDFの注記も`measure the black image area`。ずれた場合は印刷設定を直すか、`physicalWidth`を実測に合わせる。
- 床マーカーは水平に置く（傾き15°以内でないと床として確定しない。[ARSessionCoordinator](../MachikaneAR.swiftpm/Sources/AR/ARSessionCoordinator.swift)）。

## 5. 印刷再生成

[`generate_printables.py`](../archive/Experiments/Printables/generate_printables.py)は移譲用コピーでパスを修正済みです。

- 元画像は`HERE.parents[2] / "MachikaneAR.swiftpm" / "Sources" / "Resources"`から読み、apps/ar-ios配下で解決します。
- `ASSETS = HERE.parent / "Assets"`（`archive/Experiments/Assets`）へ書き込む。
- フォントはLinux/Windows/macOS候補から選び、なければPillow標準へfallbackします。依存はPillow、reportlab。旧ポスターのフォント外観は環境で異なる可能性があります。
- 旧テストポスター（`TEST_POSTER_A/B`、`TEST_SECTION_*`）の生成も含む。**試験用機能**で、現行のゲーム仕様ではありません。

apps/ar-iosから `python archive/Experiments/Printables/generate_printables.py` を実行します。既定は床・Filterの2ページだけ。旧ポスターも必要な場合だけ `--include-posters` を付けます。生成は同梱PDFとAssetsを上書きするため、再現確認は作業用コピーで行ってください。[準備検証](HANDOFF_PREPARATION.md)を参照。

## 6. 現状の未検証

- 実機での本番用品質（認識率、傾き、照明、反射、印刷実寸）。
- A2〜A4/YELLOW/POSTER画像の作成。
- Android側の画像追跡の挙動（[ANDROID_PORTING.md](ANDROID_PORTING.md)）。
