# Machikane26Sound

音響制御用 C# アプリケーションです。.NET 10 (`net10.0-windows`) および NAudio (WASAPI) を使用して、WebSocket 経由で受信した Game Server のイベントと時刻同期に合わせて各種 BGM / 効果音を再生します。

---

## 必要環境

- **OS**: Windows 10 / 11 (x64)
- **ランタイム**:
  - GitHub Actions の自己完結型（`self_contained: true`、既定）ビルドを利用する場合、.NET ランタイムの事前インストールは不要です。
  - フレームワーク依存ビルド（`self_contained: false`）または開発環境の場合は、.NET 10 デスクトップランタイム（または SDK）が必要です。

---

## セットアップ手順

### 1. 設定ファイル（.env）の作成
実行ファイル（`Machikane26Sound.exe`）と同じフォルダに `.env.example` をコピーして `.env` を作成し、接続先サーバーとトークンを設定します。

```ini
GAME_SERVER_URL=ws://localhost:8787/ws/hardware
DEVICE_TOKEN=your-hardware-device-token
SOUND_OUTPUT_OFFSET_MS=0
```

### 2. 音声ファイルの配置
以下の 7 つの音声ファイル（`.wav`）を、**`Machikane26Sound.exe` と同じフォルダ**に配置してください。

| ファイル名 | 用途 |
|---|---|
| `bgm_normal.wav` | 通常時 BGM（ループ再生） |
| `bgm_warning.wav` | 妨害警告時 BGM（ループ再生） |
| `warning.wav` | 警告音（妨害発生時） |
| `stopwave1.wav` | 停止波音（カウントダウン中） |
| `success.wav` | ゲームクリア成功音 |
| `success_all.wav` | 全チーム成功音 |
| `success_team_noise_remove.wav` | チーム別ノイズ除去成功音 |

> [!NOTE]
> BGM ファイル（`bgm_*.wav`）が存在しない場合でも、エラーログを出力した上で効果音再生および通信機能は動作を継続します。

---

## 起動方法

1. Game Server が稼働していることを確認します。
2. `Machikane26Sound.exe` を実行します（ダブルクリックまたはコマンドプロンプト/PowerShellから起動）。
3. コンソールにサーバーとの時計同期ログ（例: `Clock: this PC is ... ms off the Server`）が表示され、接続が確立されます。
