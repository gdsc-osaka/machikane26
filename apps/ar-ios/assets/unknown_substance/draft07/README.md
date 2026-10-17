# Draft07 — ケンタウルス座のカメラ前透かし

`Centaurus_Comparison_Draft07.blend` はDraft06のモデルに比較図を追加したコピー。45°・中心から1.1mの基準カメラ前35cmに透明カードを配置し、ピンクの星の輪郭・接続線を重ねている。青白い線が結晶表面の模様。α、β、θ、γ、λのラベルを付けた。

星座図は焼き込んだ発光画像から写し取らず、SIMBADで取得した17星の座標とStellarium westernの接続データから再作成した。元の投影座標との比較誤差は0。したがってこの比較は「採用した星座図と表面模様が一致するか」を検証する。星座線には複数の描き方があり、ゲーム内の星海図もこの接続関係に揃える必要がある。

確認方法:

1. テンキー0で `Centaurus_Reference_45deg` のカメラ表示にする。
2. Outlinerの `Centaurus_Reference_Guide_DO_NOT_EXPORT` コレクションの目アイコンで透かしを切り替える。
3. このコレクションは確認専用。USDZには含めない。

カメラ表示の拡大・縮小は表示サイズを変えるだけで、カメラの実位置は変わらない。実位置を同じ45°のまま1.1mから0.8mに移した比較も行い、透かしと焼き込んだ線の位置がずれることをComputer Useで確認した。近距離の比較では透かしの表示スケールを距離に合わせて変更し、単なる拡大率の違いを除いた。終了時は基準1.1mへ戻して保存。

- `Reference_Matched_Viewport.png`: 基準位置で一致する状態。
- `Reference_Distance08_Viewport.png`: 同じ角度、距離0.8mでのずれ。
- `Reference_Matched_Render.png`: 基準位置の比較レンダー。
- `Centaurus_Reference_Transparent.png`: 比較用透明PNG。

距離補正の実装案（未実装）:

正解方位・仰角を保った仮想投影カメラを用い、AR端末とモデル中心の距離に合わせて投影距離を更新する。頂点／表面位置から透視投影を再計算する必要があり、模様全体の平行移動だけでは奥行きごとの視差を補正できない。RealityKitのCustomMaterialなどで表面位置から発光マスクの参照位置を計算する方式が候補。通常PBRだけを維持する場合は、距離別に焼いた発光マスクを切り替える近似方式も候補になる。

USDZはベースPBRモデルの配布に使い、動的補正はアプリ側の処理とする。Swift Playgroundsでのシェーダー組み込み方法、性能、角度判定の許容幅は実機検証が必要。今回アプリ側の実装は変更していない。

参照:
- 星座線: https://github.com/Stellarium/stellarium-skycultures/blob/master/western/index.json
- 星表: https://simbad.cds.unistra.fr/simbad/
- CustomMaterial: https://developer.apple.com/documentation/realitykit/modifying-realitykit-rendering-using-custom-materials
