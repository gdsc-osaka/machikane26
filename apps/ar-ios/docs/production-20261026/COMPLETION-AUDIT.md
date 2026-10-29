# 完了条件の照合 — r6

r6の位置固定・ライフサイクル・参加者UI修正は [TRACKING-R6.md](TRACKING-R6.md)。画像／World Anchor喪失・遅延起動の回帰試験を追加した。採用版動画との演出一致と実機の位置安定性は別の未完了項目であり、下表の素材移植やビルド成功をその合格と扱わない。

結論：実装・単体/ビルド・配布候補の段階は検証済み。本番統合の**実iPad＋公開Serverでの通し合格は未証明**。Goalは未達成のまま。

| 依頼の項目 | 現在の根拠 | 未証明・不足 |
|---|---|---|
| main/未マージPRの照合 | INPUTS.json、CONTRACT-AUDIT.md、main6e096d3、PR29/33/34/26の参照SHA。Server/共通Schemaを変更していない | 各機能の公開Server版 |
| 90/135/210°・全45°へ投影とSCANを統一 | FinalPuzzleConfig、Metalの固定フレーム、実メッシュの投影数値、距離3点と境界の画像、Foundation境界/折返し試験 | 実iPadでの結像/遮蔽/距離補正・視認性 |
| 赤/青/黄/緑・OFF・紫、SCAN時だけ判定 | OpticalInjector/OpticalSelection/ProductionScanGate、全16組合せと時刻/鮮度/重複の単体試験、ブラウザー2点入力 | UIKitの実指・端末持ち姿勢での操作 |
| 最新指定の形成→接近→視点通過で適用、非常設UI | ResonanceInjectorView、ProductionContentView、ブラウザー動画、Argon3〜6回目の選定記録、粒子による面形成/領域ごとの新模様と画面色/色跳びの画素比較 | 実写カメラ＋RealityKit上での光学色と接近感 |
| 新床画像と基準軸 | floor_production.png、productionFloorだけを登録、印刷実幅・地点・設置Yawを端末設定。未入力では準備完了にしない | 印刷実寸と設置軸の実測、会場での追跡。ピクセルから決めていない |
| 採用鉱石・穴の着色・17星・剥離・同定・E37 | 元メッシュ/マスクSHA一致、Nativeメッシュ/Metal/粒子/実AR投影ラベル、同梱E37。較正十字は通常描画から除外。iOSビルド合格 | Metal UV精度・WKWebView・fps/温度/反復安定性 |
| 実通信のHELLO/STATE_SYNC・復旧 | 元POCの移植コード、旧POCの実機合格範囲、322項目、署名なし本体ビルド | 新本体を載せた端末での公開Server往復 |
| 除去完了と大謎完了の一度送信 | 表示側コールバック＋世代/割当/可視/前景のガード、pending request相関。Step1/2送信なし | 実描画完了と公開Server受理の一連の証拠 |
| 再接続・reset・救済・QR | POC＋追加退行試験。新規Staff IDは受理、重複同IDは再適用しない。QR再発行は同版でも新issue IDで置換 | 公開済みの契約組合せで実通し |
| 停止波の待機・途中復帰・非再演 | 絶対時刻clock、準備状態の表示、ローカルE37 file://試験、終了後非表示、iOS素材同梱 | 実Serverの停止波処理と端末時刻/描画の結合 |
| 座標値を受理前に出さない | Serverフラグによる表示制御、Mock座標を使わない構成、元POC結果相関試験 | 正本の本番RA/DEC値と実機表示 |
| Argon5案→採用→再評価を2回以上 | Agy Argonの6回分の結果・画像とARGON-REVIEWS.md | 実機を見た演出の最終承認 |
| OneDrive外・既存物保護・CI制約 | 専用2チェックアウト/ブランチ、全体PR35と個人PR8、全体CI無変更、個人既存CI再利用、版別のOneDrive配布 | OneDriveクラウド同期状態は別途未確認 |
| SwiftPM/ZIP/設定/参照SHA/手順/証拠 | 配布のMANIFEST、START-HERE、READMEs、検証済みGit treeと全ファイル/ZIP SHA照合 | 実機試験票に記録する機種/OS/Playgrounds/試験日時/部署のServer版 |

## r2で閉じた追加監査事項

1. SCANは描画用の古いnowではなく、ボタン押下の実時刻で観測鮮度を判定する。UI tick後の新しいAR観測値を未来と誤認しない。
2. 剥離の途中でFINAL_TRANSMISSION/FINISHED、再ロック、切断となったら旧完了を送らない。実測角度を途中で再判定して勝手に次Stepへ進める処理はない。
3. 旧本体由来の黄色い較正十字を通常参加者画面から外した。
4. 生成設定の古いprovisional/purpleProjectorPreservedフラグを実際の本番投影に合わせた。形・幾何・正解方向は変えていない。

残る実機・運用項目は [DEVICE-CHECKLIST.md](DEVICE-CHECKLIST.md)。テストの緑やZIP照合をこれらの合格へ読み替えない。新しい証拠やユーザーの見た目フィードバックがない限り、不要な改変・追加Argon呼び出しで実機待ちを埋めない。

## r5の配布互換性修正

実iPadからMetalソース非対応の失敗報告を受けたため、r4のXcode検証をiPad起動合格とは扱わない。r5は生のMetalソースを外し、事前コンパイル済みiOSライブラリへ変更した。495項目・Xcode本体ビルド・ZIP64ファイル照合を確認。iPadでの再インポートとランタイム描画は再試験待ち。
