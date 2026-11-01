# 本番演出と端末切替の統合候補（2026-10-27）

個人リポジトリの `57dfa69d56f077e0c2dfc2d12f8da23ffb83100b` から、本番用 `MachikaneAR.swiftpm` と関連テストを同期した。旧r6（`8665011`）の資料は過去の検証記録であり、この候補のビルドや実機合格の証拠にはならない。

## 内容

- サーバーなしのデバッグ版で調整した床0 cm基準の投影、RED・方位210°付近の強発光、干渉、剥離ゲージ、65〜100%の星と同定、停止波HUDと残光を本番へ移植。干渉のMetal処理はデバッグ版と同一。小謎の強発光は仰角によらない。大謎のSCAN条件はBLUE 90°、RED 135°、PURPLE 210°、各仰角45°のまま。
- 端末の管理接続をゲーム接続と分離し、session割当、古いQR・接続の破棄、新sessionの同期、参加用QRの実表示後にREADYを報告する。詳細は[端末切替とQR](../device-control-20261027/README.md)。端末credentialはKeychainで保管し、値をリポジトリやログに記録しない。
- QRの失効や切断後の古い描画を破棄し、追跡を失うか観測が0.5秒を超えて更新されない場合は剥離を中断する。Serverから進行通知が再試行不可として拒否された場合、勝手に連投せず、スタッフが状態を確認して再送できる。
- 座標はユーザーが確定した RA 217°／DEC −62°。新しい型はRA整数0〜359°・DEC整数−90〜90°、画面の表示解禁はサーバーからの受理後。SCANの方位角とは別の値。運営画面で設定した座標は端末内へ保存し、再起動後も復元する。

## 依存と現状

1. **[Server PR #34](https://github.com/gdsc-osaka/machikane26/pull/34)** の管理接続・端末割当・参加 QR と **[座標 PR #37](https://github.com/gdsc-osaka/machikane26/pull/37)** の度単位契約は main に取り込まれた。本番 Worker への反映と実機での接続確認は別途必要。
2. 共有の Server 正解設定と AR の固定表示値は運用前に一致を確認する。Staff のセッション準備 API はチーム別の正解値を受け付けず、共有設定がない場合は準備を拒否する。旧単位から値を自動変換しない。
3. この候補のSwift/iOSビルド結果は個人リポジトリの既存macOS検証を参照する。未実行または失敗中なら合格と扱わない。全体リポジトリにCIを追加・変更していない。
4. Swift Playgroundsへのインポート、iPadでの210°発光・星の閃きと性能、セッション切替、4台のQR表示・スマートフォン読取、Staff Web・実Server・Hardwareを含む通しは未確認。成功済みと判断せず、[実機チェック](../device-control-20261027/README.md)を実施する。

チーム向けのSwiftPM専用ZIPは、同一ソースの個人リポジトリ検証後にReleaseへ掲載する。古いr6のZIPはこの候補を含まない。

## ローカルで通信ロジックを検証する

macOSで `apps/ar-ios` から次を実行する。管理端末の判定は新しい `DeviceControlPolicy.swift` にあるため、従来の通信テスト入力にそのファイルを加える。これは手動実行手順であり、CIの追加・変更ではない。

```sh
mkdir -p .build/manual
t=MachikaneAR.swiftpm/Sources/Networking/Transport
swiftc -swift-version 5 \
  "$t/Models.swift" "$t/ProtocolMessages.swift" "$t/GameplayProtocol.swift" \
  "$t/GameplayState.swift" "$t/ConnectionWireValidation.swift" "$t/DeviceControlPolicy.swift" \
  "$t/ConnectionStateMachine.swift" "$t/ReconnectPolicy.swift" "$t/SafeLogger.swift" "$t/URLValidator.swift" "$t/ServerClock.swift" \
  tests/ServerARConnection/*.swift -o .build/manual/transport-tests
.build/manual/transport-tests
```

GameStateのAR描画、管理WebSocketの実通信、UIKitのQR表示はこのFoundation単体テストの範囲外。iOSビルドと実機結合は別途行う。
