# Unity録画レビュー後の補修

Status: Review

## 観察と変更

- 録画のゲーム接続はHELLO / STATE_SYNCまで成功。管理接続のclose 1008は別ソケットの認証・登録設定の確認が必要で、Editorだけのエラーとは断定しない。認証仕様は変更しない。
- Staffの強制Nextと実Server通信が同時に有効で、ローカルだけ進めた状態からの通知が `INVALID_STATE` になっていた。Next / Resetで両ソケットを切断するオフライン演出確認モードを追加。以後のローカル完了通知は送らない。表示は `PRESENTATION PREVIEW / OFFLINE`。Syncまたは明示接続で通常通信へ戻し、ServerのSTATE_SYNCを正本として復元する。通常のスキャンではこのモードにならない。
- `SampleScene.unity` の試験用TestFinalePresenter 2組、参照先スクリプトGUIDが存在しない旧DeviceControlClientを除去。19 GameObject・63 serialized blockを取り除き、有効な管理クライアント1個を残した。ライフサイクル試験の生成物はDontSaveの親配下に置き、finallyで破棄する。
- 全画面衛星と矩形ビームになっていた停止波は、iOS採用版の同梱HTML・JS・PNG計17ファイルを使うHUDへ接続した。元は `../../../ar-ios/MachikaneAR.swiftpm/Sources/StopWaveHUD/`、収録先は `../../Assets/StreamingAssets/StopWaveHUD/`。

## 停止波HUDの動作

Androidでは `AdoptedStopWaveHud.cs` とAndroid専用Javaプラグインが透明・タッチ透過のWebViewを重ねる。HUD内で衛星・充填・ビーム・終端を描画し、右側コンパスを維持する。ネットワークと外部遷移は禁止し、同梱ファイルだけを読む。

既存ServerのstartedAt / endsAtからelapsedとdurationをJSへ渡す。Issue #59の時刻同期方式は変更しない。終端は一度だけ通知し、残光粒子はJS側で3秒かけて減衰、その後も最終HUDを保持する。Staff操作中はWebViewを隠す。読み込み・スクリプトエラー時はUnity版へフォールバックする。Unity版は枠内へクリップし、白芯の縦stretchとsizeDelta加算を修正、ガウス断面のビームにする。ただし採用版と同じ描画ではない。

Editorでは `Assets → MachikaneAR → Open Adopted Stop Wave Preview` でブラウザーを開く。loopbackで同梱アセットと演出時刻のみを配信し、ゲームServerへ通信しない。**Unity Gameビュー内はフォールバックで、採用版を確認する画面は別ブラウザー**。

JavaソースはAndroidのみ有効なPluginImporterを設定する（[Unity公式](https://docs.unity3d.com/cn/6000.0/Manual/AndroidJavaSourcePlugins.html)）。JNIから呼ぶC#メソッドはPreserve属性で保護する。

## 実施した検証

- `tests/network/run.ps1`: 実際のクライアントとGamePhaseManagerを使う38項目、外部通信なし。ローカル確認時に両通信が止まり、完了通知を送らないことを含む。
- `tests/visual/run.ps1`: 実際のUnknownSubstancePresenterと採用HUDブリッジを使う15項目、Unity境界はスタブ。Android条件付きC#経路もコンパイルするが、実JNI・Javaの確認ではない。シーク・Server指定duration・終端の重複抑止・非表示化を含む。
- シーン内部fileID参照整合、試験ルート不在、有効な管理クライアント1個を確認。
- HUD17ファイルのSHA-256がiOS版と一致、JS4ファイルの構文確認。
- loopbackブラウザーで充填・衛星、発射中の多層ビーム・衝撃波を目視確認、ブラウザーエラーログ0件。Android WebView実機確認ではない。

## 未検証・受入手順

この作業PCにはUnity Editor・Android SDKがなく、**Unity全体のコンパイル、JavaのAndroidビルド、Android実機確認は未実施**。回帰テストはこれらを代替しない。

1. PRブランチを更新しUnityでSampleSceneを開く。Missing ScriptやTestFinalePresenterが残っていないことを確認する。
2. PlayしてStaff Nextでオフライン確認へ入り、状態表示を確認する。Editorメニューから採用HUDブラウザーを開き、停止波まで進める。
3. Androidへビルドし、AR背景上のHUD・タッチ透過・Staff操作・向き変更・ホーム復帰を確認する。
4. 終了後、残光が減り最終画面が保持されることを確認する。
5. 許可された独立試験sessionで通常通信へ戻し、STATE_SYNCと途中シークを確認する。FINISHEDの共有sessionを初期化しない。
6. 管理接続1008が残る場合はclientId・slot・認証情報の登録を確認する。秘密情報はログやPRへ出さない。

Server・共通Protocol・CIは変更していない。
