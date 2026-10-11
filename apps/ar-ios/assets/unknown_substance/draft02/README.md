# 未知物質 改訂案 — 結晶クラスター

ユーザー提供のアメジスト鉱石写真を形状の参考として、大小59個の結晶が密集する形へ変更。
色はビスマスを思わせる青緑・銅・金の酸化膜風。角度で色が変わる薄膜シェーダーではなく、通常のPBRテクスチャに色の変化をベイク。

- 最終ファイル: `UnknownSubstance_Draft02.blend`
- モデル: `UnknownSubstance_CrystalCluster`（単一メッシュ、単一マテリアル）
- 外接球直径: 0.42m、原点: 中心、3,352三角形
- BaseColor / Roughness / Metallic / tangent Normal: 各2048×2048 PNG
- 画像を相対パスで参照し、blendにもパック済み
- 発光、透過、薄膜、Blender専用の最終シェーダーは使用していない
- 個々の結晶は閉じたシェルで母岩に交差する。内部の不可視面は保持。ブーリアン融合は未実施。
- `PreviewRig_DO_NOT_EXPORT`と非表示の旧案は将来の書き出しから除外する。

Blender MCPで生成・調整・ベイクし、Computer Useで実際のViewportを確認。
細長すぎた柱を太く短くし、面ごとの強い配色を連続した酸化膜風に変更。
ベイク後に見えた先端の細い色帯を広い遷移に修正。
最終状態を正面斜め・反対側・上方から目視確認し、`Viewport_*.png`に保存。

工程スクリプト: `build_cluster.py` → `bake_cluster.py` → `refine_color.py`。
`UnknownSubstance_Draft02_source.blend`はベイク前の制作ソース（最終の色調整は`refine_color.py`を参照）。
USDZ書き出し、RealityKit実機確認、星模様レイヤーは未実施。
第一案Draft01は今回含めず、元リポジトリの制作履歴に保持している。
