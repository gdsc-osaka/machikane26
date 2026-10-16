# 未知物質アセット・制作パイプライン

配布対象は `assets/unknown_substance/draft02`〜`draft07` です（`apps/ar-ios/assets/unknown_substance/`）。Blenderの制作元・PBR画像・星座データ・検証JSONが対象で、**本番ランタイム用のUSDZ/GLB/GLTFはまだ存在しません**。以下は制作READMEと生成スクリプトの読み取り結果で、Blenderバイナリは新環境で再openしての検証をしていません。

> [!IMPORTANT]
> - `assets/unknown_substance/final/` と `draft01` は**コピー対象外**。必要なら元private repo（SHA `811a6c27191ac3501b3c74156bc33c6fd1c29cea`）の履歴を参照してください。`final`は0.42m仕様のスクリプトを含み、現行採用版と扱いません。
> - Blenderの45°・距離1.1mは**制作確認用の基準**です。ゲームの仰角も45°に決まりましたが、制作座標とゲームのマーカーローカル座標は別に対応付けます（[ANDROID_PORTING.md](ANDROID_PORTING.md)）。
> - 大謎の正解はStep 1=`Yaw 90° / Elevation 45°`、Step 2=`135° / 45°`、Step 3=`210° / 45°`です。`FinalPuzzleConfig`へ反映し、許容範囲は従来の全Step共通`Yaw ±15° / Elevation ±12°`を維持します。210°は計測表示の−150°と同じ向きです。本番モデル・会場での結像は別途検証します。
> - 3層模様（本番）は未完成、USDZ/GLB書出しは未実施、RealityKit/iPad/Android上の見た目は未確認です。

## 1. 各Draftの役割

| Draft | 役割 | 主な入口 | 扱い |
|---|---|---|---|
| draft02 | 初期の結晶アセット（`UnknownSubstance_Draft02_source.blend`等） | 制作履歴 | 再生成の依存。**現行アセットとして採用しない** |
| draft03 | 組み立てシーンとPBR（`ObservationHole_and_UnknownSubstance_Draft03.blend`、`bake_asset.py`） | 制作履歴 | Draft04の入力。旧案の穴のヘリ・70/42/40cm仕様は採用しない |
| **draft04** | **外観（現行寸法）**。結晶59個と母岩（3,352三角形）、地下岩壁と中央岩盤。`XRay_and_UnknownSubstance_Draft04.blend`（確認用シーン）と `_source.blend`（地下岩壁のベイク前ソース）。`centaurus_stars.csv`（星17点の原データ） | [README](../assets/unknown_substance/draft04/README.md) | 外観の基準 |
| draft05 | Draft04の`preview_centaurus.py`で作る模様付きシーン（平行投影） | 制作履歴 | Draft06の入力（オブジェクトとPBR画像）。平行投影のため奥行きでずれる |
| **draft06** | **現行の星座投影**。有限距離の基準カメラと同じ透視投影でUVを再計算。`Centaurus_Perspective_Draft06.blend`、発光マスク、`pattern_projection.json`（星の投影座標と接続線）、`projection_validation.json` | [README](../assets/unknown_substance/draft06/README.md) | アプリ未統合 |
| **draft07** | **確認カード**。Draft06に、基準カメラの前35cmへ透明カードを置いた比較シーン（`Centaurus_Comparison_Draft07.blend`）と比較PNG | [README](../assets/unknown_substance/draft07/README.md) | カードは確認専用。配布モデルへ含めない |

接続関係（星座線）は`pattern_projection.json`に、HIP識別子つきで、既に格納されています（`lines`）。Draft07は[`add_reference_guide.py`](../assets/unknown_substance/draft07/add_reference_guide.py)で、同じ17星と接続を`centaurus_stars.csv`から独立に再作成し、投影座標との誤差を検証する構成です（ただし生成スクリプト内で`lines`が直書きされており、スクリプト間に重複があります）。紙の星海図・ゲーム内星海図も同じ接続関係に揃える必要があります（他班との確定が未了）。

## 2. 現行寸法と制作基準

| 項目 | 値 | 出典 |
|---|---|---|
| 未知物質の外接球直径 | 48cm（半径0.24m） | Draft04 README、`PortalGeometry` |
| 中心の床下深さ | 25cm | 同上 |
| スキャン開口径 | 80cm（半径0.40m） | 同上 |
| 制作基準の観測条件 | 仰角45°、中心から1.1m、負Y側 | Draft06 README |
| 基準観測位置（Blender） | `(0, -0.7778175, 0.5278175)` m | Draft06 README |
| 基準カメラ | 32mm、センサー幅36mm、1600×1200 | Draft06 README |
| 投影面上の模様の上限 | 幅27cm／高さ18cm | Draft06 README |

距離補正の暫定範囲0.8/1.1/1.5mは**未実装・実機未確認**です。Draft07では同じ45°で0.8mに移すと、固定テクスチャの投影がずれることをBlender上で確認した記録があります。

## 3. 座標系・原点・単位（契約の下書き）

- 単位: m。Blender側はZ-up。アプリ（RealityKit/ARKit）側は**Y-up**で、アンカーローカルでは物質中心が`(0, -0.25, 0)`。
- Blenderの記録上のモデル中心は`(0, 0, -0.25)`、床面はZ=0（Draft06 README）。
- **未確認**: Blender座標→アプリ座標の具体的な軸変換と、Yaw 0°（アプリの+Z方向）に対応する制作側の向き。ソースにも文書にも明記がありません。書出し時に決定し、本書へ追記してください。
- 書出しの原点は**床面中心（開口中心の真上、Z=0）か、物質中心か**を選び、そのオフセット（0.25m）を明記すること。現行アプリは物質を床下`-0.25m`へ置く実装です。
- 床面: 開口の外側は不透明な遮蔽床（Blenderの`PreviewRig`）で表現していますが、RealityKit側では`OcclusionMaterial`と、スキャン境界を別実装します（Draft04 README）。

## 4. 基準視点と外れ視点

- 基準視点: シーンのアクティブカメラ`Centaurus_Reference_45deg`（仰角45°、1.1m）。Blenderでテンキー0を押すとカメラ表示に戻る。カメラ表示の拡大縮小は見かけの倍率だけで、実位置は変わらない。
- 基準で一致する比較画像: `Reference_Matched_Viewport.png`/`Reference_Matched_Render.png`。外れ視点（同じ角度、距離0.8m）: `Reference_Distance08_Viewport.png`。
- 固定テクスチャによるアナモルフォーシスなので、角度だけでなく距離・方位・中心に対する位置も合わせる必要があります。別位置のずれは残ります。

## 5. マテリアル・書出し条件

- 最終マテリアルは画像4枚（BaseColor / Roughness / Metallic / Normal）＋Normal Map＋Principled BSDF。UnknownSubstance/SubsurfaceCavityとも各2048pxでベイク。
- 発光マスク`Centaurus_Perspective_Emissive_Mask.png`: 2048pxの白黒。通常のPBRにEmission画像を加える。
- UV: Draft06は各UVテクセルの透視投影を再計算。UV島の外側に5pxの余白。
- **色空間**: マスク／法線／Roughness／Metallicは非カラー（Non-Color）、BaseColor・Emission色のみsRGBが基本。実際のノード設定は新環境でBlenderを開いて確認してください（未検証）。Draft07のカード画像は`Non-Color`で保存。
- 結晶の虹色は固定PBR色であり、視点依存の薄膜ではありません（虹色視点変化は未実装）。
- **書出し禁止（配布モデルに含めない）**:
  - `PreviewRig_DO_NOT_EXPORT`（遮蔽床・確認用ライト）
  - `Scan_UI_PREVIEW_ONLY`（スキャン境界と登録マーク。AR側のスキャンUIは別実装）
  - `Centaurus_Reference_Guide_DO_NOT_EXPORT` コレクション（透明カード、透かし、星ラベル）
  - 透かしの類、比較カード、ライト、カメラ
- 編集元の`.blend`には確認用ガイドを残してよい。

## 6. 再生成手順（Blender）

> [!WARNING]
> 現行のスクリプトは**Blender MCP等から`exec`される前提**で、`bpy.data.filepath`を基準に動きます。たとえば[`add_reference_guide.py`](../assets/unknown_substance/draft07/add_reference_guide.py)は`ROOT = dirname(dirname(bpy.data.filepath))`（`assets/unknown_substance`）と`OUT = ROOT/draft07`を決めます。**最初に入力のblendを開いてから実行しないと、パスが外れます。**

最新ファイルをそのまま開くだけならスクリプトは不要です。再生成する場合の順序:

1. Blender（E01制作記録は5.2.2 LTS。他Draftの正確な使用版は未記録。新環境で開いて互換性を確認）で、元の工程の入力blendを開く。
2. draft04: `draft03/ObservationHole_and_UnknownSubstance_Draft03.blend`を開き、`build_xray.py`→`finalize_xray.py`を実行（依存: Draft03のPBR4枚、`build_hole.py`の関数、`bake_asset.py`）。
3. draft05: Draft04の`preview_centaurus.py`で模様付きシーンを作る。
4. draft06: Draft05由来のオブジェクト・PBR画像を使い`reproject_centaurus.py`→`verify_projection.py`。星座CSVはDraft04から読む。
5. draft07: **Draft06のblend（`draft06/Centaurus_Perspective_Draft06.blend`）を最初に開き**、`add_reference_guide.py`を実行。`draft04/centaurus_stars.csv`、`draft06/pattern_projection.json`とDraft06のPBR/発光画像を参照して、`draft07/Centaurus_Comparison_Draft07.blend`を保存。
6. Draft03自体を再生成する場合: `refine_cluster.py`が`draft02/UnknownSubstance_Draft02_source.blend`を読む。

依存: Python（Blender同梱）の`bpy`、`numpy`、`mathutils`、標準の`csv`/`json`/`shutil`。

> [!NOTE]
> 移譲用コピーではDraft02/03の絶対パスを除き、`AR_ASSET_ROOT`または開いているblendの位置から制作ルートを決めます。`bake_asset(obj,prefix,output_dir=None)`を追加し、Draft04からの呼出しは出力先を明示。E01は`AR_IOS_ROOT`または開いたblendの親からapps/ar-iosを特定します。元blendを開いて再生成せず、移譲コピーの入力blendを開いてください。Python構文・パスの静的検証とBlenderでの再生成は別で、後者は未実施です。

## 7. 印刷物の再生成元

[`generate_printables.py`](../archive/Experiments/Printables/generate_printables.py)（prepared path: `archive/Experiments/Printables`）。詳細は[MARKERS.md](MARKERS.md)。

## 8. 出典・利用条件（未確認）

- 星表: SIMBAD（<https://simbad.cds.unistra.fr/simbad/>）。星座線: Stellarium western（<https://github.com/Stellarium/stellarium-skycultures/blob/master/western/index.json>）。Draft07 READMEにURLがありますが、取得日・利用条件・再配布可否は**未確認**です。
- 参照画像・素材の利用条件を移譲用に一括整理した記録はありません。公開前に確認してください。
- RealityKitのCustomMaterialを距離補正の候補とした記載があります（Apple公式ドキュメントURLはDraft07 README）。実装は未着手です。

## 9. 現状の未検証・未実装

- 新環境でのBlenderバイナリ再open、画像の欠け、パック状態の確認: **未実施**。
- USDZ/GLBの書出し、単位・原点・色・模様・床遮蔽の確認: **未実施**。
- 本番3層模様、Filter連動、剥離・星座強調: **未完成**。アプリは16個の汎用星＋簡易バンド。
- 距離補正、虹色の視点変化: **未実装**。
