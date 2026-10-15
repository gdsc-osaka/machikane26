# 未知物質と観測孔 改訂案（Draft 03）

## 確認用ファイル

- `UnknownSubstance_Draft03.blend`: 未知物質単体。原点中心、外接球直径0.42m。
- `ObservationHole_and_UnknownSubstance_Draft03.blend`: 穴と未知物質を配置した確認シーン。
- 旧案は `../draft02/` に保持。

## 今回の変更

- ビスマスを思わせる金・銅赤・赤紫・コバルト青・青緑の金属色を強調。
- 59個の結晶の根元を母岩の表面へ合わせ、必要な箇所は内側へ移動して埋め込み。
- 結晶単体を前後の低い角度からComputer Useで目視確認。
- 形状データでも59/59個すべてが母岩と交差することをBVHで検証（`validation.json`）。
- 穴に崩れた開口縁、埋まった小石、凹凸のある地層・岩壁、底の砕石を追加。
- 開口部に出ていたプレビュー床の段差を修正し、内壁の反復を局所的な割れで崩した。
- 上方と反対側から穴の見え方をComputer Useで確認。

## 寸法と描画構成

- 未知物質: 3,352三角形 / 1メッシュ / 1マテリアル。
- 穴: 3,056三角形 / 1メッシュ / 1マテリアル。
- 合計: 6,408三角形（プレビュー床・ライトは除く）。
- 開口径: 約0.70m以上（不規則な縁）。穴の底: Z=-0.585m。
- 組み合わせシーンの床面: Blender Z=0、未知物質の中心: Z=-0.40m。
- 未知物質と穴それぞれのBaseColor / Roughness / Metallic / tangent Normalを2048×2048 PNGでベイクし、blend内にパック。外部画像は同じフォルダーから相対参照。
- 最終マテリアルは画像4枚＋Normal Map＋Principled BSDF。発光・透過・薄膜シェーダーは使用していない。虹色は画像に焼いた固定色で、角度で色が変わる干渉膜シミュレーションではない。

`ObservationHole_Asset`が穴本体。`UnknownSubstance_Draft03`が未知物質本体。
`PreviewRig_DO_NOT_EXPORT`内の床・ライト、および初期シーンのCube / Camera / Lightは将来のアセット書き出しに含めない。
穴の外周は周囲の床に隠れる開いたシェル。結晶同士・母岩の不可視内部面は保持しており、ブーリアン融合はしていない。

## 未実施

USDZ書き出し、RealityKitの床遮蔽との結合、Blender Z-upからRealityKitの座標系への変換検証、iPad実機テスト、星模様レイヤーは未実施。今回の穴はBlenderで制作した外観アセットであり、アプリの既存PortalGeometryは変更していない。

## 工程

`refine_cluster.py` → `bake_asset.py` → `build_hole.py` → `refine_hole.py` → `bake_hole.py`。
ライトの最終調整はプレビュー専用（key 12W、fill 8W、cavity inspection 2.2W）。
制作ソースは`*_source.blend`、根元の移動記録は`root_fix.json`、形状検証結果は`validation.json`。
