# MachikaneAR（iPad AR・`apps/ar-ios`）

> 2026-10-27の最新統合候補は[こちら](docs/production-20261027/README.md)。以下の初回移譲・r6に関する記述は履歴で、現在の接続手順や検証済み状態として扱わない。

まちかね祭2026 AR班のiPad向けARKitアプリです。個人リポジトリ `TITANdayo/machikaneAR_TITANdayo` から全体repo `gdsc-osaka/machikane26` の `apps/ar-ios` へ移譲するための準備版で、アプリ本体は[`MachikaneAR.swiftpm`](MachikaneAR.swiftpm)（Swift Playgrounds用App Playground）です。Android移植の参照資料も含みます。

- 移譲元の参照SHA: `811a6c27191ac3501b3c74156bc33c6fd1c29cea`（個人repoのローカルHEAD）
- 移譲準備で確認した全体repoのmain: `4ef8ef100220c07e266c086a00c4a0b165ac1961`
- 共通protocol（正本）: [`packages/protocol`](../../packages/protocol/docs/message-catalog.md)（このREADMEから `../../packages/protocol/docs/message-catalog.md`）。ローカルのMock・型はwire正式版ではありません。

実通信の実装は [AR接続ガイド](../game-server/docs/real-ar-integration.md) から始めてください。接続先・今回の実装範囲・送受信JSON例・実機確認手順をまとめています。アプリ本体は同梱されていますが、実WebSocket・HELLO・状態同期の実装は未完了です。Mockでの動作確認と実Serverとの結合確認は区別します。

## 検証状況（混同しないこと）

| 状態 | 内容 |
|---|---|
| 過去合格（移譲元private repoのCI） | macOS unsigned buildとARLogic 67/67、意図的コンパイルエラーでのCI失敗・ログ取得・復旧。 |
| ユーザー報告 | 2026-10-10にGate A〜Dの実機確認と正常動作の報告（`USER_REPORTED_PASS`）。機種・iPadOS・Playgrounds版・試験SHA・測定値は未取得。 |
| **未検証** | **移譲後の全体repoでのCI**、**新規のBlender統合**（USDZ/GLB書出し、本番3層模様）、**会場（C107）**、**耐久（想定約5分の反復・連続起動・熱・メモリ）**、実Serverとの通信、距離補正、虹色の視点変化、Android側。 |

移譲・コピーの作業そのものは、検証の完了を意味しません。Swift Playgrounds / RealityKit / iPad実機の動作は、Windows上のソース確認では検証できません。

## 入口

| 内容 | 場所 |
|---|---|
| アプリ本体 | [`MachikaneAR.swiftpm/`](MachikaneAR.swiftpm)（[`Sources/`](MachikaneAR.swiftpm/Sources)、Resourcesの3画像、`Package.swift`、`Info.plist`）。分割しない |
| テスト | `tests/ARLogic/`（純ロジックの67項目）。`scripts/test-ar-logic.ps1` / `scripts/test-ar-logic.cmd` |
| アセット | `assets/unknown_substance/draft02`〜`draft07`（[ASSET_PIPELINE](docs/ASSET_PIPELINE.md)）。`final`・`draft01`は含まない |
| 印刷物 | `archive/Experiments/Printables`（床・Filterの実寸PDFと生成スクリプト。[MARKERS](docs/MARKERS.md)） |
| プレビュー | [previews/effects](previews/README.md)（共通controller・素材込みのブラウザ試作品） |
| 演出 | `assets/effects/E01/v1/`、[E37完成素材](assets/effects/E37/README.md)、`docs/effects/`（制作プレビュー。本体実装ではない） |
| Android移植 | [docs/ANDROID_PORTING.md](docs/ANDROID_PORTING.md) |
| 資産・書出し | [docs/ASSET_PIPELINE.md](docs/ASSET_PIPELINE.md) |
| マーカー・印刷 | [docs/MARKERS.md](docs/MARKERS.md) |
| 通信差分 | [docs/PROTOCOL_GAP.md](docs/PROTOCOL_GAP.md) |

初回移譲時のファイルは[SHA256付き一覧](HANDOFF_MANIFEST.json)を参照。2026-10-17のE37完成素材追加は[専用資料](docs/effects/E37_FINAL_2026-10-17.md)と[追加分manifest](assets/effects/E37/HANDOFF_MANIFEST.json)を参照。WebPreviewと旧PoCアプリは今回含めません。

## 実行コマンド

純ロジックのテストにはSwiftコンパイラ（`swiftc`）が必要です。テストはGame/Protocol/Networkingの6ファイルと`tests/ARLogic/main.swift`だけをコンパイルし、`GameState`・ARKit・RealityKitは含みません。iPad上のアプリ実行はSwift Playgroundsで行い、[下記](#ipad-へ転送して開く)を参照してください。

### `apps/ar-ios`から

```powershell
# Windows (PowerShell)
./scripts/test-ar-logic.ps1
```

```bat
:: Windows (cmd)
scripts\test-ar-logic.cmd
```

```sh
# macOS（スクリプトと同じソース構成を直接コンパイル。このREADME作成時には未実行）
mkdir -p .build/ci
swiftc -swift-version 5 \
  MachikaneAR.swiftpm/Sources/Protocol/GameProtocol.swift \
  MachikaneAR.swiftpm/Sources/Game/Filter.swift \
  MachikaneAR.swiftpm/Sources/Game/AngleCalculator.swift \
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleConfig.swift \
  MachikaneAR.swiftpm/Sources/Game/FinalPuzzleStateMachine.swift \
  MachikaneAR.swiftpm/Sources/Networking/GameServerClient.swift \
  tests/ARLogic/main.swift -o .build/ci/ar-logic-tests
./.build/ci/ar-logic-tests
```

### 全体repoのrootから

```powershell
# Windows (PowerShell) — スクリプトは自身の位置から`apps/ar-ios`を基準にする
./apps/ar-ios/scripts/test-ar-logic.ps1
```

```bat
apps\ar-ios\scripts\test-ar-logic.cmd
```

```sh
# macOS
cd apps/ar-ios
# 以降は上記のmacOSコマンドと同じ
```

> [!NOTE]
> 上記のコマンドは移譲先でまだ実行していません（移譲後CIは未検証）。ビルドと純粋ロジックはCIを先に使い、実空間との一致・カード認識・描画・復帰・性能は実機で確認する方針です。全体repoでは手動実行専用のworkflow（`.github/workflows/ar-ios-build.yml`）でテスト・unsigned build・iPad用ZIP作成ができます（[手順](docs/AR_CI_DEVELOPMENT.md)）。ローカルのmacOS検証には `bash scripts/ci/test-ar-logic.sh` と `bash scripts/ci/build-ios.sh` を使えます。

## 引き継ぐ通信設計（目標と現状）

受入先の設計方針です。**目標であり、現状のMockとは区別してください**（詳細は[PROTOCOL_GAP](docs/PROTOCOL_GAP.md)）。

- 通常は**3 Stepを完了した時だけ**サーバーへ通知する（途中Stepでは通知しない）。現状はMockでのみ実装。
- 途中Stepは**メモリ内**で保持し、通信の再接続時に維持する。再接続処理は未実装。
- 未完了のままアプリを再起動すると**Step 0**から始まる（永続化なし）。
- 固定RA・DECはARに事前保持し、通常完了・StaffのStep 3指定・`STATE_SYNC`では座標値を受信しない。サーバーが受理済みの完了・表示解禁状態は`STATE_SYNC`の`coordinatesRevealed`で復元し、保持済みの座標を表示する。**未実装**（`STATE_SYNC`は現状無処理）。
- Staffの過去の指示は`STATE_SYNC`で再配信しない。実通信は未実装。

---


## 開発・検証の資料

- [アプリ詳細・iPadへの転送](MachikaneAR.swiftpm/README.md)
- [Windows→CI→iPad](docs/AR_CI_DEVELOPMENT.md)
- [過去のCI検証記録](docs/AR_CI_VERIFICATION.md)
- [Gate A〜D](docs/AR_VERTICAL_SLICE_VERIFICATION.md)
- [準備の検証結果](docs/HANDOFF_PREPARATION.md)

E26〜E28の採用素材は[同期資料](docs/effects/E26_E28_SYNC_2026-10-17.md)、E37の最新版は[軌道改修差分](docs/effects/E37_ORBITAL_UPDATE_2026-10-17.md)を参照。


## 採用版の全編制作環境（2026-10-23）

[再開手順](docs/production/ADOPTED_PREVIEW_RESUME.md) / [採用版ソース](previews/adopted/README.md)。ゲージ修正済みの13区間を起動・編集・録画できます。ブラウザー演出の同期であり、Swift本体の統合完了を意味しません。
