# E01 制作版 v1（Sol）

状態: IN_PROGRESS / 対象NOT_TESTED。採点・公開確認前。

入力は `assets/unknown_substance/draft04/XRay_and_UnknownSubstance_Draft04.blend`。
原本SHA256 `1d48e6c366e6f842c2e72cc84ab66630e95636510da36f09be4e193af59cdb7d`。
SolがBlender MCPで開き、変更前に `E01_production.blend` へ別名保存した。
原本は上書きしていない。結晶・地下空間のgeometryは変更していない。

実制作: カメラを床面基準位置 `(0,-0.7778175,0.7778175)`、注視点 `(0,0,-0.13)`。
初版lens42mmを32mmへ変更して床の余白を回復。床材を青灰色へ調整。
画角は構図評価用で、ゲームの正解方位/仰角/距離ではない。

`before.png`: 比較前、42mm・元の床材。
`after.png`: 比較後、32mm・青灰色床材。
`covered.png`: 同じ32mmカメラで透視前の床を別レンダー。
透視前の平面disk・床・デジタル境界・照明はPreviewRig/Scan_UIに属する。
物理的に盛り上がる穴のヘリは作っていない。
結晶は床下、実vertex最大Z=-0.1222m。48cmは既存外接球の設定、中心-25cm、スキャン径80cm。

Siteは実Blender静止レンダーを決定的なBrowser timelineで合成する `BROWSER_PROTOTYPE`。
レンダー素材は `BLENDER_RENDER`。操作可能な3D・RealityKit描画・対象録画ではない。
0〜700ms床面、700〜2600ms透視展開、2600〜6000ms結果保持、loopHold2000ms。
fixture standard/depth-section、seed1（乱数なし）、指定3viewportで評価する。

本番への組込み: 既存UnknownSubstance_Draft04/SubsurfaceCavity_Draft04 meshとPBR参照を対象側へ渡す。
PreviewRig/closed floor disk/Scan_UI/camera/lightをモデル配布から除外。
Z-up制作座標をRealityKit Y-upへ変換、単位mと原点/床面を保持。
Runtime床検出・床遮蔽マスク・スキャン円・追跡を実装して実寸/遮蔽一致をiPadで確認する。
今回USDZ書出し・Swift/RealityKit変更・CIビルド・実機試験は未実施。
静止合成とRuntime3Dの視差・照明・輪郭・遮蔽は同等性未確認。

再現script: open_source.py → render_preview.py → improve_rig.py。
各scriptはSolが全内容を書き、入出力を確認後MCP経由で実行した。
improve_rig.pyを再実行すると制作sceneにdiskが追加されるため、必ずopen_source.pyから新規再現する。
MCP実行の権限拒否なし。Computer Use初回アプリ承認timeout後、Blender画面操作・MCP接続確認に成功。
