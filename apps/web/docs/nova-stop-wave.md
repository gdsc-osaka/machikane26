# Nova上映画面の停止波

## Web版から引き継いだこと

参加者Webの `StopWaveOverlay` / `stopWaveTime`（PR #55、クリア待ちはPR #77）を参照し、同じ `public/stop-wave/modules/E37-v7.js` とPNGを使う。素材の複製・新しい動画やSEの生成は行わない。横長の上映では `ar-aim-launch` を選び、地球が左、停止波が右へ抜ける。1920×1080のステージを画面に収め、縦横比を維持する。

PR #90 / #91のServer時刻同期を前提とする。最新mainから作成し、未マージPRへの依存はない。Server・共通Protocol・CIは変更しない。

## 通常の流れ

1. 同じPC・ブラウザプロファイルで `/staff/nova/control` と `/staff/nova/output` を開き、両方を同じ現在sessionに合わせる。操作窓は上映中も維持する。
2. 最終送信の段階で素材を先読みする。従来のStaff進行操作で停止波を予約する。Serverは押してから7秒後を開始時刻にする。その間にNovaがカウントダウン（Q05_COUNTDOWN）を喋り、「送信！」を開始時刻に合わせる（[自動進行](../../../docs/nova-automatic-progression.md)）。
3. Controlが既存のStaff STATE_SYNCから開始・終了時刻を受け取り、BroadcastChannelでOutputへ渡す。予約通知だけでは発射しない。
4. startedAtに停止波をNova画面上の水平HUDウィンドウへ表示する。シアンの枠が中央から素早く開き、背後のNova映像は継続する。発話AUTOのON/OFF、ローカルMP4の有無には依存しない。開始のためにQ05_EFFECTを手動再生する必要はない。
5. endsAtでHUDウィンドウを閉じる。長い予約でも元映像の15秒を引き伸ばさず、短い予約なら指定終了時刻で止める。
6. Q05_SUCCESS・エンディングはServerのgameClearedAtに従う。映像の終了からゲームクリアや次の台詞を勝手に確定しない。

映像は無音。音響PCのSE・BGM、Novaの発話、会場確認のルールを変更しない。

## 時計と途中復帰

NovaのStaff接続でも既存の `ClockSync` を使い、TIME_SYNCの最小往復測定を利用する。Controlの測定を `{serverTimeMs, browserTimeMs}` としてNova内部snapshotに付ける。browserTimeMsは `performance.timeOrigin + performance.now()`。同一originの別窓でも比較でき、OutputのOS時計にずれがあっても経過時間を計算できる。ゲーム状態が変わらなくても測定の改善をOutputへ送る。これは内部タブ通信のみの追加で、ServerのSTATE_SYNC schemaは変えない。

- リロード・再接続は現在のServer時刻からシークし、冒頭へ戻さない。
- 終了済みsnapshotからは過去の停止波を再演しない。
- Controlの接続断だけで受信済み予約を消さない。ただしStaffの対象session確認が失効した場合、またはNova Runと対象sessionが違う場合は表示を止める。
- 同一snapshotの重複で再スタートしない。新しいsessionの画面に旧sessionの映像を出さない。
- Controlの共通時刻レーン表示も、heartbeatごとに同じ補正時計で更新する。

## 停止・失敗時

Controlの停止、またはOutputのEscで映像を閉じる。同じ画面では、同じ予約のsnapshotが重複しても再表示しない。Serverや他端末の停止波を中止する要求は送らない。上映画面をリロードすると、まだ有効な予約は途中復帰の対象になる。

読み込み失敗時は案内と「上映画面を再読み込み」を表示する。ページを開き直して素材と現在の状態を取り直す。Shift+S / Shift+Oのスタッフ操作は映像より前に残す。

停止波は30fpsを上限に描画し、背後のNova Canvasも引き続き描画する。台詞・通信・進行の時計は止めない。非表示タブでは停止波の描画を止め、前面復帰で時刻を再評価する。同時描画の会場PCでの負荷は実機で確認する。

## ローカル検証

リポジトリ直下で実行する。

```powershell
npm ci
npm run build --workspace @machikane26/web
npm run typecheck --workspace @machikane26/web
npm test --workspace @machikane26/web
npm run lint --workspace @machikane26/web
# ブラウザー試験用。別ターミナルから下の試験を実行する
npm run start --workspace @machikane26/web -- --hostname 127.0.0.1 --port 8796
```

```powershell
$env:NOVA_TEST_URL = 'http://127.0.0.1:8796'
# Playwright付属Chromiumの代わりに、導入済みEdgeを使う場合
$env:NOVA_BROWSER_EXECUTABLE = Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'
node apps/web/e2e/nova-stop-wave.browser.mjs
```

ブラウザー試験はHTTP認証・Server状態をfixtureに置き換え、実際のNova Output・BroadcastChannel・E37素材を使う。予約待ち、横長HUDと画面外側のNova描画継続、途中リロード、endsAtでの終了、終了後の非再演、遠隔停止、Esc、読み込み・描画失敗と再読み込みを確認する。公開Serverへ接続しない。

2026-11-01: Web自動テスト83件、型チェック、本番ビルド、変更ファイルのlint、Edgeブラウザー試験が成功。全体lintにはmainから存在する `ArDeviceManagementPanel.tsx` の `react-hooks/set-state-in-effect` エラーとE37の未使用変数警告が残る。今回それらのファイルは変更しない。

実Serverの新規予約を含むNova通し試験、会場の投影機器・実NOVA/音響PC/AR/Hardware間の同期精度・負荷は未検証。今回のfixture試験をその成功として扱わない。
