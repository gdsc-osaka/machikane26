# E37 停止波フィナーレ — 完成素材（2026-10-17）

DSHで完成した15秒の演出素材とブラウザー制作プレビューです。iPad本体のネイティブ演出、実機性能、音響／LED／実Server同期の完成を意味しません。

- [専用スタジオ](../../../previews/effects/e37/v7/preview/index.html)（HTTPルートはpreviews/effects）
- [組み込み・検証・通信差分](../../../docs/effects/E37_FINAL_2026-10-17.md)
- [配布ファイルとSHA256](HANDOFF_MANIFEST.json)
- [Blender制作元](production/e37/v7/blender/e37_satellites_v6.blend)

採用した構図はWebが下→上、ARが左→右。ARのコンパスは右側の縦型で、84pxの射撃ゲートと一体です。機体PNG・3段リング・ベジェ集結・RCS/ウイング展開、発射前シェイクと引き絞り、4層プラズマと長い光糸、残り火と霞の余韻を含みます。無音です。

## 編集元と再生成

現在の描画ソースはpreviews/effects/e37/v7/modules、プレビューは同preview/index.html。production側のBlenderファイルは承認済み機体の編集元です。v6というファイル名はリング分離アセットの生成来歴で、描画演出の版はv7完成版です。

Blender 5.2系で再生成する場合、production/e37/v7/blender/build_e37_satellites.pyをbackgroundで実行します。兄弟v5のblendとmanifestが入力で、相対配置を維持してください。v7/assetsのサブ衛星PNGは保持して使います。生成後はv7/assetsの画像をレビューしてからpreviews側へ反映します。今回の同期作業では再レンダー・再生成は実行していません。

Blenderに残るカメラ・ライト・確認用リグ・非表示機体は制作設定です。USDZ/RealityKit向けの配布モデルとしてそのまま採用せず、原点・単位・軸変換・不要物の除去と実機表示を別途確認してください。

## 軌道改修版

[2026-10-17の更新差分](../../../docs/effects/E37_ORBITAL_UPDATE_2026-10-17.md)。サブ衛星6方向のPNGとUVメタデータも更新しました。既存のblendは同一ですが、再レンダー用のproduction/e37/v7/blender/render_v7_pods.pyを追加しています。再生成は既存リング用builderの後にこのpods用スクリプトを実行してください。v5の入力blendとv7の既存manifestが必要です。今回は同期のみで再レンダーは実行していません。
