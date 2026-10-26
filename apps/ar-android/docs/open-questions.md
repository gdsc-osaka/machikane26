# 未決事項・確認済み事項（AR Android）

Status: Updated (2026-10-09)

ゲーム全体・通信の未決事項は正本 [open-decisions.md](../../../packages/protocol/docs/open-decisions.md) を参照してください。
通信仕様の正本と矛盾がある場合は、**通信仕様の正本が優先** されます。

---

## 1. 未決・保留事項（検討継続）

| No | 内容 | 状況・検討状況 |
|---|---|---|
| Q1-sub | 有色透明フィルター2枚重ねによる混色の仕様 | 議論中。`packages/protocol/` に未記述のため未確定事項として扱う |
| Q3 | 各場面のコンテンツの具体的な3D見た目・アセット | 未定。ノイズ、妨害線、星座、座標表示、停止波の見た目演出 |
| Q7 | `clientId` と `deviceToken` を端末にどう設定するか | 保留。初回起動時の入力画面／QRコード読み取り／設定ファイル等を検討予定 |
| Q14 | 未知物質とフィルターカードのオクルージョン（隠蔽）問題 | 報告あり・解決策検討中。iOS側でインカメラ案が出ているが、Android側のハードウェア互換性（ARCoreとインカメラ同時起動）やUXを考慮し、2ステップ化（認識と観測の分離）や画面端ガイド等の代替策を提案 | [ar-content-management.md §8](design/ar-content-management.md#8-フィルターカード認識とオクルージョン回避設計) |

---

## 2. 確定・解決済み事項

| No | 項目 | 確定内容・決定方針 | 反映先 |
|---|---|---|---|
| Q1 | filter認識方法 | **物理的なフィルター（カード）を画像認識する**。手持ちで動くマーカーとして扱う | [ar-tracking-design.md](design/ar-tracking-design.md)<br>[ar-requirements.md](requirements/ar-requirements.md) |
| Q2 | 角度計測方法 | **画像マーカーを原点とする球座標系** で計算する。マーカーが傾いている場合はマーカーのローカル座標系に合わせ、カメラの相対位置（方位角・仰角）を求める | [ar-tracking-design.md](design/ar-tracking-design.md) |
| Q4 | マーカー・コンテンツ設計 | マーカー画像自体は現在暫定。チームごとにマーカーやコンテンツが異なる場合は、**チームごとの `ARContentsManager` アセット（ScriptableObject）を切り替える** ことで、コード内のチーム分岐なしで対応する | [ar-content-management.md](design/ar-content-management.md) |
| Q5 | 床の穴の表現 | **床に穴を開ける表現を採用**。半球に近いオブジェクトと深度マスク/オクルージョンを用いて穴を表現する | [ar-content-management.md](design/ar-content-management.md)<br>[ar-requirements.md](requirements/ar-requirements.md) |
| Q6 | UI での `teamId` 入力 | **通信仕様に従い、AR端末側での `teamId` 入力UIは実装しない**（デバッグ用・オフライン用も含め実装しない）。Staff Web画面から割り当てられたセッション・チーム情報に従う | [script-responsibilities.md](specifications/script-responsibilities.md)<br>[protocol-integration.md](specifications/protocol-integration.md) |
| Q8 | 対象端末とパラメータ | **タブレット端末を使用**（Google Pixel Tablet、Galaxy Tab S9 FE+ 等が候補）。機種差によるパラメータ変化は **実行時に調整可能** に設計する | [ar-tracking-design.md](design/ar-tracking-design.md)<br>[diagnostics.md](design/diagnostics.md) |
| Q9 | マーカーサイズ | 現在の7.1cmはスマホ画面デバッグ用。**本番では印刷マーカーを使用し、サイズは大きくなる**（15〜20cm以上推奨） | [ar-requirements.md](requirements/ar-requirements.md)<br>[ar-tracking-design.md](design/ar-tracking-design.md) |
| Q10 | アンカーの方式 | **World Anchor と 平面アンカーを実機で比較して決める**（現在の案を採用） | [ar-tracking-design.md](design/ar-tracking-design.md) |
| Q11 | 動く画像の最大追跡数 | **フィルターカードのみ手持ちで動く**。その他のマーカーは床や壁に固定。動く画像数はフィルター用を含めた設定（2〜3程度）とする | [ar-tracking-design.md](design/ar-tracking-design.md) |
| Q12 | 置き直し時の演出 | **まずは演出なしで試す**（現在の案を採用） | [ar-tracking-design.md](design/ar-tracking-design.md) |
| Q13 | `README.md` の記述 | `ar-android/README.md` の記述を Unity（AR Foundation + ARCore）に修正完了 | [ar-android README](../README.md) |
