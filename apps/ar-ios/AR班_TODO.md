# まちかね祭2026 AR班 TODO

> 2026-10-27: 採用演出・端末管理と参加QRの統合候補は[こちら](docs/production-20261027/README.md)。#34および度単位の共通座標契約との結合・iPad実機確認は未完了。以下のチェック欄は実機検証前のため完了に変更しない。

> 2026-10-26 統合候補を追加: [本番統合手順](docs/production-20261026/README.md)。既存CIでのソース/ビルド検証と、元POCの実機通信合格、本番モデル統合後の実機試験は別の証拠として扱う。以下の未完了チェックは、この候補の実装だけでは完了にしていない。

更新日: 2026-10-16。開発基準は個人リポジトリ `TITANdayo/machikaneAR_TITANdayo` の最新main。アプリは `MachikaneAR.swiftpm`。[資料入口](docs/README.md)。作業前にこの文書を全文読む。

## 現在地と検証根拠

- [x] 床・BLUE/RED認識、適用確認、PURPLE混色、床下表示。POC08の追跡成果を本体へ移植。
- [x] MockとDebug Menuで小謎→中謎→大謎3 Step→座標→停止波→GAME_CLEAREDまで進行。
- [x] SCAN押下時だけのFilter・角度判定、Step 1/2のローカル進行、Step 3の完了通知、override重複防止。
- [x] 元App Playground全体のmacOS unsigned buildとARLogic 67/67合格。意図的コンパイルエラーのCI失敗・ログ取得・復旧を確認。[CI記録](docs/AR_CI_VERIFICATION.md)。
- [x] Gate A〜D: 2026-10-10、ユーザーから「確認できました」「うまく動いています」と実機合格報告。[記録・手順](docs/AR_VERTICAL_SLICE_VERIFICATION.md)。機種・OS・Playgrounds版・試験SHA・測定値は未取得。会場・耐久・本番モデルの検証完了には含めない。

## 維持する仕様

- 通信契約は全体repo `gdsc-osaka/machikane26` の最新 `packages/protocol` を作業時に読み取り確認する。移譲準備で確認した全体repo main SHAは `4ef8ef100220c07e266c086a00c4a0b165ac1961`。過去の実装時参照SHAは `5a1ae38131c7b5d381db4ed77f0d423e9536e13c`。常に最新とは扱わない。
- 中謎は `INTERFERENCE_STARTED` → `INTERFERENCE_CLEARED` → `INTERFERENCE_REMOVAL_PRESENTED` → resultによる解禁。指定床再観測や旧 `STAR_PATTERN_OBSERVED` を追加しない。
- 大謎はSCAN時のみ判定。3 Stepをローカル進行し、完了時 `FINAL_PUZZLE_COMPLETED` は一度だけ。Staff救済は `FINAL_PUZZLE_STEP_SET`。
- 座標はRA/DEC。現在のRA12h/DEC+35°はMock値で天文学的同定結果ではない。
- MockのAR向け `GAME_CLEARED` は実配信契約と同一ではない（現行protocolではWeb向け）。結合時にARの `endsAt`・状態同期を再確認。
- X-Rayで床下を見る。物理的な穴のヘリは作らない。未知物質48cm、中心深さ25cm、スキャン径80cm。
- 大謎の正解角度は`FinalPuzzleConfig`のStep順でYaw 90°／135°／210°、Elevationは全Step45°。Yawはマーカーローカル方位角でありRAとは別。計測表示の−150°は210°と同じ向き。許容幅は従来のYaw ±15°／Elevation ±12°を維持する。
- Blenderの45°・1.1mは引き続き制作確認用。仰角がゲームの正解値と同じ45°でも、制作座標・距離・ゲーム判定の基準は分ける。正解角度の決定は本番モデル・会場実機での検証完了を意味しない。

## 次の作業: 本番の謎・描画

詳細は [モデル仕様](docs/未知物質_3Dモデル仕様_TODO.md)。未コミット制作成果物は保持し、採用対象だけ別途レビューする。

- [ ] A1〜A4の共通外観、紙の謎・星海図・モデルの接続関係を他班と確定。
- [ ] Draft06/07のケンタウルス座17星・接続線を統合。現在は16個の汎用星と簡易バンド。
- [ ] 本番3層模様、Filter連動、剥離・星座強調、必要な同定・停止波アニメーションを仕上げる。現在の拡大星は実Bloomではない。
- [ ] USDZ化・RealityKit統合。単位m、原点、床面、Z-up/Y-up変換を記録。制作ガイド・透かし・プレビューリグを配布から除外。
- [ ] 距離補正: 正解方位・仰角を固定し距離だけで投影を更新。SCAN判定と分離。平滑化・距離範囲・範囲外方針を設定し、暫定0.8/1.1/1.5mで結像と負荷を実機確認。
- [ ] 面法線と観測方向による虹色ベースを実装。星座発光・Filter色とは別制御。Playgrounds組込み・負荷・ちらつきを実機確認。
- [ ] 決定済み正解角度（Yaw 90°／135°／210°、Elevation全Step45°）と現行許容幅で、本番モデルの結像・会場での操作性を実機検証。本番RA/DECは別途確定する。

完了条件: 本番モデル・星海図の対応、Filter・角度・距離の条件、実機の読みやすさと描画性能を確認・記録。単体進行の合格だけでは完了にしない。

## 通信結合

- [x] `GameServerClient` とMockの責務境界を定義。通信をAR認識・描画から分離。
- [ ] `WebSocketGameServerClient`、現行wire Envelope、`CLIENT_HELLO`・認証を実装。
- [ ] reconnect/backoff、`STATE_SYNC`、セッション変更、停止波の時刻同期・復元を実装。
- [ ] Web・Hardware・ARで結合し、切断・復帰・重複イベント・Staff救済を確認。

完了条件: 最新protocolに沿う実Serverとの通し動作と復旧。Mock合格を実通信合格としない。

## 自動検証・運用安定性

- [ ] GameStateのタイマー、0.5秒観測鮮度、Reset後の非同期処理無効化を制御可能な時計・入力で自動検証。現行67項目は非同期統合を網羅しない。
- [ ] 座標範囲外デコードなど残るロジック境界の自動検証を追加。
- [ ] 背景復帰・カメラ中断復帰を本体で確認。
- [ ] 想定約5分の利用サイクル反復、運用に必要な連続起動、メモリ・熱・描画性能を確認。
- [ ] 本番床マーカー・Filterカード、会場C107の照明・反射・印刷実寸で認識品質を確認。
- [ ] 4台iPadとWeb・Hardwareの通しリハーサル、スタッフ救済・リセット手順を確認。

ビルド・純粋ロジックはCIを先に使う。実空間との一致・カード認識・描画・復帰・性能は実機で確認。

## 移譲・開発運用

- [ ] 全体repo `apps/ar-ios` への移譲は準備中。移譲用コピーを選別・パス修正済みだが、PRのマージ・受入確認は未完了。他班コード・共通protocolを巻き込まない。
- [ ] 機種・iPadOS・Playgrounds版・試験SHAを検証記録へ補足。
- Gate合格で基本通し動作の実機待ちは解消。本番モデル・会場・耐久の未検証項目は残す。
- 旧PoCは [archive/Experiments](archive/Experiments/README.md)、旧TODOは [履歴](docs/archive/AR_TODO_2026-10-08.md)。旧イベント・寸法・昔の次作業を現行仕様に使わない。
- [Windows→CI→iPad手順](docs/AR_CI_DEVELOPMENT.md)。最新mainから短命ブランチを作り、CI確認後PRでmainへ戻す。
- 既存の未コミット成果物を保持し必要ファイルだけcommit。完了条件と証拠を確認してチェックする。
