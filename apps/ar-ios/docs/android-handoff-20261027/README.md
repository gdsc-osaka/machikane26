# Android班向け：採用演出・停止波の移植ガイド

Status: Draft（iPad・Android実機確認、サーバー結合待ち）  
作成日: 2026-10-27

この資料は、iOSの実装をAndroid担当がUnityへ移すための作業資料です。Androidアプリを変更したり、動作確認を完了したりしたものではありません。ユーザーが言及した「停止波演出のWeb班引き継ぎ」サイドチャットの本文は取得できておらず、この資料はそのコピーではありません。

基準は個人repo commit `98afef289eaa56ad139e71950eb025cddf0a04d0` と、全体repoのドラフト [PR #35](https://github.com/gdsc-osaka/machikane26/pull/35) です。着色中心・HUD切り替え・星の改善、および干渉kernelを含むMetalライブラリのメタデータ検証を含みます。個人repoの[macOSビルド](https://github.com/TITANdayo/machikaneAR_TITANdayo/actions/runs/40425706235)でSwiftテスト、本番・オフラインのiOSビルドに成功しています。移植着手時にはPRの最新版とSHAを確認してください。

最新の追加変更は、着色中心のNode試験（72視点）、星の境界試験、Edgeの確認を通過しました。これらやmacOSビルドは、iPad・Android GPUでの見え方・性能の確認には代わりません。統合版の実機検証は未完了です。

## 先に確認すること

1. Android側は **Unity / AR Foundation / ARCore** です。実機でのトラッキング経緯と既存の責務分担を先に読んでください。特に、Androidで実機検証済みの `ARTrackedImage` 子要素方式を、iOSのWorld Anchor方式に無条件で置き換えないでください。
   - [Android班の作業規約](../../../ar-android/AGENTS.md)
   - [Androidの資料入口](../../../ar-android/docs/README.md)
   - [トラッキング設計と実機実験](../../../ar-android/docs/design/ar-tracking-design.md)
   - [スクリプトの責務](../../../ar-android/docs/specifications/script-responsibilities.md)
   - [通信・フェーズ](../../../ar-android/docs/specifications/protocol-integration.md)
2. [共通protocol](../../../../packages/protocol/docs/message-catalog.md) と未マージ [PR #34](https://github.com/gdsc-osaka/machikane26/pull/34)、[#36](https://github.com/gdsc-osaka/machikane26/pull/36)、座標形式の [#37](https://github.com/gdsc-osaka/machikane26/pull/37) の最新head・マージ状態を確認してください。固定session前提の古い資料だけでは、端末一括切り替え・QRに不足があります。
3. この候補はiOS unsigned build・単体テスト済みですが、現行統合版のiPad実機の追跡／描画／QRや公開Server通し、Androidの性能・視覚一致は未確認です。PCでの動画やブラウザ描画を実機成功の代わりにしません。

## 移植の順番と参照箇所

### 1. 床・未知物質・座標

- マーカーの実際の印刷幅・配置方向を現場で測定し、Androidの既存画像トラッキングで床へ固定します。未知物質は直径約48 cm、中心は床下25 cm、開口径は80 cmです。床の角度基準は**0 cm**で、物体をさらに25 cm下げ直さないよう、メッシュ原点との関係を確認します。[iOSの空間・素材説明](../production-20261026/README.md) と [観測基準の実装](../../MachikaneAR.swiftpm/Sources/Game/OfflineObservationReference.swift) を参照。
- iOSのデータはBlender座標 `(x,y,z)` をRealityKit `(x,z,-y)` に変換しています。Unityと各資産の座標系・法線・UVの上下・三角形の巻き順を実データで検査し、同じ式をそのまま移す前に `ARTrackedImage` ローカル座標で検証します。左右反転を見た目のフィルター調整で隠さないこと。
- 方位はマーカーローカルの +Z を0°、+X方向を正とします。画面の角度表示は正規化した正の方位・仰角で、中央やや下の半透明HUD。シアンのサークル・目盛りはマーカーに追従する空間要素で、角度のテキストは画面固定です。AR座標とRA/DECは別物です。[コンパス・投影](../../MachikaneAR.swiftpm/Sources/AR/OfflineARProjection.swift)、[角度表示](../../MachikaneAR.swiftpm/Sources/UI/OfflineAngleReadout.swift)、[判定設定](../../MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift)。
- 3層の模様・星座は、視点で投影位置を変える表現です。紫の元の模様形状は変更しないでください。距離補正は表示のためのもので、SCANの追加の正誤条件にしません。[投影の交差・距離補正](../../MachikaneAR.swiftpm/Sources/Game/OfflineProjectionGeometry.swift) とGPU側の [編集用shader](../../MachikaneAR.swiftpm/Sources/Resources/adopted-surface.metal.txt) を参照。MetalのバイナリをAndroidで使うのではなく、UnityのShaderLab/HLSL等に意味を移植し、実機で透過・深度・座標を照合します。
- 初期の着色は、床下の物体**と穴の内面**が中心から表面に沿って広がるものです。物体の幾何中心を画面に投影した位置を起点として、画面上の距離から展開する修正を実装しました。同じ位置・マスク・半径の関係をAndroidでも再現し、端末姿勢や視点を変えて検証してください。

### 2. フィルター・小謎・干渉・解析

- 画面下の4ノードは長押しで形成、完了すると膜が手前へ近づき、通過した範囲から画面全体と模様に色が残ります。前のフィルター色を次回の形成へ引き継がず、赤＋青を同時に保持したときのみPURPLE。減法混色は描画用の透過率の積であり実測スペクトルではありません。[入力・透過係数](../../MachikaneAR.swiftpm/Sources/Game/ProductionInteraction.swift)、[形成UI](../../MachikaneAR.swiftpm/Sources/UI/ResonanceInjectorView.swift)。Android側の物理フィルター認識との統合方法は担当者が既存仕様を確認してください。
- 小謎の赤い強発光は正しい方位付近で発生し、**仰角45°を条件にしません**。大謎のSCANは別条件です。現在の許容幅とラップ処理は [タイムライン](../../MachikaneAR.swiftpm/Sources/Game/OfflineVisualTimeline.swift) と `FinalPuzzleConfig.swift` を確認。演出の発光だけでゲーム進行を確定させないこと。
- 干渉はユーザーが完成と評価した演出です。完成版を変更せず参考にしてください。画面を揺らすだけでなく、結晶とカメラ像に干渉・ノイズを作用させます。[干渉ポストプロセス](../../MachikaneAR.swiftpm/Sources/AR/OfflineInterferencePostProcess.swift) とshaderの `offline_interference` を参照し、Androidでは実カメラとAR描画の合成順、負荷、可読性を実機で評価します。
- 下部ゲージの剥離、光粒子、色変化を同じ進行に同期。追跡喪失・観測値の鮮度不足・画面離脱・サーバー切断／状態変更中に完了通知を送らず、中断前の表示へ戻します。65〜100%では、星の位置を維持しながら結晶内部の控えめな光散乱と、星座線を伝う光を追加しました。端末GPUでの明るさ・性能は未確認です。[本番進行](../../MachikaneAR.swiftpm/Sources/Game/ProductionSession.swift)、[表示ゲージ](../../MachikaneAR.swiftpm/Sources/UI/OfflineGauge.swift)、[状態判定](../../MachikaneAR.swiftpm/Sources/Game/ProductionInteraction.swift)。

### 3. 星図・同定・停止波HUD

- 星座の点・線は、観測対象のメッシュへの交差位置を実カメラへ投影して描画します。カメラ映像への単なる固定画像として置き換えないこと。`offline-chart.json` と `adopted-mineral-mesh.json`、[投影](../../MachikaneAR.swiftpm/Sources/AR/OfflineARProjection.swift)、[Overlay](../../MachikaneAR.swiftpm/Sources/OfflineOverlay/overlay.js) が参考です。RA/DECの値はサーバーから座標値を受信したものと誤認せず、承認済みの端末設定と表示解禁状態・共通仕様に従います。
- **停止波はiPad画面上の水平HUD**であり、傾いたAR空間ウィンドウとして扱いません。HUD開始後0.32秒で同定表示を滑らかにフェードし、星図の位置投影・WebKit/Canvas更新を停止する実装です。引き継ぎ中は描画mode 5を用い、フェード後の材質mode 7では同定模様の不要なMetal計算を省きます（鉱石全体のGPU描画を停止する意味ではありません）。見た目だけ透明にして計算を回し続けないこと。Android側は同等の排他・停止を実装し、端末実測で検証してください。
- `FINAL_TRANSMISSION_STARTED` は待機で、発射開始ではありません。`STOP_WAVE_EFFECT_STARTED` と状態同期の `startedAt` / `endsAt` で開始待ち、途中合流、終了後を復元し、遅れて受信した端末で最初から再生し直さないこと。[時刻同期のiOS実装](../../MachikaneAR.swiftpm/Sources/Game/ProductionInteraction.swift) と [Androidの通信説明](../../../ar-android/docs/specifications/protocol-integration.md) を参照。時刻同期や開始遅延を実機同士で測ること。
- 既存iOSは同梱ローカルCanvasの [scene.js](../../MachikaneAR.swiftpm/Sources/StopWaveHUD/scene.js)、[hud-opening.js](../../MachikaneAR.swiftpm/Sources/StopWaveHUD/hud-opening.js)、[hud-player.js](../../MachikaneAR.swiftpm/Sources/StopWaveHUD/hud-player.js) と `assets/` を使い、ネットワークから画像を取得しません。Unity側で同梱Web表示を使うか、同等のネイティブ演出へ移すかはAndroid担当の実装・端末性能に合わせて決め、任意の外部URL実行を許さないこと。最後はHUDと最終画面を保持し、残粒子を徐々に消してから描画を止める仕様です。

## 素材の入手先・注意

| 用途 | iOS参考ファイル |
|---|---|
| 形状・穴 | `../../MachikaneAR.swiftpm/Sources/Resources/adopted-mineral-mesh.json`、`adopted-cavity-mesh.json`、`adopted-cavity-color.png` |
| 模様・剥離・星座 | 同 `production-patterns.json`、`adopted-edge-data.png`、`adopted-peel-points.json`、`offline-chart.json` |
| 床認識画像 | 同 `floor_production.png`。物理印刷幅・方位は実測 |
| 停止波の既存Canvas・衛星 | `../../MachikaneAR.swiftpm/Sources/StopWaveHUD/` の `index.html`、JS 3点、`assets/` のPNG・manifest |
| 衛星の編集元 | 個人repo `assets/effects/E37/production/e37/v7/blender/` および `v5/`。v7演出版とv6というBlendファイル名は別。全体repoのPRに編集元すべてが含まれるとは限りません |

リポジトリに権利・配布許可が明記されていない素材は、Android側での配布前に権利と利用範囲を確認してください。asset manifestには開発機のパスを含む記録があるため、移植時にパスを参照しないよう相対化・不要情報を整理し、必要なUVと素材対応は保持してください。素材やモデルの手直し、再生成、再配布の権限はこの資料だけでは確定しません。

## セッション・QRと復旧

管理用WebSocketとゲーム用WebSocketを分け、端末は管理接続が返す割当と固定teamを検証してからゲームへ接続します。HELLOと最初の `STATE_SYNC` を確認して `CONNECTED`、最新発行IDのQRが実際に表示された後で `READY`。session・team・generation・issue ID・期限が変われば古い接続とQR、非同期callbackを無効にします。QRの表示は読み取り成功を意味しません。端末credentialやQR URLをログ・資料・画像・ソースに入れないでください。[管理接続の参考実装](../../MachikaneAR.swiftpm/Sources/Networking/Transport/DeviceControlService.swift) と [移行・運用](../device-control-20261027/README.md)。

`STATE_SYNC` は復帰時の正本、過去の古いversionは無視。session/team変更や `TEAM_RESET` は古い完了・旧表示・QRを破棄。Staff overrideは同一IDの重複を避け、別IDの指示は正規契約に従って処理。再試行不可のエラーは自動連投しません。フィルターや個々の星の描画をServerへ追加通知しないこと。

## Android担当の受け入れ確認

- [ ] 既存Android実機で床マーカーの追跡・ロスト・再捕捉、実寸、上下・前後の座標、0 cm基準と複数距離での模様重なりを確認。
- [ ] 初回着色が物体と穴の中央から開始し、端末の縦横比・距離を変えてもずれないこと。赤→青で誤って紫に見えないこと、二本指PURPLE、フィルター色が全画面に残ること。
- [ ] 赤の小謎発光が方位条件に反応し、仰角変更では消えないこと。大謎の各Step、正規化、許容幅、鮮度切れ・追跡喪失・SCAN中断、ゲージ進行とスリップ・星の更新を検証。
- [ ] 干渉の見た目をiPad採用版と照合し、実際の端末で通常時／干渉時のFPS、フレーム時間、メモリ、発熱、バッテリーを計測。重さ自体を演出の品質と混同せず、画質と操作不能の境界を記録する。
- [ ] 同定からHUDへの切り替えで投影・星図描画が停止し、HUDは水平かつ画面内。発射時刻、途中復帰、終了後のHUD保持・粒子の減衰、別sessionでの再生を確認。
- [ ] 実Server・Staff Web・参加者スマホ・複数AR端末で、切替、QR期限／再発行／読み取り、接続断／復帰、重複・旧世代、reset、Staff救済を通して確認。作業記録はAndroid側の `docs/experiments/` に残す。

本番座標・謎の答え・credential・QRリンク・個人のローカル絶対パスは、公開リポジトリや動画、スクリーンショット、共有ログへ載せないでください。運営・担当者に必要な値と秘密は承認された連絡手段で共有します。
