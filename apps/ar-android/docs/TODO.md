# AR Android 実装計画・残存タスクリスト (TODO)

Status: Active (2026-10-31 更新)

## 別PCへの引き継ぎ（2026-10-31）

- [x] Unity・Android・MCP・接続設定のセットアップ手順を [desktop-setup.md](desktop-setup.md) に記録した。
- [ ] 別PCで手順に従って初回インポート、Unity MCP 接続、Android ビルドを確認する。

## Unity Editor のマーカー表示（2026-10-31）

- [x] 再生中のスクリプト再読み込み後に XR Simulation の画像追跡が停止していたことを確認。分離した Unity では再起動後に仮想マーカーを認識し、未知物質の生成とカメラ描画を確認した。
- [x] 元の Unity Editor では単なる再生の停止・再開後もカメラ入力が未接続だった。停止中にスクリプトを再読み込みしてから再生し、仮想マーカーの追跡と未知物質の通常表示を確認した。
- [x] 静止したマーカーに変更通知が来ないだけで未知物質が消える問題を修正。AR Foundationの追跡状態と削除通知で表示・非表示を切り替える。Editorで静止時の継続表示と、削除・再検出時の切り替えを確認した。
- [ ] Android 実機でマーカー認識と未知物質の表示を確認する。

## iOS採用版との演出差分（2026-10-31）

- [x] 干渉を画面UIでの再取得からURPのカメラ描画パスへ移し、上下の異なる検証画像で上下反転しないことを確認。
- [x] フィルターの開閉式円形ノード、光供給、膜形成・拡大、放射状ティント、および本番画面に近い角度表示・下部操作・通知・接続設定を実装。幅の狭い画面では進捗を操作列の上に配置する。SCANは専用ボタンで実行する。
- [x] Editorの停止波プレビューをiOS採用JSから生成した映像に変更し、宇宙船とビームの再生をUnity Gameビューで確認した。映像はEditor専用でAndroid APKには含めない。
- [x] 縦長Gameビューで角度表示、フィルターレール、進捗とSCAN、設定画面を確認。実Presenterを使うローカル描画fixtureは34項目を通過した。
- [x] 未知物質の三層模様・ケンタウルス座の座標と辺、発光・干渉・共鳴・同定をiOS採用シェーダーから移植。初回の走査表示と空洞の着色、床の遮蔽と境界線を追加。
- [x] 剥離粒子をランダム球面放出からiOSと同じ距離別の線上サンプルへ変更。フィルター膜直下の表示と画面減法混色を接続。
- [x] スキャン演出は0.45秒待機後に2.8秒で進行し、追跡中に次の目標角度から外れた場合のみ進捗表示をスリップさせる。初回表示・剥離中の連続スキャンを防止。
- [x] 停止波後にUnityだけで追加していた結晶の白色化を除去し、iOSと同じ星図終了状態へ変更。
- [x] 分離Unityプロジェクトでシェーダーをコンパイルし、フィルターの有無と初回表示途中の描画差、剥離粒子と既存ライフサイクルを検証。これはAndroid実機のGPU検証ではない。
- [ ] 実機のiOS版とAndroid版を同じ段階・角度で見比べ、画面UI・星図の同定表示・粒子・フィルター色を調整する。画面サイズや端末GPUによる見え方は未確認。
- [ ] iOSは剥離アニメーション完了後に進行を確定し、途中の追跡喪失時に取り消す。Androidは現在SCAN成功時に進行を確定するため、この通信・中断タイミングを別途整合させる。
- [ ] 停止波はAndroidで採用JSをWebView表示する経路の実機検証が必要。Editorの映像はiOSと同じJSから生成するが、解像度と圧縮の差がある。

## 通信設定・投影距離の修正

- [x] 起動時に古いセッションや仮セッションへゲーム接続せず、管理接続の割当を待つ。登録済み端末のID・トークンをゲーム接続にも使う。
- [x] 固定のテストセッションと旧サーバーURLの既定値を除去。設定画面ではSession IDを空欄にして管理接続へ戻れる。
- [x] 観測孔マーカーからの距離を未知物質の投影に反映。iOSと同じ0.5〜2.5mに制限し、追跡喪失中は直前の値を保持する。
- [x] Unity Editorの分離シーンで既存ライフサイクルと距離の伝達・追跡喪失中の保持を確認。ローカルWebSocketで管理認証から割当、ゲーム認証、状態同期、CONNECTED報告まで確認。
- [x] 通信fixture 48項目と投影Presenter fixture 23項目を確認。
- [ ] 独立した試験sessionで端末登録、管理認証、割当、ゲーム側HELLO・STATE_SYNC、QRとCONNECTED/READYを確認する。
- [ ] Android実機で0.8m・1.1m・1.5m付近の結像、追跡喪失・復帰、シェーダー描画と負荷を確認する。

## 録画レビュー後の優先確認

- [x] 保存シーンの試験オブジェクトと旧スクリプト参照を除去、試験生成物の保存を防止。
- [x] Staff Next / ResetをServer通信から分離するオフライン演出確認モードを実装。
- [x] Android停止波をiOSと同一の同梱JS・画像HUDへ接続。Editorブラウザープレビューを追加。
- [ ] Unity全体とAndroid Javaプラグインのビルド、実機でHUD・タッチ透過・復帰・終了後の残光を確認。
- [ ] 独立試験sessionで通常通信への復帰と途中シークを確認。管理接続1008が残る場合は端末登録・認証設定を確認。

詳細は [録画レビュー後の補修記録](experiments/2026-10-31-unity-recording-follow-up.md)。以下の過去の完了表記は実機での描画一致を保証しない。

本ドキュメントは、Unity（AR Foundation + ARCore）製 Android AR クライアントの実装を完璧に完了させるための**全残存タスクリストおよび実装計画**です。

---

## 運用ルール（重要）

1. **進捗に応じた動的更新**:
   - **実装が完了したタスク**: 本ドキュメントの計画一覧から**削除**（または完了セクションへ移動・削除）します。
   - **新たな課題・要件が発生した場合**: 適切なフェーズに新規タスクとして**追記**します。
   - 常に「今何が残っているか」が一目でわかる最新状態を維持してください。
2. **コミット単位**:
   - 各タスクは Git コミットの基本単位となるよう、細かすぎず粗すぎない機能単位に分割しています。
   - タスクが完了した段階で動作確認・テストを行い、**日本語のコミットメッセージ**でコミットしてください。
3. **エディタでの検証環境について**:
   - AR Foundation 標準の **XR Simulation**（`DefaultSimulationEnvironment` 等の仮想部屋環境に配置された床マーカー）により、エディタ上でも本番と同一のトラッキング動作を検証可能です。独自モックは作成せず、XR Simulation を活用して検証を行います。

---

## 直近の追加対応・本番品質改善進捗

- [x] **演出移植の上書き・映像入力・終端状態の補修（2026-10-31）**
  - Step 3点火中にmode 4で上書きしていた処理、共鳴と剥離の共有時計競合、65%での早期点火を修正。ゲージと点火を2.8秒に揃えた。
  - 小謎の発光を面全体ではなく3層模様へ集中。星の点灯には短い回折フレアを加えた。画面展開の起点はRenderer bounds中心とした。
  - iOS採用シェーダーの床0cm基準で物体中心へ向け直すproject_uvをUnity座標へ移植。方位角・星座形状は変更していない。
  - 干渉の入力を白いRawImageテクスチャからURPのARカメラ＋不透明物体の映像へ変更。カメラのOpaque Textureを有効化する。
  - 同定→HUDの0.32秒フェードをシェーダーまで反映し、終了後は星図の評価を停止。新セッションで旧コルーチンが発光を戻さないようにした。
  - 停止波完了後はHUDの最終テレメトリを保持し、セッションリセットで閉じる。衛星は再出現させず、浄化粒子は放出終了後に寿命で減らす。
  - 実Presenterによるローカルfixture10項目、通信fixture35項目を確認。Unity用の既存ライフサイクルテストは最終HUD保持の期待値へ更新し、その後の通信設定・投影距離の修正でEditor上でも実行した。
- [ ] **演出移植の実機・GPU確認**
  - AndroidでURPシェーダーのコンパイル、カメラ映像の干渉、RED 210°の輝度、65〜100%の点火、床基準の投影一致、HUD最終画面保持を確認する。
  - Androidは採用JSをWebViewで表示する経路を備えるが、実機では未確認。Editorでは同じJSから生成した映像を再生する。


- [x] **再レビュー後の通信復旧経路の補修（2026-10-31）**
  - 接続ごとの世代を付け、旧ソケットの受信・終了処理・キュー済みコールバックが新接続を変更しないようにした。
  - 同じsession/teamの復帰ではフィルター、途中Step、未受理通知を保持。初回STATE_SYNCとの照合後にのみ通知を再送し、干渉除去・大謎完了の双方で同じrequestIdを維持する。
  - 送信中の重複を抑止し、10秒の応答期限後に同じIDで再試行。非retryable ERRORは該当通知を解除し、大謎を手動再試行可能にする。
  - ゲーム接続の通信断は2〜30秒のbackoffで復旧。明示切断・認証拒否では自動再接続しない。
  - 管理接続のCONNECTEDは認証・状態同期後に報告し、再認証時にも同期し直す。手動設定の起動時優先順位とゲームURLの保存キーを揃えた。
  - `tests/network/run.ps1` により実際の通信2クライアント・GamePhaseManager・DTO・ArGameStateをコンパイルし、35項目をローカルfixtureで確認。fixture無効時の通信コードのコンパイルも確認。Unity/UIの境界のみスタブで、ARトラッキングの代替シミュレーターではない。
- [ ] **上記補修のUnity全体ビルド・Android実機確認**
  - 初回設定→割当→QR読取、セッション切替、35/65%での切断復帰、100%通知中の切断、認証拒否・明示切断を確認する。
  - 今回のローカルfixtureではUnityライフサイクル、描画、Android OS復帰、実Serverとの往復は未検証。共有試験sessionは初期化しない。


- [x] **コードレビューおよび先行実装 `ar-ios` 仕様整合性修正の完全完了** (完了日: 2026-10-31)
  - **1. `GameServerProtocol.cs` の `stateVersion` デシリアライズ欠落解消**:
    - `BaseMessage` の `stateVersion` から `[NonSerialized]` を削除し、送信時のみ除外する `ShouldSerializestateVersion()` を定義。サーバーからの `stateVersion` を確実に読み取り、古いメッセージの巻き戻し破棄機構を完全復旧。
  - **2. `DeviceControlClient.cs` のスレッドセーフティ違反解消・切替時QR破棄・再接続時CONNECTED再報告**:
    - `ReceiveLoopAsync` からのメッセージ処理を `ConcurrentQueue<Action>` / `Update` 経由でメインスレッドにディスパッチするスレッド安全構造へ改修。
    - 新規割当時（`OnSessionAssignmentReceived`）に `qrModal.HideQR()` を呼び出し、古いセッションの参加QRを確実に破棄。
    - ゲームソケット切断時に `reportedConnected = false` にリセットし、再接続・再同期時の初回 `STATE_SYNC` で再度 `CONNECTED` を報告（`ar-ios` 整合）。
  - **3. `GameServerClient.cs` の `TEAM_RESET` 受信処理および `INTERFERENCE_REMOVAL_PRESENTED` 再送リコンサイル**:
    - 自チーム宛 `TEAM_RESET` 受信時にローカル進行状態・QR・保留通知・`lastStateVersion` をリセットし `STATE_SYNC_REQUESTED` を送信。
    - `pendingInterferenceRemovalNotice` を新設し、通信瞬断等による未送信ノイズ除去完了通知を再接続後の `STATE_SYNC` 受信時にリコンサイル自動再送。
  - **4. `UnknownSubstancePresenter.cs` および `BlackBismuth.shader` の演出タイムライン整合**:
    - 干渉解除直後の共鳴パルス演出（`_OfflineMode = 3`, 6.5s タイムライン）を実装。
    - 中謎解除時の干渉除去アニメーション呼び出し（`PlayNoiseRemovalAnimation`、`_OfflineMode = 2`）を `ApplyState` に接続。
    - 小謎（Step 1 未着手）RED フィルター×方位角 210° 観測時の赤強発光（`_HotGlow` / `_SmallPuzzleGlow`）の時定数平滑化制御を実装し、`GameManagerScript` からリアルタイム観測角を毎フレーム連携。
    - 大謎 Step 3 剥離スキャン中のケンタウルス座星図伝播・内部光散乱イグニッション演出（`_OfflineMode = 6`、`_EffectTime`、2.8s）および同定完了発光（`_OfflineMode = 4`）を実装。
  - **5. `FinaleResultPresenter.cs`, `StopWavePresenter.cs`, `GameManagerScript.cs` の座標動的表示と永続化**:
    - `FinaleResultPresenter.cs` と `StopWavePresenter.cs` のハードコードされた旧座標（`RA 214.80°, DEC -43.20°`）を解消し、`RevealedCoordinates`（本番正解座標 `RA 217°, DEC -62°`）に動的バインド。
    - `GameManagerScript.cs` に `SetConfiguredCoordinates(int ra, int dec)` を新設し、`PlayerPrefs`（`production.coordinates.ra`, `dec`）によるオペレーター設定値の永続化に対応。
  - **6. `UIManager.cs` のマーカー名称適正化**:
    - 旧プロトタイプ時代の `"Earth marker"` / `"TRACKED (Earth)"` を本番仕様の `"Floor marker"` / `"TRACKED (Floor)"` に修正。

- [x] **PR #64 再レビュー指摘（全5件）の完全対応と堅牢化** (完了日: 2026-10-31)
  - **1. [P1] 設定保存後の通常接続完了状態での確実な再接続保証 (`GamePhaseManager.cs`, `GameServerClient.cs`)**:
    - `GameServerClient.cs` に `ReconnectWithSettingsAsync()` を新設。ソケット状態が `Authenticated` や `Connected` であっても、既存ソケットを切断・リセットした上で、更新された全接続情報（URL, Client ID, Token, Session ID, Team ID）を用いて完全な新規ハンドシェイク・再接続を実行。
    - `GamePhaseManager.cs` の `ApplyManualSettings()` から `ReconnectWithSettingsAsync()` を呼び出すよう改修し、設定モーダル保存後の再接続漏れを解消。
  - **2. [P1] 設定UIからの管理接続自動導出・設定反映およびゲーム接続との設定一致 (`ConnectionSettingsModal.cs`, `DeviceControlClient.cs`, `SampleScene.unity`)**:
    - `DeviceControlClient.cs` に `BuildManagementUrl()` 静的メソッドを新設。入力されたベースURLやゲームURL（クエリ付きを含む）から、管理接続エンドポイント（`/ws/device-control`）を正規導出。未設定時にもゲーム設定（`gameServer.serverUrl` / `gpm.ServerBaseUrl`）からフォールバック導出。
    - `ConnectionSettingsModal.cs` に `DeviceControlClient` の参照と連携を追加し、モーダル保存時に `deviceControlClient.Configure()` を実行して管理接続とゲーム接続の URL・Client ID・Team・Token を常に完全同期。
    - `SampleScene.unity` 内の `DeviceControlClient` インスペクタ既定値（固定の内部URL・端末ID）を空文字にクリーンアップし、`ConnectionSettingsModal` の `deviceControlClient` 参照をバインド。
  - **3. [P1] 大謎完了通知の未受理保留・自動再送・サーバー拒否時復旧機構 (`GameServerClient.cs`, `GameManagerScript.cs`, `GamePhaseManager.cs`)**:
    - `GameServerClient.cs` に `PendingNotice` 機構を実装。`SendFinalPuzzleCompletedAsync()` 実行時に未接続・送信例外が発生した場合でも未受理通知（同一 `requestId`）を保持し、再接続完了時（`CLIENT_HELLO_RESULT`）や大謎解禁同期時（`STATE_SYNC`）に `FlushPendingNoticesAsync()` で同一 `requestId` による自動再送を実行。
    - `GameManagerScript.cs` において、Step 3 達成済みかつ座標未解禁（サーバー未承認）の状態で再スキャンが試行された場合に完了通知を再送トリガーする復旧パスを追加。
    - サーバーから拒否（`FINAL_PUZZLE_COMPLETED_RESULT accepted: false`）された場合は、`OnFinalPuzzleCompletionRejected()` で送信ロックフラグを解除し、再スキャンによる再試行を可能に改善。
  - **4. [P1] 同一セッション・チーム再接続時の途中進捗初期化防止・維持 (`GamePhaseManager.cs`, `DeviceControlClient.cs`)**:
    - `GamePhaseManager.cs` の `OnClientHelloResult()` において、復帰先のセッションIDおよびチームIDが現在のゲームセッションと同一である場合は `ResetForNewSession()` を呼ばず、手元の途中進捗（Step 1/2）を保持したまま `SendStateSyncRequestedAsync()` を送出して同期するよう改修。
    - `DeviceControlClient.cs` の `OnSessionAssignmentReceived()` において、同一世代・同一セッション割当の重複受信時、および既にゲーム接続済みの同一セッションへの割当時は、無用なゲーム切断・リセットを回避して接続を維持し、管理接続へ `CONNECTED` 報告を行うガードを追加。
  - **5. [P2] 管理接続での Server Close 受信時における自動再接続確実化 (`DeviceControlClient.cs`)**:
    - `ReceiveLoopAsync()` において、サーバーからの Close フレーム受信時に即時 `return;` していたため `ScheduleReconnect()` が呼ばれなかった問題を改修。`break;` でループを抜けて共通クリーンアップおよび指数バックオフ自動再接続へ合流。
    - 認証拒否（CloseCode: 4000番台 / PolicyViolation、`CLIENT_HELLO_RESULT accepted: false`）時のみ `autoReconnect = false` に設定して不要な再接続ループを防止。
  - **GameLifecycleSimulationTest.cs**:
    - テストケース 23 を新設。正規管理URL導出、Step 3 未承認状態での再スキャン完了通知再送、サーバー拒否時ロック解除復旧、同一セッション割当時の進捗保護を自動検証し、全23ケース 100% PASS を達成。


- [x] **停止波演出完了後およびセッションリセット時における宇宙船オブジェクト・オーバーレイ残留不具合の完全解消** (完了日: 2026-10-30)
  - **StopWavePresenter.cs**:
    - `OnStopWaveCompleted()` において、ビーム発射後のカメラ追従により画面外（左後方）へ退出した宇宙船群（中央旗艦 `centralFlagship`、6基の衛星サブポッド `subPods`、チャージリング `ringStageContainer`）が画面中央に再出現して居座る不具合を解消。演出完了時にこれらを明示的に `SetActive(false)` し、HUD全体も速やかに非アクティブ化して次フェーズ（`Finished` / リザルト画面）へ画面を譲る構造に改善。
    - `ResetVisuals()` を強化し、アクティブなコルーチンの停止、全ビジュアル（宇宙船群、スリット、レーザー、ビーム、リング、テレメトリテキスト等）の完全初期化を保証。
    - `GameManagerScript` の `SessionReset` イベントおよび `StateChanged` イベントを購読し、セッションリセット時や他フェーズ遷移時に停止波演出が残留せず即座にクリーンアップされるよう連携。
  - **GameManagerScript.cs**:
    - `stopWavePresenter` 参照をキャッシュ・保持し、`ResetForNewSession()` および `ApplyState()` において、セッション変更・リセット時に `stopWavePresenter?.ResetVisuals()` および `finaleResultPresenter?.ResetVisuals()` を確実に呼ぶ多層防御を構築。
  - **FinaleResultPresenter.cs**:
    - `SessionReset` および `StateChanged` イベントを購読し、セッションリセット時やクリアフェーズ以外への移行時にリザルト画面を確実に初期化・閉じるよう改修。
  - **ButtonGamePhaseManager.cs**:
    - スタッフ緊急操作メニューの `[リセット]` ボタン実行時およびクリア時のリセットにおいて、固定文字列 `"test-session"` ではなく、一意なセッションID（UUID）を自動生成して渡すように改善。サーバー側の旧セッション完了状態の引きずり（キャッシュ・STATE_SYNC）を完全防止。
  - **Shaders / Materials**:
    - `Assets/Shaders/BlackBismuth.shader` および `Assets/UnknownSubstance/BlackBismuth.mat` 内のプロパティ名 `_ProjectorDistance` が Unity 組み込みの予約名 `unity_ProjectorDistance` と内部マッピングで衝突して発生していたエディタエラーを、`_SubstanceProjectorDistance` にリネームして根本解決。
  - **GameLifecycleSimulationTest.cs**:
    - テストケース 22 を新設。停止波演出の起動から完了（`CompleteStopWave`）による宇宙船コンテナ・サブポッドの非アクティブ化、およびセッションリセットによる一意なSessionId割当・全演出オブジェクト消去を自動検証し、全22ケース 100% PASS を達成。

- [x] **スタッフメニュー内「端末設定」ボタン（ConnectionSettingsModal）のUI完全実装・バインドおよび安全初期化** (完了日: 2026-10-30)
  - **AdoptedUISetup.cs**:
    - 空の GameObject（暗背景 Image のみ）だった `ConnectionSettingsModal` に対し、SF HUD テーマのダイアログカード（`SettingsCard`）および全 UI コンポーネント（Session ID 入力欄・新規セッション生成ボタン、Client ID 入力欄、Team A/B/C/D 選択ボタン 4基・選択表示ラベル、Server WS URL 入力欄、Device Token 入力欄、設定保存＆再接続ボタン、右上および下部閉じるボタン 2基、ステータスメッセージ表示）を動的に完全生成・バインドするよう実装。
    - `showOnStartupIfUnconfigured = false` に設定し、プレイ中に勝手にモーダルが出現して進行を邪魔しないよう適正化。
  - **ConnectionSettingsModal.cs**:
    - 初期非アクティブ状態から `Show()` が外部呼び出しされた場合でも、ボタンリスナー（閉じる、保存、Team選択、新規セッション）が確実にバインドされるよう `Show()` 冒頭で `BindButtons()` を呼ぶ安全構造に改善。
  - **ButtonGamePhaseManager.cs**:
    - `OnConnectionSettingsClicked()` において、非アクティブ状態のモーダルも確実に検索できるよう `FindObjectsInactive.Include` オプションを指定し、クリック時のデバッグログを追加。
  - **StaffModeEditorMenu.cs**:
    - Unity エディタメニューバー `MachikaneAR > Open Connection Settings Modal` を追加し、エディタ上からワンクリックで接続設定モーダルの開閉をテスト・検証可能に。
- [x] **シェーダープロパティ予約名衝突エラー（unity_ProjectorDistance）の完全根絶** (完了日: 2026-10-30)
  - `Assets/Shaders/BlackBismuth.shader` および `Assets/UnknownSubstance/BlackBismuth.mat` 内のプロパティ名 `unity_ProjectorDistance` を `_ProjectorDistance` に変更し、Unity Editor へのマテリアル・シェーダー Reimport を実施。
  - プロジェクト全体の全アセット・パッケージ・プロジェクト設定から `unity_` 接頭辞のカスタム定義が存在しないことを徹底確認し、PlayMode 実行時の Assert/Error が完全に 0 件となったことを実証。
- [x] **スタッフ緊急操作モードの有効化確実化（隠し7回タップフィードバック・エディタメニュー・ショートカット・Raycast透過改善）** (完了日: 2026-10-30)
  - **ButtonGamePhaseManager.cs**:
    - 隠しタップ（画面左上 35% x 12% 領域）の受付時に、1回目のタップから画面トースト（「スタッフモード起動まで あと 6 回タップ」等）およびコンソールログ（`[StaffMode] 隠しタップ検出: n / 7`）を出力するように改修。タップが認識されているかを即座に目視可能に。
    - `Start()` において `secretTapAreaButton` が null の場合の自動探索・フォールバックバインドを実装。
    - `CanvasRenderer.cullTransparentMesh = false` および `SetAsLastSibling()` を保証し、透明領域でも Raycast 判定がカリングされず最前面で確実に受け取れるよう改善。
    - エディタ開発用として、新旧 Input System 両対応の F1 キーおよび Backquote/Tilde キーによるトグル、インスペクター用 `[ContextMenu]` を実装。
  - **StaffModeEditorMenu.cs**:
    - Unity エディタメニューバー `MachikaneAR > Toggle Staff Emergency Mode _F1` を新設し、Game ビューのフォーカス状態やタップ速度に依存せずワンクリックで確実にスタッフモードを ON/OFF できる仕組みを追加。
  - **AdoptedUISetup.cs**:
    - `HeaderPanel`、`StatusTextPanel`、`ProgressLabel`、四隅コーナーブラケットの各 TextMeshProUGUI に `raycastTarget = false` を設定し、背後や隠しタップエリアへのタッチ判定遮断を完全防止。
- [x] **本番用ビルドに向けた単一フィルター切り替えボタン（FilterToggleButton）の完全削除** (完了日: 2026-10-30)
  - **AdoptedUISetup.cs**: 開発・デバッグ初期の暫定 UI であった画面左下の単一巡回ボタン（`FilterToggleButton`）の生成コードを完全に削除。
  - **SampleScene.unity**: シーンヒエラルキーから `FilterToggleButton` を完全消去。本番仕様である画面中央の 4ノードレール UI（`ResonanceNodeRail`）による赤・青・黄・緑の直接選択・混色操作に完全移行。
  - **ButtonGamePhaseManager.cs**: `toggleFilterButton` がシーンに存在しない場合でも安全にスキップ・動作するよう null 安全性を保証（内部ロジックおよび `GameLifecycleSimulationTest` のテスト互換性を維持）。

---

## PR #64 レビューコメント対応進捗

PR #64（メイン向け）に寄せられた指摘コメント（計13件）について、1件ずつ確実に改修・実証・コミットを行い進行します。

- [x] **[1] (ID: 4421641862) 実機向け設定優先順位の適正化・シーン固定テスト値排除・手動接続設定モーダルの実装** (完了日: 2026-10-30)
  - **GamePhaseManager.cs**: Inspector 既定値（固定テスト値）が secrets.json や実行時設定を上書き・無視していた問題を改修。設定読み込み優先度を「1. 手動設定 / PlayerPrefs > 2. secrets.json > 3. Inspector既定値 > 4. 動的自動生成（UUID）」に確立。URLクエリ（`?sessionId=...&teamId=...`）の二重連結防止ガードを追加。
  - **ConnectionSettingsModal.cs**: iOS版の `DeviceControlSetupSection` および `DebugMenuView` を参考に、初回起動時（未設定時）およびプレイ中いつでも手動で `sessionId` / `clientId` / `teamId` / サーバーURL / トークンを変更・再接続できるモーダルダイアログを新設。新規セッションUUID生成ボタンも配備。
  - **ButtonGamePhaseManager.cs**: スタッフ緊急操作メニュー内に「⚙ 接続・端末設定」ボタンを追加し、プレイ中いつでも設定モーダルを呼び出し可能に改修。ステータステキストに Client ID 表示を追加。
  - **SampleScene.unity**: シーン内の固定テスト値（`sessionId="ar-integration-20261028-run-01"`, `clientId="ipad-test-20261030-01"`, 固定クエリ付きURL）を完全排除し、空文字・ベースURLにクリーンアップ。
- [x] **[2] (ID: 4421641871) DeviceControlClient: 管理接続自動起動（Start()でのConnect呼び出し・指数バックオフ再接続）の実装** (完了日: 2026-10-30)
  - **DeviceControlClient.cs**: `Start()` において設定ロード（`LoadDeviceSettings`）後に `autoConnect` 条件で `Connect()` を自動実行するよう改修。切断時や起動失敗時に備えた指数バックオフ自動再接続（`ScheduleReconnect`）および `reconnectCts` のクリーンアップ機構を実装。未設定時の端末固有IDフォールバックおよびベースURL自動補完を追加。
  - **AdoptedUISetup.cs**: シーンセットアップ時に `DeviceControlClient` の `autoConnect` および `autoReconnect` を確実に有効化しシーンに保存。
- [x] **[3] (ID: 4421641879) DeviceControlClient: 管理接続CLIENT_HELLO認証メッセージおよびCLIENT_HELLO_RESULT受信を共通契約に準拠** (完了日: 2026-10-30)
  - **GameServerProtocol.cs**: `ClientHelloEnvelope` の `sessionId` および `teamId` に `NullValueHandling = NullValueHandling.Include` を指定し、管理接続・ハンドシェイクにおいてサーバー要求仕様である `"sessionId": null, "teamId": null` を確実にエンコードするよう改修。
  - **DeviceControlClient.cs**: `SendHelloAsync()` を共通 `ClientHelloEnvelope` / `ClientHelloPayload`（role: "AR", clientId, clientVersion, deviceToken, sessionId: null, teamId: null）に刷新。さらに受信ハンドラで `CLIENT_HELLO_RESULT` を受信・認証成功判定（accepted: true, role: "AR"）する処理を実装し、古い独自型・非標準イベント（HELLO, HELLO_ACK）を完全排除。
- [x] **[4] (ID: 4421641882) DeviceControlClient: 管理接続切替状況通知（AR_SESSION_SWITCH_STATUS）のSchema完全準拠** (完了日: 2026-10-30)
  - **GameServerProtocol.cs**: `ArSessionSwitchStatusEnvelope` の `sessionId` / `teamId` を必ず明示的な `null` としてシリアライズするよう改修。`ArSessionSwitchStatusPayload` に必須フィールド `assignmentVersion` を追加し、エラープロパティ名を Schema 正本に合わせて `errorCode` に修正、`retryable` のシリアライズ設定を適正化。受理応答 `AR_SESSION_SWITCH_STATUS_RESULT` のメッセージ型を追加。
  - **DeviceControlClient.cs**: `ReportSwitchStatus` において、Envelope に実session/teamではなく `null` を設定し、割当から `assignmentVersion` を自動設定。CONNECTED時は `issueRequestId: null`、FAILED時は `errorCode` を送出するよう Schema（`device-control.schema.json`）に完全適合。
- [x] **[5] (ID: 4421641893) GameServerClient: 新しい割当（SwitchSessionAsync）でのURLクエリ（session/team）構造的置換・更新の実装** (完了日: 2026-10-30)
  - **GameServerClient.cs**: `BuildConnectionUrl` メソッドを新設。旧URLに既に `sessionId` や `teamId` クエリが含まれていた場合に新割当が無視されていた問題を解消し、大文字小文字を問わず既存の `sessionId` / `teamId` を新割当の値で構造的に完全置換。他のクエリパラメータ（`debug` 等）は維持する安全なクエリビルダーを実装。
  - **GameLifecycleSimulationTest.cs**: テストケース 19 を追加し、旧パラメータ付きURLからの置換、プレーンURLへの付与、他パラメータ保持下での更新を自動検証し全テスト合格（100% PASS）を確認。
- [x] **[6] (ID: 4421641898) DeviceControlClient: 参加QR専用通知（PARTICIPANT_JOIN_QR_SET）の購読とREADY報告への連動** (完了日: 2026-10-30)
  - **DeviceControlClient.cs**: `gameServerClient.ParticipantJoinQrReceived` イベントの購読（`Start` / `BindGameServerClient`）および購読解除（`OnDestroy`）を実装。サーバーから送出される専用通知 `PARTICIPANT_JOIN_QR_SET`（および `STATE_SYNC` の `participantJoinQR`）を直接ハンドリングする `OnParticipantJoinQrReceived` を新設し、同一 `issueRequestId` での重複描画を抑止しつつ `DeviceJoinQRModal.ShowQR` と管理接続への `READY` 報告に確実に繋がるよう改修。
  - **DeviceJoinQRModal.cs**: 外部から表示状態を安全に判定可能な `IsShowing` プロパティを追加。
  - **GameLifecycleSimulationTest.cs**: テストケース 20 を追加し、`PARTICIPANT_JOIN_QR_SET` 専用通知の購読、`CurrentQrIssueId` の保持、QR モーダルの描画起動・表示状態（100% PASS）を確認。
- [x] **[7] (ID: 4421641906) QRCodeGenerator: 誤り訂正符号およびバージョンブロック符号化を含む規格準拠QRエンコーダへの置換** (完了日: 2026-10-30)
  - **QRCodeGenerator.cs**: 擬似的なモジュール配置ロジックを完全撤廃し、ISO/IEC 18004 完全規格準拠の純粋 C# QR エンコーダー（`PureQrEncoder`）に全面刷新。
    - **Reed-Solomon 誤り訂正**: $GF(2^8)$ ガロア体乗算・除算テーブル、生成多項式による ECC コード語算出（ECC Level M = 15% 復元能力、iOS先行実装と同一水準）。
    - **ブロック分割・インターリーブ**: 規格テーブルに基づくバージョン・ECCごとのブロック分割、データコードワード・ECCコードワードの正確な縦方向インターリーブ。
    - **マトリクス機能パターン**: 3隅のファインダーパターン＋白セパレーター、タイミングパターン（8〜size-9間の交互線）、規格座標に基づく全アライメントパターン（ファインダー重複除外）、ダークモジュール（row: size-8, col: 8）、バージョン情報（Ver >= 7）。
    - **ジグザグ走査とマスキング**: 右下からの正規ジグザグ走査によるデータ配置、8種類の標準マスクパターンの試行とペナルティ評価（N1同色連続、N2同色2x2、N4明暗比率）、最小ペナルティマスクの自動選択と BCH(15,5) フォーマット情報の正確な配置。
    - **クワイエットゾーン**: ISO 規格準拠の最低 4 モジュール余白を確保した `Texture2D` 描画。
  - **GameLifecycleSimulationTest.cs**: テスト 11 において、クワイエットゾーン（白）およびファインダーパターン（黒）のアサーションを追加。さらに生成された RGBA32 バイト列を `jsQR` に入力し、通信仕様の65文字参加URLが 100% 正確に復元されることを実証完了。
- [x] **[8] (ID: 4421641908) DeviceJoinQRModal: モーダル本体と表示対象の分離および初回表示時の自己非表示バグ解消** (完了日: 2026-10-30)
  - **DeviceJoinQRModal.cs**:
    - `Awake()` において、`modalRoot` が未設定または `gameObject` 自身を指している場合に子要素（`ModalRoot` または `QRCard`）を自動探索して `modalRoot` に割り当てる安全機構を追加。
    - `modalRoot != gameObject` の場合のみ `modalRoot.SetActive(false)` を呼び出すよう制御し、初回表示時にコンポーネント自身が非アクティブ化されてコルーチンが停止するバグを防止。
    - `ShowQR()` 呼び出し時に `if (!gameObject.activeSelf) gameObject.SetActive(true);` を実行し、コントローラー本体の生存と有効期限コルーチンの実行を保証。
    - `HideQR()` では表示パネル（`modalRoot`）のみを非表示化し、コントローラー自身はアクティブ状態を維持。
  - **DeviceControlClient.cs**:
    - `Awake()` での `DeviceJoinQRModal` 取得時に `FindAnyObjectByType<DeviceJoinQRModal>(FindObjectsInactive.Include)` を使用し、非アクティブ状態であっても安全に参照を取得できるよう改修。
  - **AdoptedUISetup.cs**:
    - UI構築時に、コントローラー本体 GameObject（`DeviceJoinQRModal`、常時アクティブ）と、その配下の表示対象パネル GameObject（`ModalRoot`、初期非アクティブ）に階層を分離し、`modalRoot` に子要素パネルを明示的に紐付け。
  - **SampleScene.unity**:
    - シーン上の階層を再構築・保存し、コントローラー常時アクティブ・表示パネル初期非アクティブの構成を反映。全20件のライフサイクルシミュレーションテスト合格を確認。
- [x] **[9] (ID: 4421641917) InterferencePresenter: 解除済み状態からの初回同期・再接続時における除去演出と完了通知の確実な起動** (完了日: 2026-10-30)
  - **InterferencePresenter.cs**:
    - Awake() および EnsureOverlayReference() を追加し、子要素からの overlayImage 自動解決とマテリアル取得を保証。
    - ApplyState() において、干渉ノイズフェーズ（!InterferenceCleared）だけでなく、解除済み・大謎未解放のスナップショット（InterferenceCleared && !FinalPuzzleUnlocked）からの初回同期・再接続時にも、自身が非アクティブであれば gameObject.SetActive(true) を実行してコルーチン起動を保証。非アクティブ GameObject での StartCoroutine 例外による進行ブロックを完全排除。
    - フェーズ外や演出完了時にはコントローラー自身（gameObject）は常時アクティブを維持し、オーバーレイ表示パネル（overlayImage）のみを非表示にするよう制御を適正化。
    - 外部・テスト用プロパティ CurrentMode および IsClearing を追加。
  - **AdoptedUISetup.cs**:
    - 常時アクティブなコントローラー GameObject（InterferencePresenter）と、初期非アクティブな表示オーバーレイ GameObject（InterferenceOverlay / RawImage）に階層を分離して構築するよう改修。
  - **SampleScene.unity**:
    - シーン階層を再生成・保存し、コントローラー常時アクティブ・表示オーバーレイ初期非アクティブの構造を反映。
  - **GameLifecycleSimulationTest.cs**:
    - テストケース 21 を新設。初期非アクティブ状態の Presenter に対して解除済み・大謎未解放スナップショット（STATE_SYNC 初回同期/再接続）を適用し、自己アクティブ化、Mode 2（Clearing）遷移、コルーチン起動、オーバーレイ表示が例外なく実行されることを自動実証（全21テスト 100% PASS）。
- [x] **[10] (ID: 4421641923) InterferencePresenter: 大謎解放フラグのローカル先行更新廃止とサーバー受理結果（RESULT / STATE_SYNC）待機への適正化** (完了日: 2026-10-30)
  - **InterferencePresenter.cs**:
    - CoClearingWave() のアニメーション終了処理において、ローカルで直接 gameManager.SetFinalPuzzleUnlocked(true) を呼び出していた先行解放処理を完全撤廃。
    - 演出終了時はサーバーへの完了通知（gameManager.NotifyInterferenceRemovalPresented()）のみを送信し、大謎の解放自体はサーバーからの受理応答（INTERFERENCE_REMOVAL_PRESENTED_RESULT）または同期状態（STATE_SYNC）を受信した段階で GamePhaseManager 経由で反映するプロトコル正規フローに適正化。通信エラーや拒否時にローカルだけ先行解放されて不整合が生じる問題を解消。
  - **GameLifecycleSimulationTest.cs**:
    - ステップ 4 の検証を強化。ノイズ除去演出完了通知送信直後は大謎が未解放であることを確認し、その後の Server 受理応答（INTERFERENCE_REMOVAL_PRESENTED_RESULT）を受信して初めて FinalPuzzleUnlocked = true かつ Step 0 になる二段階状態遷移を自動検証（100% PASS）。
- [x] **[11] (ID: 4421641928) GameManagerScript: Step 3 SCAN成功と座標解禁の分離（FINAL_PUZZLE_COMPLETED_RESULT受理前の先行解禁防止）** (完了日: 2026-10-30)
  - **GameManagerScript.cs**:
    - SetFinalPuzzleStep() 内で、Step 3 への到達時にローカルで無条件に CoordinatesRevealed = true を設定していた先行解禁処理を廃止。
    - 通常の SCAN 進行で Step 3 を達成した段階では座標を非解禁（CoordinatesRevealed = false）のまま維持し、hasSentFinalPuzzleCompletion ラッチフラグを用いてサーバーへ一度だけ完了通知（FinalPuzzleCompleted イベント）を送出。
    - 座標の解禁（CoordinatesRevealed = true）は、サーバーからの受理応答（FINAL_PUZZLE_COMPLETED_RESULT で accepted: true）を受信した段階で GamePhaseManager 経由で RevealCoordinates() を呼び出して反映するプロトコル正規契約に完全準拠。
    - スタッフ強制進行（FINAL_PUZZLE_STEP_SET）で Step 3 が指定された場合（overrideRequestId 存在時）のみ即時座標解禁を適用。
  - **ButtonGamePhaseManager.cs**:
    - スタッフ緊急操作メニューでの手動 Step 進行時にも debugOverrideId を付与して呼び出すよう更新。
  - **GameLifecycleSimulationTest.cs**:
    - ステップ 5.3 および 5.4 を改修。Step 3 SCAN 成功直後は CoordinatesRevealed が false（サーバー応答待ち）であることを検証し、その後の Server 受理応答（RevealCoordinates()）によって初めて固定座標が解禁・表示される二段階シーケンスを実証（全21テスト 100% PASS）。
- [x] **[12] (ID: 4421641934) GameManagerScript / シーン: 全チーム共通の正解座標設定（RA 217 / DEC -62）との一致・シリアライズ値修正** (完了日: 2026-10-30)
  - **GameManagerScript.cs**:
    - `preloadedCoordinates` の初期値において、チーム B（217, -62）以外のチーム（A: 210, -60 / C: 200, -50 / D: 225, -45）で異なっていた固定座標を、iOS 先行実装（`ProductionCoordinateStore`）と同一の全チーム共通正解天球座標（RA 217°, DEC -62°）に完全統一。
    - `GetPreloadedCoordinates` において、リスト未設定や空リスト時にも安全に正解座標（217, -62）を返す安全フォールバックを実装。
  - **SampleScene.unity**:
    - シーン上にシリアライズされていた `GameManagerScript` の `preloadedCoordinates` 値（A, B, C, D）をすべて `RightAscension: 217, Declination: -62` に統一・保存。他チーム端末で大謎解禁時に誤った座標が表示され入力不正解になる事故を防止。
  - **GameLifecycleSimulationTest.cs**:
    - ステップ 5.4（大謎解禁後の座標検証）およびステップ 12（全チーム度数座標検証）において、チーム A, B, C, D すべての固定座標が正解設定（RA 217°, DEC -62°）に一致することを厳密にアサート・自動検証（全21テスト 100% PASS）。
- [x] **[13] (ID: 4421641938) StopWavePresenter: E37採用版のビーム先端・後端移動およびカメラ追従・画面右見切り演出の再現** (完了日: 2026-10-30)
  - **StopWavePresenter.cs**:
    - 単に固定位置の矩形を細くして消すだけだった旧実装を抜本改修し、iOS 先行実装の E37 原作（`scene.js` / Web HUD）に完全準拠した物理タイムライン・カメラ追従・ビーム先端・後端移動ロジックを実装。
    - **カメラ追従（CameraPosition）**: 5.0s の発射瞬間に $V=2.6c$ で急加速し、5.32s〜8.0s で等速チェイス、8.0s〜9.3s で $V=2.6c \to 0.045c$ へ急減速、9.3s 以降は慣性ドリフトするカメラ前進軌道を実装。
    - **ビーム先端チェイスと画面右見切り（BeamHeadDistance）**: 5.0s〜8.0s はカメラ前方約 $0.44F$ の視野内に先端が留まり追従。8.0s 以降は減速するカメラを先端が速度 $2.6 + 0.9dt$ で一気に抜き去り（outrun）、画面右端へと突き抜けて見切れる主要演出を完全再現。
    - **ビーム後端前進と光糸テーパー退出（BeamTailDistance）**: 8.2s まで発射口（$0$）に留まり、8.2s〜10.4s で発射口を離脱して前進。ビーム全体が光の槍・糸となり、12.45s の細線化完了とともに画面右外へ美しく退出。
    - **宇宙船群の追従後退スクロール**: 発射後（5.0s 以降）、カメラがビームを追って前進することに伴い、発射した中央艦およびサブポッド群（`satelliteContainer`）が画面左後方へ向かってスクロールして見切れていく迫力あるダイナミクスを実装。
    - **ラテラル横揺れ（LateralOffset）**: 5.05s〜9.3s の追跡中に発生する微細なカメラ横G揺れを Y 座標にブレンド。
  - **GameLifecycleSimulationTest.cs**:
    - テストケース 16 において、`CameraPosition`, `BeamHeadDistance`, `BeamTailDistance`, `LateralOffset` のタイムライン計算、5.0s〜8.0s の追従、8.0s〜9.3s のビーム先端追い抜き・画面右見切り（$lead > 1.2F$）、8.2s 以降の後端離脱前進を厳密に自動検証（全21テスト 100% PASS）。

---

## 実装計画・タスク一覧

```mermaid
flowchart TD
    P1["フェーズ1: UI・演出アニメーション強化"] --> P2["フェーズ2: 正式フィルターUI (4ノード)"]
    P1 -.-> P3["フェーズ3: 通信層拡張 (管理接続・QR)"]
    P2 --> P5["フェーズ5: 停止波・フィナーレ正式実装"]
    P3 --> P5
    P5 --> P4["フェーズ4: 実機検証・最適化"]
```

---

### フェーズ 1: UI・演出アニメーションの強化（大謎スリップゲージ・新演出）

大謎の進行演出をよりリッチで映画的なアニメーションに引き上げます。（フェーズ1の全タスク完了）

---

### フェーズ 2: 正式フィルターUI（ResonanceInjectorView 仕様）の実装

暫定トグルボタンを廃止し、PR #35 で確定した映画的なインジェクターUIを正式実装します。（フェーズ2の全タスク完了）

---

### フェーズ 3: 通信層の拡張（管理用WebSocket・参加者向けQRコード表示）

PR #34, #36, #37 で確定した最新プロトコルに対応し、現場運用フローを完成させます。（フェーズ3の全タスク完了）

---

### フェーズ 5: 停止波送信後フィナーレ・ゲームクリア演出の正式実装

停止波照射（E37）から送信完了後の未知物質リアクション（E39）、フィナーレシステム報告（E40）、およびゲームクリア大団円画面（E42）の完全実装を行います。（フェーズ5の全タスク完了）

---
### フェーズ 4: 実機ビルド・現場検証・パフォーマンスチューニング

実機環境での動作・追跡・描画負荷を測定し、本番品質へ仕上げます。（検証手順・チェックリスト・性能基準を確立済み。詳細は [`docs/experiments/2026-10-27-production-ready-field-verification-and-performance.md`](docs/experiments/2026-10-27-production-ready-field-verification-and-performance.md) を参照）

- [ ] **4.1 Android実機向けビルド (APK出力) とタブレット端末デプロイ**
  - Unity Build Settings (IL2CPP, ARM64, Target API 34) での APK ビルド成功と端末インストール確認。
- [ ] **4.2 現場床面マーカー（15〜20cm）でのトラッキング・オクルージョン検証**
  - 初回認識速度（1秒以内）、カメラ移動時の安定性、DepthMaskによる床下穴（開口径80cm, 深さ25cm）の立体沈み込み知覚の確認。
- [ ] **4.3 球座標判定（Yaw/Elevation）とマルチタッチ操作性の現場調整**
  - 人間が立位・手持ちで構えた際のスキャン判定トレランス（Yaw ±15° / Elevation ±12°）および4ノード長押し混色タッチの操作感確認。
- [ ] **4.5 30分連続稼働測定（パフォーマンス・サーマル・メモリ監視）**
  - 体験セッション（約30分）連続稼働での 60fps（最低 30fps）維持、メモリ（450MB以下）、サーマルスロットリング発生有無の測定。

---

## 完了済みタスク記録
- [x] **実サーバープロトコル整合性不一致の修正（中謎除去完了 INTERFERENCE_REMOVAL_PRESENTED_RESULT の ok/accepted プロパティ互換性および個別イベント stateVersion 管理）** (完了日: 2026-10-30)
  - GameServerProtocol.cs: Schema (interference.schema.json) およびサーバー実装で定義されている `ok: true` と後方互換性 `accepted` の両方を受理する `IsSuccess` プロパティを `InterferenceRemovalPresentedResultPayload` に追加。サーバーからの `ok: true` 応答で `accepted` が false 扱いとなり大謎解放フラグ（finalPuzzleUnlocked）がセットされない不具合を解消。
  - GameServerClient.cs: `INTERFERENCE_REMOVAL_PRESENTED_RESULT` 受信時に `IsSuccess` を渡すよう改修。さらに `stateVersion` を持つ個別イベント受信時において手元より古い通知を安全に無視するプロトコルルール（protocol-integration.md §3）を徹底し、最新バージョンのウォーターマーク更新を適用。
  - GameLifecycleSimulationTest.cs: テストケース 18 を追加し、実サーバーの JSON 応答（ok: true / accepted: true）の両パターンから正常に大謎解放が認識されることを自動検証し全テスト合格（100% PASS）を確認。
- [x] **停止波演出中のスタッフ緊急操作モードの最前面維持・Raycast入力透過（操作ブロック防止）の実装** (完了日: 2026-10-30)
  - ButtonGamePhaseManager.cs: スタッフ緊急操作モード起動時（SetStaffMode）および毎フレームの Update() において、staffMenuRoot を常に最前面（SetAsLastSibling）に引き上げる制御を追加。停止波等の全画面演出が後からアクティブになってもスタッフパネルが背後に隠れないよう改修。
  - StopWavePresenter.cs: Init() において CanvasGroup を自動付与し、blocksRaycasts = false, interactable = false を設定。配下の全 Graphic の raycastTarget を明示的に無効化し、演出画面が背後のボタンやスタッフパネルのタッチ入力を一切遮断しないよう修正。
  - AdoptedUISetup.cs: StopWaveOverlay 生成時に CanvasGroup (blocksRaycasts = false) および全 Image の raycastTarget = false を設定。UI生成の最後に StaffEmergencyPanel、StaffSecretTapArea、StaffSecretNotice を最前面に配置するよう改修し SampleScene.unity を更新。
  - GameLifecycleSimulationTest.cs: テストケース 17 を追加し、停止波演出中であってもスタッフパネルの最前面維持・強制進行ボタン（NextStep）によるフェーズ更新・手動メニュー終了が確実に機能することを自動検証し合格を確認。
- [x] **停止波送信演出（E37 ホログラム停止波HUD：中央艦・6基衛星アレイ・3段チャージリング・ビーム照射）の正式復元・完全実装** (完了日: 2026-10-30)
  - StopWavePresenter.cs: E37-v7 原作および先行実装（collectors-choreography.js）に完全準拠し、中央フラグシップ艦（通常・チャージ発光）、6基のサブポッド衛星の軌道進入・整列・浮遊アニメーション、3段階チャージリング回転（シアン・マゼンタ・ピンク・白）、サイトレーザー（4.55s〜5.0s）、全画面白フラッシュ（5.0s）、極太マゼンタビームおよび白色高エネルギーコアの照射・光糸収束・消滅（5.0s〜12.45s）、方位角コンソール（AZ 168.4°→214.80° LOCKED）を実装。
  - GameManagerScript.cs: 非アクティブ状態のPresenterも確実にバインドできるよう `FindAnyObjectByType<StopWavePresenter>(FindObjectsInactive.Include)` に改修し、初期化漏れ・イベントリスナー未接続を解消。
  - AdoptedUISetup.cs: Assets/StopWave/ 内のスプライト群（central_base, central_charged, central_ring0〜3, sub_pod_0〜5）を TextureImporterType.Sprite として自動セットアップし、StopWaveOverlay 配下に宇宙背景、中央艦、サブポッド6基、チャージリング4段、サイトレーザー、ビームエフェクト、ビームコア、方位角表示、白フラッシュ、スリット枠の全UI階層を構築して StopWavePresenter へバインド。SampleScene.unity を更新。
  - GameLifecycleSimulationTest.cs: テストケース 16 を追加し、StopWavePresenter の初期化・非アクティブ待機、停止波開始時の自動アクティブ化、ビーム細線化・ズーム・シェイク計算、リセット復帰を自動検証し合格を確認。
- [x] **実サーバー（Cloudflare Workers: machi26.gdgoc-osaka.jp）との通信結合テストおよび GamePhaseManager 動作検証** (完了日: 2026-10-30)
  - GamePhaseManager.cs: Inspector で設定したカスタムURL（serverBaseUrl）や clientId を secrets.json で無条件上書きしていた不具合を修正し、Inspector設定値を優先適用。
  - GameServerClient.cs: serverBaseUrl に既にクエリパラメータが含まれている場合の多重クエリ連結防止ガード、および stateVersion のパース処理を追加。
  - GameManagerScript.cs: サーバーからの Finished 状態復元時に HandleStopWaveState が CompleteStopWave を再帰呼び出ししてスタックオーバーフローになる問題を解消。
  - RealServerConnectionTest.cs: メニュー「Assets/MachikaneAR/Run Real Server Connection Test」を実装。実サーバーへのWebSocket接続、CLIENT_HELLO送信、CLIENT_HELLO_RESULT受信、初回STATE_SYNC受信、STATE_SYNC_REQUESTED送信、再同期STATE_SYNC受信、およびGameManagerへの状態適用を自動検証し、real-ar-integration.md R-3 形式レポートを出力して合格を確認。
- [x] **通信異常・現場障害に備えたスタッフ緊急操作モード（隠し連続タップ起動・フェーズ進行・セッションリセット時自動オフ）の実装** (完了日: 2026-10-30)
  - ButtonGamePhaseManager.cs: 本番での誤爆防止とSF世界観維持のため、強制進行ボタンを通常画面から完全に非表示化。画面左上の不可視タップエリアを3秒以内に7回連続タップすることで起動する「スタッフ緊急操作モード（Androidの開発者向けオプション方式）」を実装。4回タップ以降のカウントダウントースト表示、スタッフパネル内でのフェーズ／WebSocket通信状態／セッション情報表示、1ステップ強制進行、サーバー再接続・状態同期要求、閉じるボタンを実装。
  - セッションリセット連動オフ: GameManagerScript に SessionReset イベントを追加し、ResetForNewSession 実行時に OnSessionReset() が連動してスタッフモードを確実に非表示・ロック状態に戻す安全機構を実装（前セッションの操作が次セッションに残る誤爆を防止）。
  - 通信状態インジケーター: 通常画面の右上端に控えめなランプ（正常時は目立たない極薄緑、切断時は赤点灯および OFFLINE 表示）を配置し、スタッフが外から一目で通信断を検知可能に改修。
  - AdoptedUISetup.cs: スタッフ緊急操作パネル（StaffEmergencyPanel）、隠しタップエリア（StaffSecretTapArea）、通信切断インジケーター（ConnectionIndicator）、トースト（StaffSecretNotice）の自動構築および ButtonGamePhaseManager へのバインドを実装し、SampleScene.unity を更新。
  - GameLifecycleSimulationTest.cs: テストケース 15 を追加し、隠しタップによる起動・手動終了・セッションリセット時の自動強制オフ（非表示・ロック）を自動検証し全テスト合格を確認。
- [x] **多彩なフィルター対応（黄・緑の単色選択および赤＋青以外の2色混色全パターン適用・全画面色反映）の実装** (完了日: 2026-10-30)
  - ArGameState.cs: `MarkerFilter` enum を拡張し、単色 `Yellow`, `Green` および 2色混色の全組み合わせ（`Orange` [Red+Yellow], `Cyan` [Blue+Green], `YellowGreen` [Yellow+Green], `Olive` [Red+Green], `BlueYellow` [Blue+Yellow]）を定義。
  - ResonanceInjectorPresenter.cs: iOS先行実装（OpticalColorant 減法混色スペクトル）準拠の混色カラー定義を追加。4ノード長押しチャージ時の2色混色判定（6通り全組み合わせ）および動的減法混色計算を実装。フィルター適用時に赤・青・紫だけでなく全フィルター固有色で全画面ティント（screenTintOverlay）が着色されるよう `UpdateScreenTint` を改修。エディタ用キーボードデバッグ（数字キー 1〜9, 0）も拡張。
  - ButtonGamePhaseManager.cs: デバッグ用トグルボタンで全フィルター（10種類）を順次巡回選択できるよう改修し、ボタンのラベル・色表示を全フィルターに対応。
  - UIManager.cs: HUDの `Filter State` 表示において、黄・緑・混色フィルターの正式名称および対応カラーコードの表示に対応。
  - GameLifecycleSimulationTest.cs: テストケース 14 を追加し、全フィルターの色定義・適用、4ノード2色混色全組み合わせの判定、巡回トグル動作を自動検証し全テスト合格を確認。
- [x] **本番用観測孔ARマーカー（image.png / 20cm）の登録および未知物質・全編演出の連携対応** (完了日: 2026-10-30)
  - TrackingImagesManager.cs: 本番マーカー名 `image`（PrimaryObservationHoleImageName）および互換用 `augmented-images-earth` を統合し、観測孔トラッキング判定（`IsObservationHoleTracked`）と位置取得（`ObservationHoleTransform`）が本番マーカーで確実に動作するよう改修。
  - ARContentsManager.cs / ARContentsManager.asset: `contentEntries` に `image`（実寸 20cm×20cm, WhenAnchored）を追加し、未知物質プレハブ（`UnknownSubstanceAdopted.prefab`）を割り当て。ゲーム状態変更時（`ApplyPresentation`）に本番マーカー上の `UnknownSubstancePresenter` へノイズ・大謎・停止波・白色化鎮静化演出の状態同期を確実に配信。
  - AdoptedPresentationSetup.cs: エディタセットアップメニュー（`Setup Unknown Substance Prefab & Materials`）を拡張し、本番マーカー `image` および互換マーカーを自動バインドするよう更新。
  - SampleScene.unity: シーン上の `GameManagerScript` に `ARContentsManager.asset` および関連マネージャー参照を正しくシリアライズ設定・保存。
  - GameLifecycleSimulationTest.cs: 本番マーカー `image` によるトラッキング判定・Transform取得の検証テストケースを追加し、全テスト合格を確認。
- [x] **シークレット設定（Device Token等）のGit除外およびローカル設定ローダー（SecretConfigLoader）の実装** (完了日: 2026-10-30)
  - SecretConfigLoader.cs: プロジェクトルートの secrets.json、実機永続領域、StreamingAssets からローカル設定（deviceToken, managementUrl, serverBaseUrl, clientId, slot）を安全に読み込むユーティリティを実装。
  - DeviceControlClient.cs, GamePhaseManager.cs: 起動時にローカルの secrets.json が存在する場合は優先的にトークンやURLを適用し、Inspectorやシーンファイル（SampleScene.unity）への平文ハードコード・コミットを防止。
  - .gitignore, secrets.example.json: secrets.json をGit追跡から完全に除外した上で、設定テンプレート secrets.example.json を配備。
  - GameLifecycleSimulationTest.cs: テストケース 13 を追加し、シークレット設定の正常パースおよび読み込み動作を実証。
- [x] **フィナーレ・リザルト演出（E40/E42: MISSION COMPLETE モーダル、大団円HUD）の実装** (完了日: 2026-10-30)
  - FinaleResultPresenter.cs: 停止波完了・GameCleared イベントから始まる映画的フィナーレ演出（Phase 1: UNKNOWN SIGNAL TERMINATED / 異常重力場崩壊 -> Phase 2: SYSTEM STABILIZED / 全系安定平衡 -> Phase 3: MISSION COMPLETE モーダルカード展開）を実装。観測目標天体情報（PROXIMA CENTAURI b, HIP 70890, RA 214.80°, DEC -43.20°）、観測チーム・クリア時刻サマリーの表示、閉じる（最小化して鎮静化Black BismuthをAR鑑賞可能）および再表示ボタン機能を実装。再接続時やFinishedフェーズでの即時状態復元（ShowImmediateResult）を保証。
  - AdoptedUISetup.cs: FinaleResultModal, ResultCard, TitleText, SubTitleText, SummaryContent, CloseButton, ReopenResultButton を含むUIヒエラルキーを Canvas 配下に自動構築し、バインド。
  - GameManagerScript.cs: FinaleResultPresenter の初期化と ApplyState() による Finished 状態復元処理を統合。
  - GameLifecycleSimulationTest.cs: テストケース 7.4 を追加し、初期状態・Finishedフェーズ即時復元・タイトル/天体サマリー/チーム情報表示・閉じる/再表示ボタン動作・他フェーズでの非表示化を完全検証。

- [x] **E37 停止波演出（スリット・白閃光・カメラシェイク・3段リングチャージ・光糸収束）の拡張** (完了日: 2026-10-30)
  - StopWavePresenter.cs: iOS確定版（E37 v7: 15秒版）に基づき、0〜2.2s 旋回照準（方位角スルー 168.4°->214.8°・Vernier微動）、2.2〜2.6s ベクトルロック、2.6〜4.35s 3段リングチャージ＆オーバーフロー警告、3.6〜5.0s 「グググ」カメラシェイク（±7.8px）＆ズームイン溜め（+7.8%）、4.55〜5.0s サイトレーザー、5.0s 発射白閃光（1フレームホワイトフラッシュ）＆スナップ急開放、5.0〜8.0s 高出力ビーム照射、8.0〜12.45s 2段階光糸収束（BeamThinFactor 1.0->0.36->0.16->0.0）と消失、11.5〜15.0s 余韻アフターグローを完全実装。
  - AdoptedUISetup.cs: StopWaveOverlay に白閃光オーバーレイ、白コア芯、照準サイトレーザー、3段チャージリングHUD、および右側方位角コンソール（AZ 168.4°）を自動配置・バインド。
  - SampleScene.unity: 最新の停止波HUDコンポーネント構成を反映・保存。
  - GameLifecycleSimulationTest.cs: テストケース 7.3 を追加し、ズーム・シェイク・ビーム細線化・アフターグローの全計算・挙動検証パスを確認。


- [x] **旧停止波リアクションのiOS終端への置換** (2026-10-31)
  - Unity独自の物質白色化・ビーム吸収表現を外し、HUDへの引き継ぎと終了後の星図停止をiOS本体の状態に合わせた。
  - `GameLifecycleSimulationTest.cs` のケース7.2は、Finishedから復元した際に星図が再表示されないことを確認する。

- [x] **サーバークリアイベント (GAME_CLEARED) および停止波完了イベント統合** (完了日: 2026-10-30)
  - GameServerProtocol.cs, GameServerClient.cs: サーバーからの GAME_CLEARED（clearedAt）メッセージ受信・デシリアライズ処理およびイベント通知を追加。
  - GameManagerScript.cs, GamePhaseManager.cs: 停止波完了（CompleteStopWave）によるローカル Finished 遷移、およびサーバー GAME_CLEARED 受信ハンドラ・状態保存を実装。
  - StopWavePresenter.cs: 停止波ビーム完了（15.0s 到達）時に GameManagerScript.CompleteStopWave() を呼び出すイベントトリガーを接続。

- [x] **新環境移行時のメタデータ・全シェーダーGUID復元、フォントGUID整合およびバッチモード起動検証** (完了日: 2026-10-30)
  - リモートブランチ（fe6463b）の取り込みにより、Unityの全アセット・スクリプト・設定の .meta ファイル群および .gitignore のホワイトリスト定義を完全適用。
  - ZenKakuGothicNew SDF.asset.meta の GUID を SampleScene.unity 上で参照されている正本 GUID（1e396f8562c9ce24b8d14a65ec836f70）に整合させ、LiberationSans SDF.asset の Fallback リストも同期。
  - Unity 6 バッチモードでのインポートおよび ScriptAssemblies コンパイルを実行し、エラー 0 件で正常終了することを確認。

- [x] **SampleScene への最新UI・管理クライアントの反映・保存** (完了日: 2026-10-29)
  - `AdoptedUISetup.cs` にアクティブシーンの自動確認・読み込み処理を追加。
  - Unity Editor 内で `AdoptedUISetup.SetupUI()` を実行し、`SampleScene.unity` 上に PR #35 の4ノードオープンレールUI（`ResonanceInjectorPresenter`）、中央膜フレーム、全画面ティント（`ScreenTintOverlay`）、参加者用QRモーダル（`DeviceJoinQRModal`）、および管理WebSocketクライアント（`DeviceControlClient`）を配置・バインドして保存。
  - `GameLifecycleSimulationTest` の実行により、全12ケースのライフサイクル進行テストが引き続き PASS することを確認。

- [x] **新環境移行時のパッケージ依存関係復元・コンパイルエラー解消および .gitignore 修正** (完了日: 2026-10-29)
  - ルートの `.gitignore` で `**/[Pp]ackages/*` が Unity プロジェクト配下の `Packages/` を誤って除外していた問題を解消し、`manifest.json` および `packages-lock.json` を追跡対象に設定。
  - `manifest.json` に `Newtonsoft.Json` (`com.unity.nuget.newtonsoft-json`)、Universal RP (`com.unity.render-pipelines.universal`)、ARCore (`com.unity.xr.arcore`)、uGUI (`com.unity.ugui`)、Input System (`com.unity.inputsystem`) などの必須パッケージを登録し、C# コンパイルエラー（CS0246）を完全解消。
  - `GameLifecycleSimulationTest` によるバッチモードテストを実行し、全12ケースのライフサイクル進行テストが正常に PASS することを確認。

- [x] **Android実機ビルド手順・現場検証チェックリスト・パフォーマンス基準の策定** (完了日: 2026-10-27)
  - [`docs/experiments/2026-10-27-production-ready-field-verification-and-performance.md`](docs/experiments/2026-10-27-production-ready-field-verification-and-performance.md) を作成。
  - Unity 6 (6000.6.3f1) での Android Build Settings（IL2CPP, ARM64, Target API 34, Vulkan/OpenGLES3）およびデプロイ手順を確立。
  - 床面トラッキング（実寸15〜20cmマーカー）、開口径80cm穴（Cavity）とDepthMask立体遮蔽、4ノードレールUI、PURPLE減法混色、膜通過演出、スクリーン着色展開、小謎Yaw 210°赤発光、大謎スリップゲージ、結晶剥離、全画面干渉ノイズ、停止波スリット・ビーム、管理接続（`/ws/device-control`）、参加QR表示・READY発火、度数統一座標の全現場検証項目を網羅したチェックリストを作成。
  - 連続30分稼働に耐えるフレームレート（60fps維持）、フレームタイム（16.6ms以下）、メモリ（450MB以下）、サーマル対策方針を策定。
- [x] **管理接続(/ws/device-control)、参加者向けQR表示モーダル、度数統一(PR37)の実装** (完了日: 2026-10-27)
  - `DeviceControlClient.cs`: 管理用WebSocket（`/ws/device-control`）への常時接続、端末固定トークン認証（`HELLO`）、セッション切替指示（`AR_SESSION_ASSIGNMENT_SET`）受信とゲーム接続再接続、状態同期受信時の `CONNECTED` 報告、描画完了時の `READY` 報告、エラー時の `FAILED` 報告を統括。
  - `DeviceJoinQRModal.cs`: PR #34 / #36 仕様に基づく参加用QRコード表示モーダルを実装。外部ライブラリ非依存の純粋C# QR生成（`QRCodeGenerator.cs`）により、クワイエットゾーン付き256x256テクスチャを即時描画。有効期限（`expiresAt`）タイマー監視および観測開始ボタンによる体験進行を実装。
  - `ArGameState.cs`, `UIManager.cs`: PR #37 に基づき、目標天体座標の保持形式を度数形式（RA: 0〜359° 整数, DEC: -90〜+90° 整数）に統一。
  - `AdoptedUISetup.cs`, `GameLifecycleSimulationTest.cs`: HUD生成スクリプトにQRモーダルと管理クライアントの自動配置コードを統合し、シミュレーションテストにて管理接続パース、QRテクスチャ生成、度数表記検証の全パスを確認。
- [x] **正式フィルターUI（ResonanceInjectorView仕様: 4ノードレール、長押しチャージ、膜拡大通過、全画面色残り）の実装** (完了日: 2026-10-27)
  - `ResonanceInjectorPresenter.cs`, `InjectorNodeTouchTrigger.cs`: 画面最下部に4ノードオープンレール（RED/BLUE/YELLOW/GREEN）を配置し、マルチタッチによる長押しチャージ（1.35秒）、赤＋青の2本指同時長押しによるPURPLE減法混色形成を実装。
  - 画面中央の26%膜フレームへの光供給パルス・下から上への色充填、1.35秒到達でのプリズム閃光（Prism Flash）、0.48秒での急加速手前拡大・カメラ通過演出、および全画面色残りティント（`ScreenTintOverlay`）の定着を完全再現。
- [x] **PR35追加演出（スクリーン着色展開、小謎赤発光、星間光パルス、HUDフェード）の移植** (完了日: 2026-10-27)
  - `BlackBismuth.shader`: 投影中心を画面上の物体起点にした同心円展開（`_ScreenCenterUV`, `_ScreenColorRadius`）、小謎正解方向（Yaw 210°付近・仰角不問）の赤強発光（`_SmallPuzzleGlow`）、Step 3（65〜100%）の星座線パルス光伝播および結晶内光散乱（`_Step3Progress`）を実装。
  - `UnknownSubstancePresenter.cs`: 毎フレームのスクリーン中心計算、小謎方位判定と点灯0.18s/消灯0.35sのスムージング補間、および停止波HUD展開開始から0.32秒での星図同定SmoothStepフェードアウトと投影計算停止を実装。
- [x] **大謎進捗スリップゲージの滑らかな補間アニメーションの実装（E22/E23）** (完了日: 2026-10-27)
  - `UIManager.cs` にコルーチンによる上昇・スリップ補間処理および損失ゴーストバー（`BarGhost`）表示を実装。
  - スキャン成功時に 0%→35%→31%、31%→65%→61%、61%→100% とスムーズに遷移し、色変化（シアン/スリップコーラル/ミント）やテキスト状態表示を再現。
  - `UnknownSubstancePresenter.cs` との連携により、Step前進時に剥離＆光粒子アニメーション（`PlayPeelAnimation`）を自動トリガー。
- [x] **全画面干渉ノイズおよび色収差グリッチ演出の実装** (完了日: 2026-10-27)
  - `InterferencePostProcess.shader`、`InterferencePresenter.cs` を実装し、iOS Metal `offline_interference` の帯状変位・赤シアン色収差・走査線ノイズ・清掃波リング除去演出を完全再現。New Input System 例外も解消。

