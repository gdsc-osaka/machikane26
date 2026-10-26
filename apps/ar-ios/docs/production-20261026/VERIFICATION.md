# 検証証拠

## 最新 r6：位置固定・起動ライフサイクル

- ソース: `8665011a5dc8770467ffb82b3c85f0d06bf87e2d`、SwiftPM tree `3566d38c5c0deea9464f73be65d1691f8d14e92d`。
- [CI run40285891545](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/40285891545)でARLogic68 +通信322 +Production105 +追跡42 = **537/537**、Xcode16.4 unsigned iOS本体ビルド・素材/Metal同梱検査に成功。
- 新しい42項目は重複起動予約、pause/reset/detach前の遅延処理、画像喪失とWorld Anchor保持、再捕捉、World Anchor喪失、POC08補正閾値・速度係数・外れ値・収束を検証。ARKitの実空間精度やUIKit描画の自動合格ではない。
- [r6配布](https://github.com/TITANdayo/machikaneAR_TITANdayo/releases/tag/ipad-production-2026-10-26-r6)のZIPはSwiftPMだけの65ファイル、19,796,614 bytes。全ファイルをテスト済みGit blobと照合し、公開後の再ダウンロードもSHA256 `2a5d16fe3837a96f485350679fb42bc8b227bbf5fb9bf204a249ed5031421538`と一致。
- CI ZIPとWindows ZIPは圧縮結果が異なるが、展開した65ファイルすべてが同一Git blobと一致。証拠は [ci-r6.json](proof/ci-r6.json)。
- 実iPadの位置安定性・Playgroundsインポート・公開Server通しは未確認。[TRACKING-R6.md](TRACKING-R6.md)の比較が必要。以下のr5以前の記録は履歴。


## iOS本体・ロジック

個人repoの既存 `AR iOS build` ワークフローを再利用した。全体repoのワークフロー・CIスクリプトは変更していない。個人側だけ既存のテストスクリプトへ追加スイートを接続し、元のアプリビルドを行う。

- ソース: `TITANdayo/machikaneAR_TITANdayo` / `67914739fa048b92a82a5091d92c5da154ec538a`
- [成功run 40279658646](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/40279658646)
- 検証済みSwiftPMのGit tree: `db2b3bc5b13b4c0a356c2b93124942d2e5ea472d`。提出候補はこのtreeと照合する。
- ARLogic **68/68**、POC＋QR/reset等 **322/322**、Production **105/105**、合計 **495/495**。
- Xcode16.4 / macOS15のgeneric iOS向けunsigned build成功。
- Camera usage / iPad family / 全Resources / `MetalLibrary/adopted-surface.metallib` / ローカルE37 `StopWaveHUD/index.html`・`scene.js`の同梱検査成功。

元POCで報告された302試験と、本版の322試験を混同しない。最初の移植時にfixtureのコピー漏れ、7種類から9種類へ増えたtype一覧の期待値、QRイベントにrequestId:nullを誤って付けた試験入力が検出された。元の厳密decoderを弱めず、fixtureと契約に合う試験入力を修正した。Staff新規IDの指定受理はユーザー確認後に元POCの動作へ戻した。

追加監査前の477/477成功版は `bf45d6a` / run40211812579 / app tree33c0894461dc5bdad9f680e609ab4ca8baa5928d。追加監査で、UIの30Hz時計より新しいAR観測値が誤って未来扱いになる問題を検出し、SCAN押下時の実時刻で鮮度を評価するよう修正した。真の未来値は引き続き拒否する。また、剥離中に送信フェーズ・終了・再ロック・切断へ移った場合は旧完了を送らないガードを追加した。7項目の退行試験を増やし、r2の484項目で確認済み。r3は形成色の見分けと最初の着弾前の無形成を追加し489項目。較正用の床十字は通常描画から除外し、生成設定の古い暫定フラグも実際の本番投影と整合させた。

## 投影・素材

ブラウザー参考での数値検証。iPadの視差・材質ランタイムの証拠ではない。

- 距離0.8/1.1/1.5m、各距離でA39点・B24点・C65点がメッシュに交差し、正解視点の投影誤差は検査閾値1e−7m以内。異なる視点ではRMS誤差が0.003mを超え、3方向が同一の投影になっていない。
- 210°と−150°のフレーム差最大 `1.6653345369377348e-16`。
- 17星・16接続線。PURPLEの元マスクファイルと採用メッシュは元採用版とSHA256一致。
- Yaw境界±15°の9面参考画像を取得。SCANのYaw±15°／仰角±12°境界の包含はFoundation試験で確認。実機の読みやすさは現場確認。

数値証拠は [projection-verification.json](proof/projection-verification.json)、[境界画像](proof/projection-boundaries.png)。モデルの頂点は変えず、Aの模様だけ新しい方向の輪郭へ相似縮小/オフセットした。

## 操作プレビュー

ブラウザーの実pointer操作とCDPの2点タッチで確認。

1. 通常時は4ノードを隠す。
2. 途中離指で適用しない。
3. 100%形成だけでは適用せず、480msの視点通過で切り替える。
4. 接近中もビューポートと同じ縦横比を保つ（幅・高さとも画面の26%）。
5. RED適用後のBLUE形成はBLUEへ上書きし、前のREDを混ぜない。
6. RED+BLUEの2点タッチでPURPLE、適用後に自動収納。
7. OFFで復帰。ページエラー0。

UIKitの実指入力、実カメラへの減法フィルターの見やすさとは別。r3録画は1024×768 / 30fps / 9秒 / 無音 / 941,366 bytes。操作の確認用で、全編PVやiPad実機録画ではない。

## Argonレビュー

[5案→選定・実装→再評価の記録](ARGON-REVIEWS.md)。Agy Argonで6ジョブ実施。静止画の誤読や仕様と矛盾する提案は採用しなかった。

## 未検証

印刷実寸・床基準軸、本番RA/DEC、実iPadのMetal材質/メタデータUV精度・WKWebView・追跡・マルチタッチ・性能、公開Serverの停止波/QR/resetとの通し。[現場試験票](DEVICE-CHECKLIST.md)は全て未実施のまま。Mockやブラウザーを実機合格としていない。

実装APIの参照: [Apple CustomMaterial](https://developer.apple.com/documentation/realitykit/custommaterial)、[Custom material rendering](https://developer.apple.com/documentation/realitykit/modifying-realitykit-rendering-using-custom-materials)、[MeshDescriptor](https://developer.apple.com/documentation/realitykit/meshdescriptor)。

## r3の画面色・入力の再現試験（履歴・下地はr4で廃止）

RED適用→BLUE単色650ms保持の状態は、applied=[RED]、forming=[BLUE]。遮光下地上のBLUEはRGB(38,148,255)で、形成キャンバス下部の青成分が赤の2倍以上、未形成上部は無彩色の暗色を維持する。全画面の色ベールが非空で、次の適用かOFFまで保持されることを確認した。

保持したノードの実描画パケット数>0、最初の200ms飛行後の下→上形成、途中離指の未適用/0%復帰、100%後480msの適用、CDPの実2点タッチによるPURPLE、ページ例外0を確認。証拠は [状態と画素](proof/filter-r3-browser-checks.json)、[RED上のBLUE形成](proof/filter-r3-blue-on-red.png)、[画面全体へのRED保持](proof/filter-r3-red-applied.png)。

iPad版は同じ状態機械と色係数を使用し、UIKit指追跡・SwiftUI Canvasの供給粒子/積層・旧画面色の通過マスク・220ms展開をコンパイル済み。実指と実カメラ上の見え方は未確認。

## r4：形成/拡大領域から新フィルターと新模様を適用

ブラウザーの実Mouse/二点Touch入力と、試験ページだけの固定RAF時計で、同じ画面位置を画素比較した。元の実装コードにテスト専用の状態変更APIは追加していない。

- 未操作で開いた中央と、閉じた素の中央：最大差0（黒窓なし）。
- RED→BLUE接近150msのカード内側と、最終BLUEの同じ位置：最大差1/255（ブラウザーの合成丸め範囲）。
- 同フレームの領域外と、元REDの同じ位置：差0。
- 100%形成＋450ms（論理適用前）と＋481ms（直後）の表示領域1024×570：差0。最後の切替で色計算が変わらない。
- 形成中の供給粒子と着弾光、途中離指の0%復帰/旧選択維持、二点タッチPURPLE、ページ例外0を確認。

[画素比較と状態](proof/filter-r4-browser-checks.json)、[RED上のBLUE形成](proof/filter-r4-growing.png)、[接近中の新BLUE領域](proof/filter-r4-expanding.png)。録画は1024×768・30fps・9秒・無音・941,366 bytes。ブラウザー参考でありiPad録画ではない。

Nativeは同じ正規化矩形をSwiftUIの画面色マスクとMetalの模様色切替に使う。ARフレームがUI時計より進んでも、論理適用の前に新色を期限切れにしない。形成0%、下側1/4の領域、全画面到達、未来の開始、通過後の保持をFoundation試験に追加した。画面への投影には [Apple公式Metal RealityKit API](https://developer.apple.com/metal/Metal-RealityKit-APIs.pdf) のmodel_to_view / view_to_projectionを使用し、roughness/metallicの線形スカラーをunlit材質の領域パラメーターに使う。実カメラと同じ画面位置に合うこと・実指・fpsはiPadで別確認が必要。

r4初回のiOSビルドでは走査光のCGFloat/Double式が曖昧と検出され、座標変換を明示して修正。上記の修正版で495項目とunsigned本体ビルド・素材同梱が成功した。失敗した初回runを合格の証拠には使っていない。

## r5：iPadのMetalソース非対応エラーと専用ZIP

ユーザーの実iPadで「Metal shader file adopted-surface.metal not supported」を確認。r4はXcodeのMetalビルドが成功していたが、iPad Swift Playgroundsでの読み込みを保証しない。Package.swiftがShadersをprocessし、生の.metalを含め、実行時もmakeDefaultLibraryへ依存していたことが原因の構成差だった。

生の.metalを配布SwiftPMから削除し、編集元のadopted-surface.metal.txtからmacOS/Xcodeのiphoneos向けMetalツールで事前コンパイルした。ライブラリはMetalLibraryディレクトリをcopyして同梱し、[Apple makeLibrary(URL:)](https://developer.apple.com/documentation/metal/mtldevice/makelibrary(url:))で明示的に読み込む。実行時コンパイルや描画を単純な代替モデルへ置換する回避策は使っていない。

最終CIはコミット済みライブラリを再生成せず、その実物と入力テキストのSHA256対応を検査して495項目・unsigned iOSビルド・バンドル内ライブラリの一致に合格した。追加したのは個人側の既存CIの検査/ZIP出力で、全体側のCIには変更なし。

配布ZIPはtools/playgrounds/package-ipad.mjsでGitの64ファイルをバイト単位で書き出す。直下はMachikaneAR.swiftpm/だけ、raw .metalは0。Windows .NETの別ZIPリーダーで全64ファイルをGit SHA256と照合し一致。ファイルMachikaneAR-iPad-6791473.zip、19,792,979 bytes、SHA256 492834378c4b1b4c1139fe1348c34a8d4ef17e0a3798f616d5aec515f22e4cd6。

本修正版を実iPadのSwift Playgroundsで開いて実行する最終確認はユーザー側で必要。Xcode成功を実iPad合格とは報告しない。
