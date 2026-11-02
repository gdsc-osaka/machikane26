# iPadの接続案内

スタッフ画面の「iPadの接続」に表示される管理URLをiPadのARアプリへ入力し、iPad側でチームA〜Dを選ぶ。通常の接続に端末用トークンの発行は不要。使用中のチームを別のiPadで選んだ場合は、iPadの確認画面で上書きを承認して初めて引き継ぐ。

参加者用QRの発行と表示は、従来どおりセッション管理画面で確認する。端末用の認証情報を使っている旧端末は、折りたたんだ「旧方式の端末設定」から引き続き管理できる。

この画面の通常運用には、無認証のAR管理接続とチーム選択を実装したServer・対応するiPad版が必要。先に片側だけ公開すると、案内どおりに接続できない。Staff画面自体の認証と参加者用QRの方式は変更しない。

## ローカル画面確認

リポジトリ直下から、次の2つを別々のPowerShellで実行する。モック表示のため公開Serverへの接続や操作は行わない。

```powershell
$env:NEXT_PUBLIC_STAFF_MODE='mock'
npm run dev --workspace @machikane26/web -- --hostname 127.0.0.1 --port 8797
```

```powershell
$env:AR_GUIDE_BROWSER_EXECUTABLE=Join-Path ${env:ProgramFiles(x86)} 'Microsoft/Edge/Application/msedge.exe'
node apps/web/e2e/ar-tablet-guide.browser.mjs
```

実際のiPadは接続先に `wss://` が必要。ローカルの `ws://` 表示はブラウザーfixture用で、実機接続の確認ではない。Serverとの一体動作・iPadの復帰・参加者QRは別途、独立環境と実機で確認する。
