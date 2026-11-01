# Android AR 開発環境のセットアップ

Status: Review（2026-10-31）

この手順は、別の Windows デスクトップで Unity プロジェクトを開き、エディターで演出を確認するためのものです。移行元では Windows 11 x64 で確認しています。Android 実機での動作は別途検証が必要です。

## 必要なもの

| 項目 | バージョン・内容 |
|---|---|
| リポジトリ | Git と、このリポジトリへの GitHub アクセス権 |
| Unity Hub | Unity アカウントとライセンス。移行元の Hub は 3.21.3 |
| Unity Editor | **6000.6.3f1**（リビジョン `45d8eee7de74`）。[Unity公式ダウンロードアーカイブ](https://unity.com/ja/releases/editor/archive)から指定してインストール |
| Android ビルド | Unity Hub の **Android Build Support**、その配下の **Android SDK & NDK Tools** と **OpenJDK** |
| 主な Unity パッケージ | AR Foundation 6.6.2、ARCore XR Plugin 6.6.2、URP 17.6.0、Input System 1.20.0、Unity AI Assistant 2.21.0-pre.2。初回起動時に `Packages/manifest.json` と `Packages/packages-lock.json` から復元される |
| 実機確認 | ARCore 対応の Android 端末、USB ケーブル、開発者向けオプションと USB デバッグ。プロジェクトの最低 API は 26、対象 CPU は ARM64 |

パッケージの初回取得にはインターネット接続が必要です。Unity でプロジェクトを開くだけなら Node.js、Android Studio、別途インストールした JDK は必須ではありません。Android の SDK・NDK・JDK は [Unity Hub からインストール](https://docs.unity3d.com/6000.6/Documentation/Manual/android-sdksetup.html)してください。

## 1. コードを取得して開く

PowerShell で、作業用フォルダにリポジトリを取得します。認証を求められた場合は、その PC で GitHub へのアクセスを設定してください。

```powershell
git clone --branch feat/ar-android-ui https://github.com/gdsc-osaka/machikane26.git
cd machikane26
git log -1 --oneline
```

すでにクローンがある場合は、未保存の変更を確認したうえで `git fetch origin`、`git switch feat/ar-android-ui`、`git pull --ff-only` を実行します。ローカルにブランチがまだない場合は `git switch --track origin/feat/ar-android-ui` を使えます。

1. Unity Hub の **Add / Add project from disk** で、リポジトリ内の **`apps/ar-android`** を追加します。リポジトリのルートを Unity プロジェクトとして選ばないでください。
2. Editor **6000.6.3f1** で開き、初回インポートとコンパイルの完了を待ちます。`Library/` などの生成物は各 PC で作成され、Git では共有しません。
3. `Assets/Scenes/SampleScene.unity` を開きます。`File > Build Profiles` で Android を選択して有効化します。プラットフォーム切り替え時は再インポートが発生します。
4. Console にコンパイルエラーがないことを確認します。通信先が未設定・停止中の場合、接続警告や `OFFLINE` が出ることはありますが、オフラインの演出確認は可能です。

Unity プロジェクト、参照画像、XR Simulation 用の環境 Prefab、シェーダー、停止波素材、Editor プレビュー用動画は Git に含まれます。`../ar-ios/MachikaneAR.swiftpm` は iOS 版の参照元です。

## 2. Unity Editor で演出を確認する

1. `SampleScene` を開いて Play します。XR Simulation は **仮想空間のマーカー**を使うため、PC のカメラに紙を映す操作ではありません。
2. Game ビューを選び、右クリックを押しながらマウスと `W` `A` `S` `D`、`Q` `E` で仮想カメラを動かし、床の画像全体が入る距離で向けます。認識すると未知物質が現れ、`AZ` / `EL` が表示されます。
3. 左下の `FILTER` を開き、色のノードを約1.35秒長押しします。Editor のキーボード確認では、レールを開いて `1`＝赤、`2`＝青、`3`＝赤＋青を長押しできます。
4. Game ビューで `F1`、または `MachikaneAR > Toggle Staff Emergency Mode` からスタッフメニューを開き、`Next` で干渉・解除・最終送信まで進められます。`Next` / `Reset` はオフライン演出確認に切り替わります。停止波の開始後はメニューを閉じると HUD が見えます。

Editor の停止波は、iOS 版と同じ描画から生成した `tools/stopwave/adopted-scene.mp4` を使います。Android は同梱の HTML / JavaScript を WebView で描画します。動画は Editor 専用で、Android APK には入りません。動画の再生成が必要な場合のみ Node.js、Chrome、libx264 対応 ffmpeg が必要です。再生成スクリプトは既存の出力を上書きしないため、元の動画を退避してから Unity プロジェクトフォルダ（`apps/ar-android`）で `node tools/stopwave/render-video.mjs` を実行してください。実行ファイルの場所は `CHROME_PATH` と `FFMPEG_PATH` で指定できます。

再生中のスクリプト再コンパイルで XR Simulation が停止する場合は Play を止め、コンパイル完了後に再開します。再開後も検出できない場合は、[トラッキング設計の対処手順](design/ar-tracking-design.md)を参照してください。

## 3. 接続設定と秘密情報

オフライン演出の確認にはサーバー接続やトークンは不要です。実サーバーに接続する場合は、対象環境の URL、登録済み端末の Client ID・Device Token・割当情報を別途用意します。共有中のセッションに対してデバッグ用の強制進行やリセットを行わず、独立した試験セッションを使ってください。

Editor 用のローカル設定は、Unity プロジェクト直下の `secrets.example.json` を同じ場所に `secrets.json` としてコピーし、値を自分の試験環境に合わせて編集できます。`secrets.json` は Git 管理外で、別 PC へは push されません。手動設定済みの PlayerPrefs がある場合は、そちらが優先されます。Android 実機ではアプリ右上の端末設定から入力できます。詳細は [通信仕様](specifications/protocol-integration.md) を参照してください。

Device Token や実際の認証情報を Git、チャット、設定例に記載しないでください。

## 4. Unity MCP を使う場合

この節は任意です。今回動作確認した構成は、プロジェクトの Unity AI Assistant に含まれる **Unity MCP Server** と、各 PC の Unity relay を使っています。Antigravity の Unity スキル用プラグインと MCP サーバーは別のものです。

1. Unity プロジェクトを一度開き、パッケージ取得とコンパイルを終えます。
2. Unity の `Edit > Project Settings > AI > Unity MCP Server` で MCP Server を有効化し、必要な接続許可を行います。Unity は relay をユーザーフォルダの `.unity/relay/` に用意します。MCP を使う間は対象プロジェクトを Unity で開いておきます。
3. リポジトリルートで以下を実行し、**そのデスクトップ自身の** relay と Unity プロジェクトのパスを確認します。別 PC のユーザー名や絶対パスを流用しないでください。

```powershell
$unityRelayPath = (Join-Path $env:USERPROFILE '.unity/relay/relay_win.exe').Replace('\', '/')
$unityProjectPath = (Resolve-Path -LiteralPath 'apps/ar-android').Path.Replace('\', '/')
if (-not (Test-Path -LiteralPath $unityRelayPath)) { throw 'Unity relay がありません。Unity のパッケージ読込と MCP 設定を確認してください。' }
@{ mcpServers = @{ 'unity-mcp' = @{ command = $unityRelayPath; args = @('--mcp', '--project-path', $unityProjectPath) } } } | ConvertTo-Json -Depth 5
```

### Antigravity

出力された `unity-mcp` エントリーを、その PC の `~/.gemini/antigravity/mcp_config.json` の `mcpServers` に追加します。ファイルにほかの設定がある場合は全体を上書きせず、エントリーを統合してください。Antigravity を再起動し、Unity の状態取得などのツールが使えることを確認します。

Unity のスキルも必要であれば、[Unity公式の Antigravity プラグイン手順](https://docs.unity.com/en-us/ai/unity-plugin/antigravity)に従って別途導入できます。スキルの導入だけでは、上記の MCP 接続設定が完了したとは限りません。

### Codex

Codex から同じ relay を使う場合は、その PC のユーザー設定 `~/.codex/config.toml`、または信頼したリポジトリの `.codex/config.toml` に、上記で確認した2つのパスを埋めて追加します。既存設定は消さないでください。

```toml
[mcp_servers.unity-mcp]
command = "RELAY_PATH_FROM_POWERSHELL"
args = ["--mcp", "--project-path", "UNITY_PROJECT_PATH_FROM_POWERSHELL"]
```

設定後は Codex を再起動し、Unity を開いた状態で MCP 接続を確認します。プロジェクト用設定は、Codex でそのプロジェクトを信頼した場合に読み込まれます。PC 固有のパスを含む `.codex/config.toml` は Git にコミットしないでください。設定形式は [OpenAI公式のMCP設定](https://developers.openai.com/codex/mcp)を参照できます。

Unity は AI Assistant 内蔵 MCP Server を非推奨とし、Unity CLI の `unity mcp` への移行を案内しています。今回の relay 方式は現行プロジェクトで確認済みですが、CLI 方式はこのプロジェクトでは未検証です。移行時は [Unity公式の移行手順](https://docs.unity.com/en-us/unity-cli/replace-mcp-server-unity-cli)を確認し、必要なパッケージ追加を別途評価してください。

## 5. Android 端末で確認する

1. 端末で開発者向けオプションと USB デバッグを有効にして接続します。
2. Unity の `File > Build Profiles` で Android を有効にし、Scene List に `Assets/Scenes/SampleScene.unity` があることを確認します。
3. `Build And Run` を実行して端末にインストールし、カメラの利用を許可します。端末側に ARCore 対応環境が必要です。
4. 実際の床マーカーで、追跡・未知物質・フィルター・干渉・停止波・画面回転を確認します。通信試験は接続先と試験セッションを確認してから行います。

現時点で、前回の演出変更は Unity Editor まで確認済みで、Android ビルドと実機表示は未確認です。[残タスク](TODO.md)に記録しています。

## 任意のローカルテスト

Windows に Visual Studio / Build Tools の C# コンパイラがある場合は、Unity プロジェクトフォルダで `./tests/visual/run.ps1` を実行できます。描画 Presenter のロジックを Unity 境界のスタブと組み合わせて検証するもので、実 GPU、WebView、ARCore、Android ビルドの代わりにはなりません。
