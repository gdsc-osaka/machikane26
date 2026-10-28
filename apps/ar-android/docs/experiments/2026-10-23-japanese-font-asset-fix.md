# TextMesh Pro 日本語フォント文字化け（□ / グリフ欠損）の修正

- 日付: 2026-10-23
- 担当: Antigravity
- 端末 / OS / Unity バージョン: Windows 10 / Unity 6000.6.3f1 (TextMesh Pro 4.0.0-pre.2)
- 関連:
  - [フィルター（赤・青・紫）登録・参加者UI整理・フェーズ遷移動作確認](2026-10-23-filter-recognition-and-phase-ui-setup.md)
  - [スクリプト責務分担](../specifications/script-responsibilities.md)

## 目的

TextMesh Pro のデフォルトフォント（`LiberationSans SDF`）に日本語グリフ（漢字・ひらがな・カタカナ）が含まれておらず、文字化け（`□` / 豆腐）および文字欠損が発生していたため、これを修正して日本語を正常に美しく表示できるようにする。

## 原因分析

1. **デフォルトフォントのグリフ未収録**:
   - Unity の TextMesh Pro に標準搭載されている `LiberationSans SDF` はラテン文字（英数字・記号）専用のアセットであり、日本語の文字コードが含まれていないため、すべて `□`（Unicode \u25A1）に置換されていた。
2. **Variable Font（可変フォント）の互換性問題**:
   - 近年の Google Fonts で標準的な Variable Font（例: `NotoSansJP-VariableFont_wght.ttf`）を取り込んで Dynamic TMP Font Asset を生成した場合、FreeType / TMP のラスタライザの制約により一部のウェイトやグリフが正常に抽出されず、文字がまばらに抜け落ちる現象が発生していた。
3. **SubAsset（Material / Texture2D）の非永続化による再実行時の不可視化**:
   - スクリプトで `TMP_FontAsset.CreateFontAsset` を生成した直後はメモリ上にマテリアルとアトラステクスチャが存在するため一時的に文字が表示されるが、`AssetDatabase.AddObjectToAsset` で SubAsset としてファイル内に永続化保存していなかったため、PlayMode の出入りや再読み込み時にマテリアル参照が `fileID: 0`（null）となり、文字が完全に透明化（黒いパネルと白いボタンのみになる）していた。

## やったこと

1. **静的（Static）日本語フォントの導入**:
   - 視認性に優れ、商用利用・再配布フリー（SIL Open Font License）である静的 TrueType フォント **`Zen Kaku Gothic New (Medium)`**（約 2.3MB）を `Assets/Fonts/ZenKakuGothicNew-Medium.ttf` に導入。
2. **SubAsset 永続化付き Dynamic TMP Font Asset の生成**:
   - `atlasTextures`（Texture2D）および `material`（Material）を `AssetDatabase.AddObjectToAsset` で `.asset` ファイル内に正式に SubAsset として登録・永続化。
   - PlayMode を抜けて再度実行してもマテリアルやテクスチャの参照が失われない構成を確立。
3. **フォントの適用と Fallback 設定**:
   - `SampleScene.unity` 内の各 TextMeshProUGUI コンポーネントのフォントに `ZenKakuGothicNew SDF` を設定。
   - `LiberationSans SDF` の `Fallback Font Assets Table` にも `ZenKakuGothicNew SDF` を登録。

## 結果

- Unity PlayMode での実行画面をキャプチャし検証。
- `[PHASE: OBSERVATION] 観測フェーズ`、`床面の観測孔マーカー（Earth）にカメラを向けてください。`、`Hole Status : TRACKED (Earth)`、`Filter State : NONE (未装着)` など、すべての日本語文字が欠損・文字化けなく極めて鮮明に表示されることを確認。
- コンソールログ上の `The character with Unicode value \uXXXX was not found...` の警告も 0 件になった。

---

## （参考）今後別の日本語フォントに変更・追加する手順

もし別のフォント（Noto Sans JP、BIZ UDPGothic、自作フォント等）に変更したい場合の手順：

1. **フォントファイルの準備**:
   - 必ず **静的フォント（Static TTF または OTF）** を用意し、`Assets/Fonts/` などのフォルダに配置する。（※ `[wght]` などの可変フォント/Variable Font は避ける）
2. **Font Asset の作成**:
   - Project ウィンドウで配置した `.ttf` / `.otf` ファイルを右クリック。
   - **`Create` > `TextMesh Pro` > `Font Asset`** を選択。
   - 生成された `.asset` の Inspector を開き、**`Atlas Population Mode`** を **`Dynamic`** に設定する。
3. **UI または Fallback への割り当て**:
   - 対象の `TextMeshPro - Text (UI)` コンポーネントの `Font Asset` 欄にドラッグ＆ドロップして設定。
   - または、`Assets/TextMesh Pro/Resources/Fonts & Materials/LiberationSans SDF.asset` の `Fallback Font Assets List` に追加すれば、英字フォントのまま日本語だけが自動的にそのフォントで描画されるようになります。
