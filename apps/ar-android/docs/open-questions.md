# 未決事項・確認済み事項（AR Android）

Status: Updated (2026-10-26)

ゲーム全体・通信の未決事項は正本 [open-decisions.md](../../../packages/protocol/docs/open-decisions.md) を参照してください。
通信仕様の正本と矛盾がある場合は、**通信仕様の正本が優先** されます。

---

## 1. 未決・保留事項（検討継続）

| No | 内容 | 状況・検討状況 |
|---|---|---|
| Q1-ui | フィルターUIデザインと長押し/同時長押し実装 | **保留**。フィルターはUIボタン長押し（2ボタン同時長押しで混色）に変更されたが、デザインの詳細がまだ上がってきていないため、詳細がブランチに反映されるまでUI実装は保留する |
| Q7 | `clientId` と `deviceToken` を端末にどう設定するか | 保留。初回起動時の入力画面／QRコード読み取り／設定ファイル等を検討予定 |
| Q15 | 本番正解角度に対応したアナモルフォーシス投影アセット | PR31プレビューの投影角度（0°/60°/120°・仰角45°）は仮版。本番正解角度（Yaw 90°→135°→210°、Elevation 45°）に対応する本番テクスチャ・投影基底の提供待ち。描画とSCAN判定は分離設計済み | [adopted-presentation-design.md](design/adopted-presentation-design.md) |

---

## 2. 確定・解決済み事項

| No | 項目 | 確定内容・決定方針 | 反映先 |
|---|---|---|---|
| Q1 | filter適用方法 | **物理フィルターカードの画像認識は廃止**。**UI上に配置されたボタンを長押しして適用する方式**に変更。色を混ぜる場合は2つのボタンを同時に長押しする。物理カードスキャン機能は削除。デザイン詳細待ちのため実装は保留 | [script-responsibilities.md](specifications/script-responsibilities.md)<br>[ar-content-management.md](design/ar-content-management.md) |
| Q1-sub | 混色の仕様 | **解決済み**。UI上で赤と青の2ボタンを同時に長押しすることで紫（PURPLE）を生成・適用する | [script-responsibilities.md](specifications/script-responsibilities.md) |
| Q2 | 角度計測方法 | **画像マーカーを原点とする球座標系** で計算する。マーカーが傾いている場合はマーカーのローカル座標系に合わせ、カメラの相対位置（方位角・仰角）を求める。正解角度は Step 1: 90°/45°、Step 2: 135°/45°、Step 3: 210°/45°（許容範囲: Yaw ±15° / Elevation ±12°） | [ar-tracking-design.md](design/ar-tracking-design.md)<br>[protocol-integration.md](specifications/protocol-integration.md) |
| Q3 | 各場面の演出・アセット仕様 | **解決済み**。`apps/ar-ios/previews/adopted/` および PR31 引き継ぎ資料に基づき、全13区間の演出仕様（Black Bismuth独自シェーダー、3層投影、剥離・光粒子、スリップ演出、星図同定、固定HUD展開・E37停止波等）を確定 | [adopted-presentation-design.md](design/adopted-presentation-design.md) |
| Q4 | マーカー・コンテンツ設計 | マーカー画像自体は現在暫定。チームごとにマーカーやコンテンツが異なる場合は、**チームごとの `ARContentsManager` アセット（ScriptableObject）を切り替える** ことで、コード内のチーム分岐なしで対応する | [ar-content-management.md](design/ar-content-management.md) |
| Q5 | 床の穴の表現 | **床に穴を開ける表現を採用**。半球オブジェクトと深度マスク/オクルージョン（`DepthMask.shader`, Queue: Geometry-1）を用いて穴を表現する | [ar-content-management.md](design/ar-content-management.md)<br>[ar-requirements.md](requirements/ar-requirements.md) |
| Q6 | UI での `teamId` 入力 | **通信仕様に従い、AR端末側での `teamId` 入力UIは実装しない**（デバッグ用・オフライン用も含め実装しない）。Staff Web画面から割り当てられたセッション・チーム情報に従う | [script-responsibilities.md](specifications/script-responsibilities.md)<br>[protocol-integration.md](specifications/protocol-integration.md) |
| Q8 | 対象端末とパラメータ | **タブレット端末を使用**（Google Pixel Tablet、Galaxy Tab S9 FE+ 等が候補）。機種差によるパラメータ変化は **実行時に調整可能** に設計する | [ar-tracking-design.md](design/ar-tracking-design.md)<br>[diagnostics.md](design/diagnostics.md) |
| Q9 | マーカーサイズ | 現在の7.1cmはスマホ画面デバッグ用。**本番では印刷マーカーを使用し、サイズは大きくなる**（15〜20cm以上推奨） | [ar-requirements.md](requirements/ar-requirements.md)<br>[ar-tracking-design.md](design/ar-tracking-design.md) |
| Q10 | アンカーの方式 | **ARTrackedImage 直接子要素方式を正式採用**（追従遅延・ドリフトゼロ） | [ar-tracking-design.md](design/ar-tracking-design.md) |
| Q11 | 動く画像の最大追跡数 | **手持ちフィルターカードのスキャン廃止**に伴い、動く画像の追跡は不要。床に固定された観測孔マーカーのみを対象とする | [ar-tracking-design.md](design/ar-tracking-design.md) |
| Q12 | 置き直し時の演出 | **まずは演出なしで試す**（現在の案を採用） | [ar-tracking-design.md](design/ar-tracking-design.md) |
| Q13 | `README.md` の記述 | `ar-android/README.md` の記述を Unity（AR Foundation + ARCore）に修正完了 | [ar-android README](../README.md) |
| Q14 | フィルターカードと未知物質のオクルージョン問題 | **解決済み**。物理カードスキャンを廃止し、画面UIボタン長押し方式へ変更したことで、カメラ映像内の手前物体オクルージョン問題は根本的に解消 | [ar-content-management.md §8](design/ar-content-management.md#8-フィルター操作方式の変更uiボタン長押し混色) |
