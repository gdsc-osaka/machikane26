> 2026-10-23配布注記：以下は初期改修時の記録です。E23の最新仕様は [ゲージ方針](../direction/scan-progress.html) と [再開手順](../../../docs/production/ADOPTED_PREVIEW_RESUME.md) を優先してください。表示進捗の自動復元は廃止済みです。

# E06/E07 3層投影修正とE22/E23

このディレクトリだけが今回の新規・修正対象です。採用原版、OneDrive素材、前PVは変更していません。追加AI呼出しは0です。

## 最新の基準

ユーザー2026-10-20指示で**仰角45°固定、元PURPLE基準維持**へ変更。旧GitHub仰角35/40/50は使いません。PURPLEの元制作方向を相対yaw0とし、GitHub方位差だけを使いA=+60°、B=+120°、C=0°、全仰角45°としています。仰角スライダーと自動仰角揺れは停止しました。

45°固定そのものはユーザー指定の確定条件です。`config.provisional:true`の対象は方位・設置較正だけであり、仰角45°を未確定としていません。

元E07の`lineProfile`、`pointProfile`、`patternStars`は`original-purple-mask.js`にそのまま保持。Cの投影は元の`q=dot(relative,(0,-0.707106781,0.707106781))`、距離1.1m式を基準にし、17星・16辺、紫色(0.68,0.35,0.96)、線/点のprofileと材質は維持。A/Bだけを異なる固定projector frameへ再生成しています。

参照mainは`7de6404ae752623856ef38177ed03e12d62f1831`。正確なGitHub URLとユーザー上書きは`config.json`へ記録。E26〜28の採用原版45°fixtureへの接続は「同定解析ビューへの表示切替」であり、この観測解を変更する意味ではありません。

## 座標と設置角

Renderer Z-up。marker +X→renderer +X、marker +Z→renderer −Y、marker +Y→renderer +Z。yaw0のeyeは−Y側。各層のright/up/forwardは物質座標に固定します。表面点pを各frameへdot投影し、`uv=(dot(relative,right),dot(relative,up))*d/(d-dot(relative,forward))`で評価。

距離補正ONではprojector yaw/elevationを固定したままdだけを観測距離へ追随。observer yawへprojectorを回しません。観測カメラは実MVP・eyeを毎フレーム更新します。

`placementYaw`は物質全体の設置調整。初期参考値−60°。API yawはこの初期設置に対する相対入力で、object-local observer yawは `yaw + 初期placementYaw − 現在placementYaw`。同じ観測方位に対して物質を回すのと等価です。初期設置ではA60/B120/C0のpresetがそのまま結像します。設置調整は新しいゲーム正解を決めるものではありません。

## 組み込みAPI

`E06.js`, `E07.js`, `E22.js`, `E23.js`は共通で`durationMs`, `loopHoldMs`, `fixtures`, `render(host,{timeMs,fixture,seed,reducedMotion,pose})`, `getState(host)`, `dispose(host)`をexportします。`pose:{yaw,elevation,distance,placementYaw}`に対応。elevationは最新指示により常に45へ固定。getState.poseにはplacementYawも含みます。自律再生はmodule内部にありません。

| module | 尺 | fixtures |
|---|---:|---|
| E06 | 12000ms | E06-A/B/C、E06-A-aligned/B-aligned/C-aligned |
| E07 | 12000ms | E07-all/A/B/C、E07-overview、E07-approach-A |
| E22 | 4500ms | peel-A、peel-B、peel-A-final、peel-B-final |
| E23 | 7000ms | step1-slip、step2-slip、step1-stable、step2-stable |

E22 AはA剥離後B+C、BはA消滅を最初から保持しB剥離後C。線/弧の消失frontと同じ位置・時刻から実mesh表面の離散光点が短寿命で離れます。紙吹雪・線雨ではありません。seed固定で決定的、終端particleCount=0。

E23 step1は確定Step1/35%を維持しB+C、step2は確定Step2/65%を維持しC。警告中の表示値だけ最大4低下し、終端で確定値へ戻ります。ゲームのStep・確定進捗を巻き戻しません。

接続用overviewは全3層・BLUEでyaw0→60→0、approach-Aは全3層・BLUEでyaw0→60。E23 slipはstep1でA60→B120、step2でB120→C0へ滑らかに移り、途中でBLUE→RED/RED→PURPLEへ切り替えます。stable fixtureは対象方向に固定。表示のスリップ復元中も警告を残し「受信を復元中」と示します。確定層は変わりません。

物質framingはscale1.96/centerY.43へ統一し、E22粒子のMVPも同一です。4:3/iPadと16:9各3方向のalpha外接範囲でクリップなしを確認（`qa/aspect-report.json`）。Cのマスクはこのframing調整で変更していません。

低レベル`renderer.js`: `createRenderer(host)`→`draw({yaw,elevation,distance,placementYaw,filter,layers,peels,compensateDistance,emission})`、`getState()`、`dispose()`。`validateCrossViews(d)`、`validateOriginalPurple()`もexport。

## 単体確認と検証

`/revised/index.html?effect=E06`または`E07`。ドラッグ/方位slider/Filter/層分離/設置角/距離補正を操作できます。`?embed=1`は確認UIを隠します。

`qa/report.json`はA/B/C各層×3観測方向×0.8/1.1/1.5mの実mesh ray交点再投影。指定方向の対角RMSは約1e-16m、別方向は約0.08〜0.16m。Cは全10,056頂点で元q式との最大座標差5.43e-11m（.707106781の丸め差）を確認。元CマスクGLSLは逐語コピーです。

`qa/effect-report.json`は全20fixturesの前後seek再現、E22終端+10秒の粒子0、E23確定Step/進捗保持、pose overrideを検証。HTTP/JSエラー0。3×3画像とE22/E23代表PNGもqa/に保存。旧35/40/50°時の結果はこの最新検証へ置き換えました。

これは制作プレビュー。実機AR、RealityKit、会場の床・カード、iPad性能の確認ではありません。
