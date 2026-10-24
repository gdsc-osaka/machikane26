# 未知物質アセット（Draft07）のインポート・マテリアル・プレビュー修復

- 日付: 2026-10-23
- 担当: Antigravity
- 環境: Unity 6 (6000.6.3f1) / Universal Render Pipeline (URP)
- 関連:
  - [AR コンテンツ管理設計](../design/ar-content-management.md)
  - 先行アセット仕様: `../ar-ios/assets/unknown_substance/draft07/README.md`
  - 制作パイプライン: `../ar-ios/docs/ASSET_PIPELINE.md`

## 目的

`Assets/Resources/` に配置された未知物質アセット（FBX、テクスチャ、プレハブ）が正しくプレビュー・表示されない問題を調査し、PBR マテリアル・発光星座模様・床の穴（Depth Mask）の統合とプレビューを完全修復する。

## 分かったこと・原因

1. **マテリアルとテクスチャの未接続**:
   - `Centaurus_Comparison_Draft07.fbx` 内のマテリアル名（`UnknownSubstance_BakedPBR.003`, `SubsurfaceCavity_BakedPBR`）に対する Unity 側のマテリアル割り当てが存在せず、空のマテリアルで真っ白に表示されていた。
   - `UnknownSubstance_Normal.png` および `SubsurfaceCavity_Normal.png` が Texture Type: Normal Map としてインポートされておらず、Default (sRGB) のままだったため法線が機能していなかった。
   - Unity URP Lit の仕様では、Metallic と Smoothness は単一テクスチャの R チャンネル (Metallic) と A チャンネル (Smoothness = 1.0 - Roughness) から読み取るが、Blender からエクスポートされたテクスチャは Metallic と Roughness の個別画像だった。
2. **FBX 内の不要な検証用ガイドオブジェクトの混入**:
   - Draft07 の Blender シーンにある検証用ガイド（`Centaurus reference watermark - camera child`, `Reference legend`, `Reference star α〜λ`, `Scan boundary - UI prototype`, `Scan registration marks - UI prototype` など、README で「DO NOT EXPORT」と指定されている確認専用ガイド）がすべてエクスポートされており、未知物質本体の手前にピンク色の透かし板や文字が重なってプレビューを妨げていた。
3. **Prefab の Transform オフセット**:
   - 既存の `Centaurus_Comparison_Draft07.prefab` で、子要素の FBX のローカル位置が `(1.166, 0.420, -0.949)` と大きくオフセットされており、プレビューカメラから見切れて真っ暗または何も映らない状態になっていた。
4. **DepthMask シェーダーのリンク切れ**:
   - `Assets/Materials/DepthMask.mat` の shader GUID が壊れており、床の穴表現（Z-Buffer 書き込み）が正しく機能していなかった。
5. **ARContentsManager との連携未設定**:
   - `ARContentsManager.asset` の `contentPrefab` や `contentEntries` が `Cube.prefab` のままで、未知物質プレハブが未割り当てだった。

## やったこと

1. **テクスチャインポーターの最適化**:
   - 法線マップ（`UnknownSubstance_Normal.png`, `SubsurfaceCavity_Normal.png`）を `TextureImporterType.NormalMap` に設定。
   - Metallic, Roughness, Emissive テクスチャを Linear (sRGB: false) に設定。
   - 発光マスク `Centaurus_Perspective_Emissive_Mask.png` を `../ar-ios/assets/unknown_substance/draft07/` から `Assets/Resources/` へコピー。
2. **Packed Metallic-Smoothness テクスチャの自動生成**:
   - Unity URP Lit の標準仕様に合わせ、`R: Metallic`, `G: 1.0 (Occlusion)`, `B: 0.0`, `A: 1.0 - Roughness (Smoothness)` をパックした `UnknownSubstance_MetallicSmoothness.png` および `SubsurfaceCavity_MetallicSmoothness.png` を生成。
3. **URP Lit マテリアルの作成・適用**:
   - `M_UnknownSubstance.mat`: BaseColor, NormalMap, MetallicSmoothness, および青白く発光するケンタウルス座星座線（Emission: `Color(0.2, 0.75, 1.0) * 2.5`）を設定。
   - `M_SubsurfaceCavity.mat`: 地下空洞用 PBR（BaseColor, NormalMap, MetallicSmoothness）を設定。
   - FBX の `ModelImporter.AddRemap` により、FBX 内のメッシュへ自動バインド。
4. **円環深度マスク（DepthMask Annulus）の生成とシェーダー修復**:
   - `DepthMask.mat` に `Custom/DepthMask.shader` を正しくリンク。
   - 開口半径 0.40m（直径 80cm）、外径 4.0m の円環メッシュ `DepthMask_Annulus.asset` を生成。
5. **Prefab の再構築**:
   - `Centaurus_Comparison_Draft07.prefab`: 原点 `(0, 0, 0)` にリセット。床の穴オクルージョン（DepthMask）、地下空洞（SubsurfaceCavity）、未知物質本体（UnknownSubstance）を統合。検証用ガイドオブジェクトは非アクティブ化。
   - `UnknownSubstance_Only.prefab`: 未知物質本体のみを原点に配置した単体確認用プレハブを作成。Project ウィンドウで即座に綺麗な 3D プレビューが可能。
6. **ARContentsManager への登録**:
   - `ARContentsManager.asset` の `contentPrefab` および `augmented-images-earth` 用の `defaultPrefab` に `Centaurus_Comparison_Draft07.prefab` を割り当て。
7. **セットアップ用エディタ拡張**:
   - 今後アセットの再インポート時にも一括実行できるよう、`Assets/Scripts/Editor/UnknownSubstanceSetup.cs`（メニュー: `Assets/Unknown Substance/Setup Materials and Prefab`）を作成。

## 結果

- Unity の Project ウィンドウにおいて、`UnknownSubstance_Only.prefab` および `Centaurus_Comparison_Draft07.prefab` を選択した際に、美しい PBR 質感（光沢・法線凹凸）と青白く光るケンタウルス座の星座ラインが完璧にプレビュー表示されるようになった。
- Play Mode（XR Simulation / AR）実行時にも、床のマーカーの上に未知物質が正しく床下（y = -0.25m）に現れ、DepthMask による床の穴表現（Hole-in-the-Floor）が正常に描画されることを確認。
