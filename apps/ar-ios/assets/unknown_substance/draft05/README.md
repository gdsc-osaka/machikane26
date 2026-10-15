# ケンタウルス座・発光表示の試案

Draft04の直径48cm、中心深さ25cm、スキャン範囲80cmを維持。ケンタウルス座のみを青白く発光させる読みやすさの確認用シーン。元のDraft04は模様なしで保存済み。

`Centaurus_Emission_Preview_Draft05.blend` を開く。結晶マテリアルのPrincipled BSDFのEmission Strengthを0にすると模様なし、3で今回の試案になる。

星17点と接続線を仮の45°視点から結晶の既存UVに投影し、`Centaurus_Emissive_Mask.png`（白黒、2048px、Non-Color）に生成。表面マテリアル上の発光なので線を空中に浮かせていない。星の座標は公開SIMBADからHIP識別子で取得（元データ: `../draft04/centaurus_stars.csv`）。接続関係はStellariumのwestern skycultureを参照。

- 星の位置: https://simbad.cds.unistra.fr/simbad/
- 星座線: https://github.com/Stellarium/stellarium-skycultures/blob/master/western/index.json
- 参考星図: https://iauarchive.eso.org/static/public/constellations/pdf/CEN.pdf

形状を見ながら判断する第一試案。投影は平行投影で、実際の透視視点では凹凸・距離によるずれがある。正解カメラの確定、厳密なアナモルフォーシス、3層模様、Filter連動、USDZ、iPad確認は未実施。シーンの床・スキャンUI・ライトはプレビュー専用。

作成スクリプト: `../draft04/preview_centaurus.py`。星座の接続データは同スクリプトの`lines`、座標の変換は`stars`。最終ゲーム用星海図と同じ接続関係に合わせる必要がある。
