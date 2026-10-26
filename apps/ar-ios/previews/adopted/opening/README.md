# 通し1〜5・単一観測シーン

採用原版の比較ビューはそのまま残し、通し確認の冒頭40秒だけを一つのWebGLシーンで連続制御します。通し6以降、`modules/**`、`revised/**`、E26〜28、E37は変更していません。

## 採用方針

Argonの5案から「信号汚染・浄化」を中心に、初回BLUE走査と共通Camera/HUDを採用。干渉時のNONE表記は採りません。初期は光学Filter NONEで模様0。8秒でBLUEを適用した後はBLUEを保持し、操作ロックと信号汚染を独立stateにしています。測量稜線は観測模様とは別です。

`renderer.js`はrevised rendererの専用コピーで、同じ3352三角形mesh・材質・独立投影frame・元PURPLE maskを使います。E01の床下cavity mesh/texture/到達時間計算・測量wire・material revealを移植。最後1.5秒で実observer距離2.0→1.1m、centerY .50→.43へ接近します。8秒以降のscale1.96・中心・距離は維持します。

BLUEは8.0〜9.2秒に走査適用。干渉は3層を消さず、赤い汚染と時間駆動の信号ノイズを重ね、基底信号は最低0.55相当。E14は中心から外へ汚染だけを清掃します。E15は基底発光1を保ち、3層重畳の上へ局所パルスを重ねます。残留干渉の再除去と0.15への減光はありません。最後にHUDのみを消し、40秒では既存通し6と同じneutral shadingへ到達します。

仰角45°固定、元PURPLE基準、A+60/B+120/C0、設置yawの関係と既存maskは維持。Xrayやnoiseは実meshのWebGL描画であり、物質の2D画像貼り付けではありません。2D overlayは共通HUDと実3D座標を射影した測量ガイドだけです。

## 統合API

`scene.js` exports:

- `preserveHostBetweenFixtures = true`
- `durationMs = 40000`、`fixtures = ['E01','E07','E11','E14','E15']`
- `render(host,{timeMs,fixture,seed,reducedMotion,pose})`
- `getState(host)`、`dispose(host)`

各fixtureは8/12/6/4/10秒のlocal timeをglobal offsetへ変換します。playerのentry.durationMsを指定し、通し総尺101650ms/13区間は維持。最初の5entryだけがこのmoduleを共有します。同module/fixture間のselectではhost/WebGLを再生成せず、キャンセルした旧selectは共有hostをdisposeしません。

stateにはglobalTimeMs、opticalFilter、controlsLocked、contaminationと実uniform用contaminationUniform/cleanRadius、baseEmission、effectiveSignalGain、application、pose、layers、peels、sceneIdを含みます。`contamination`/`effectiveSignalGain`は清掃進捗を含む全体指標で、実面の汚染はcontaminationUniformとcleanRadiusから各表面点で評価します。全体指標を個々のfacetの厳密な測光値とは扱いません。host.dataset.openingSceneIdは同じsceneのままです。再生・逆seekは絶対時刻から復元し、module内に自律timerはありません。

## 初回の連続化（v2）の検証

作業記録は`work/adopted-continuity-20261020/`。

- 独自`opening-sol-qa.json`: 0〜39999msで同じcanvas、初期NONE信号0、BLUE保持、干渉中信号下限0.55、全3層保持、逆seek画像完全一致、HTTP/JS error0。
- `protected-and-final-boundary.json`: 保護対象134ファイルSHA不変、通し6以降planの記述完全一致。39999msと40000msの実stage PNGは同じSHA-256 `77bc35b158fe833278f2d82691397e29e85db9198f881209a42a8df0a4d5dc10`。
- 親の独立検証`opening-independent-report.json`は同scene/Filter/信号下限/逆seek/総尺/後半plan不変でPASS。
- 親のbefore→after境界meanAbsRGBは8秒13.29→0.291、20秒13.85→0.031、26秒6.62→0.049、30秒8.32→0、40秒8.92→0。24枚の実画像を比較しerror0。

原E01/E11/E14/E15の単体はcatalogから引き続き比較できます。追加子・Agy・Vertex・Argon呼出しは0。E37ホログラム窓案は後回しで今回未実装。公開は親の担当です。

## 原版の質感を戻す改修（v3）

連続化したカメラ・Filter BLUE・全3層の状態を保持したまま、原版の表現を戻しています。

- E01: 原版の深度先行パスで奥の面のwireを遮蔽し、走査のシアン、マテリアル出現の光、SCANNING/COMPLETEDの文字と既存の床素材を復元。
- E11: 同じライブ3D映像に帯状の変位と赤／シアンの色収差を適用。初撃だけ強め、以後は小さな揺らぎへ減衰。
- E14: 実3D表面の中心から清掃波を広げ、未復旧の面だけに色収差を残す。復旧後の面は直ちに正常描画。画像後処理のalphaは内部マスクであり、最終画面では正常な不透明度に戻す。
- E15: 単純な同心円のパルスを、原版の4節点・3辺を伝う局所的な光と通過後の細い残光に変更。星座全体の答えを先に出さず、39秒までに通常の観測発光へ収束。

`postprocess.js`のFBO/texture/depth bufferはリサイズに追従し、sceneのdisposeで解放。追加の外部ライブラリ・AI呼び出しはありません。仰角45°、元PURPLE mask、通し6以降のplan、原版101依存ファイルは維持しています。

検証記録は親workspaceの`work/adopted-quality-20261020/`。原版／v2／v3の同時刻画像比較、全13区間のブラウザー確認、同scene保持・逆seek完全一致・光学state・原版ハッシュ照合がPASS。30秒と40秒の区間境界は実画像で差分0です。

## 穴の内壁の着色と保持（2026-10-20）

原版E01-v9で内壁描画時に無効化していたCULL_FACEが移植時に残り、内壁が裏面として消えていた。穴の描画時だけ両面描画へ戻し、元の状態に復元する。さらに6500〜8000msの穴のフェードアウトを撤廃し、revised rendererとfinaleの共通鉱物にも同じ穴のgeometry・texture・完了状態を渡す。4250ms以降の着色伝播は原版の到達時間場を維持。

干渉時のポスト処理には内壁をclean metadataで記録し、内壁のalphaを汚染信号と取り違えない。通常描画と同じ95%の色寄与を維持する。WebGL資源は各rendererのdisposeで解放。40秒でのopening→revised切替は実画素一致。採用原版は変更しない。
