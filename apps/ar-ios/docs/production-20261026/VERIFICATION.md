# 検証証拠

## iOS本体・ロジック

個人repoの既存 `AR iOS build` ワークフローを再利用した。全体repoのワークフロー・CIスクリプトは変更していない。個人側だけ既存のテストスクリプトへ追加スイートを接続し、元のアプリビルドを行う。

- ソース: `TITANdayo/machikaneAR_TITANdayo` / `bf45d6aad58c9ab5dbb6fdaf10c6285a8fb69160`
- [成功run 40211812579](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/40211812579)
- 検証済みSwiftPMのGit tree: `33c0894461dc5bdad9f680e609ab4ca8baa5928d`。全体repoの提出候補も同一treeで照合。後続の資料・ブラウザー参考整理は本体のビルド済み内容を変更していない。
- ARLogic **68/68**、POC＋QR/reset等 **322/322**、Production **87/87**、合計 **477/477**。
- Xcode16.4 / macOS15のgeneric iOS向けunsigned build成功。
- Camera usage / iPad family / 全Resources / `default.metallib` / ローカルE37 `StopWaveHUD/index.html`・`scene.js`の同梱検査成功。

元POCで報告された302試験と、本版の322試験を混同しない。最初の移植時にfixtureのコピー漏れ、7種類から9種類へ増えたtype一覧の期待値、QRイベントにrequestId:nullを誤って付けた試験入力が検出された。元の厳密decoderを弱めず、fixtureと契約に合う試験入力を修正した。Staff新規IDの指定受理はユーザー確認後に元POCの動作へ戻した。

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
4. 接近中も148:104の縦横比を保つ。
5. RED適用後のBLUE形成はBLUEへ上書きし、前のREDを混ぜない。
6. RED+BLUEの2点タッチでPURPLE、適用後に自動収納。
7. OFFで復帰。ページエラー0。

UIKitの実指入力、実カメラへの減法フィルターの見やすさとは別。録画は1024×768 / 30fps / 約7.33秒 / 無音 / 787,676 bytes。操作の確認用で、全編PVやiPad実機録画ではない。

## Argonレビュー

[5案→選定・実装→再評価の記録](ARGON-REVIEWS.md)。Agy Argonで4ジョブ実施。静止画の誤読や仕様と矛盾する提案は採用しなかった。

## 未検証

印刷実寸・床基準軸、本番RA/DEC、実iPadのMetal材質/メタデータUV精度・WKWebView・追跡・マルチタッチ・性能、公開Serverの停止波/QR/resetとの通し。[現場試験票](DEVICE-CHECKLIST.md)は全て未実施のまま。Mockやブラウザーを実機合格としていない。

実装APIの参照: [Apple CustomMaterial](https://developer.apple.com/documentation/realitykit/custommaterial)、[Custom material rendering](https://developer.apple.com/documentation/realitykit/modifying-realitykit-rendering-using-custom-materials)、[MeshDescriptor](https://developer.apple.com/documentation/realitykit/meshdescriptor)。
