# Draft04 — 床下を透視するスキャン表示

ユーザー承認の方針に合わせ、地表の隆起したヘリと瓦礫を除去。未知物質の外接球直径を48cm、中心を床下25cm、円形スキャン範囲を80cmに変更した。地下空洞はスキャン境界より広く、不規則な岩壁と地層を持つ。中央の岩盤で結晶母岩を支える。

`XRay_and_UnknownSubstance_Draft04.blend` が確認用シーン。`_source.blend` は地下岩壁のベイク前ソース。Draft03は保存したまま。

- `UnknownSubstance_Draft04`: 59結晶と母岩。3,352三角形。Draft03のPBRとUVを維持し、均等拡大。
- `SubsurfaceCavity_Draft04`: 地下岩壁と中央岩盤。BaseColor / Roughness / Metallic / Normalを各2048pxにベイク。
- `Scan_UI_PREVIEW_ONLY`: 床面に沿う細いシアンの境界と登録マーク。AR側のスキャンUIの見た目を示す別オブジェクト。
- `PreviewRig_DO_NOT_EXPORT`: 遮蔽床と確認用ライト。RealityKitへ書き出すモデルには含めない。

両アセットの最終マテリアルは画像4枚＋Normal Map＋Principled BSDF。結晶の虹色は固定のPBR色で、視点依存の薄膜シェーダーではない。

Blenderの不透明な床がスキャン範囲外を遮蔽することで、床下透視の見た目を確認している。RealityKit側では床マスク／遮蔽とスキャン境界を別途実装する必要がある。この段落はDraft04制作時の記録。現在のアプリには48cm/深さ25cm/80cmの寸法を反映済みだが、このBlender外観モデルは未統合。USDZ書き出し・iPad確認・星座模様の実装は未実施。

再作成はDraft03の組み立てシーンを開き、Blender MCPで `build_xray.py` → `finalize_xray.py` を実行する。
