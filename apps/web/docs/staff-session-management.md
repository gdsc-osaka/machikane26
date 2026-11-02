# Staffセッション管理

`/staff`の「セッション管理」から、ログイン、新sessionの準備、旧sessionを終了する切替、A〜Dの進捗確認・再試行を行う。`/staff/cue`も同じServer上の現在sessionへ追従する。各ARの新session接続が確認されると、そのチームの参加QRを自動発行する。

## 接続と認証

- 既定は同一originの実Server。未認証で`/staff`または`/staff/cue`を開くと、#52の`/staff/login`へ進む。CookieはServerがHttpOnlyで発行し、フロントにtokenを保存しない。
- 認証・ログアウト・期限切れ・失効検出は#52の`StaffAuthGate`へ統一する。認証確認に成功してから`StaffSessionProvider`を起動し、管理APIの401も同じログイン画面へ戻す。旧Basic認証と開発用fixture Cookieは使わない。
- ローカルでは`NEXT_PUBLIC_GAME_SERVER_WS_URL=ws://localhost:8788/ws`を設定すると、`next dev`がStaffのHTTP APIも同じServerへ中継する。旧名`NEXT_PUBLIC_GAME_SERVER_URL`も読み取る。`NEXT_PUBLIC_SESSION_ID`はStaffでは使わない。
- モック画面を使うときだけ`NEXT_PUBLIC_STAFF_MODE=mock`を明示する。モックから実Serverの準備・切替操作は行わない。ローカルの固定fixture Cookie自動発行は廃止した。

画面構成だけ確認する場合は、リポジトリのルートで次を実行し、`http://localhost:3000/staff`を開く。Server起動やログインは不要。セッション管理欄は固定サンプルを表示し、準備・切替ボタンは無効になる。既存のチーム操作・cueはローカルのモックで動く。

```powershell
$env:NEXT_PUBLIC_STAFF_MODE = "mock"
npm.cmd run dev --workspace @machikane26/web
```

実Server接続へ戻すときは開発サーバーを停止し、`Remove-Item Env:NEXT_PUBLIC_STAFF_MODE -ErrorAction SilentlyContinue`を実行してから起動し直す。`.env.local`にも同じ設定があれば削除する。

## 表示と復帰

- `GET /api/admin/session-management`を2秒間隔で取得する。現在のsession、会場共通の準備済みsession、現在の切替進捗を復元する。ブラウザを閉じてもServer側の操作は失われない。
- 準備は`POST /api/admin/sessions/next`。別端末から同時操作しても同じ準備を共有する。現在のゲーム・AR接続を変更しない。
- 切替は現在・次のsessionを確認してから実行する。別スタッフが先に操作した場合は`expectedCurrentSwitchId`の照合で拒否される。未完了切替を置き換える場合は確認欄に明示する。
- 受付結果が不明なHTTP要求は同じrequestIdで再送する。受付済みの切替はswitchIdを指定したretry APIで再開する。新しいsessionや割当世代を作り直さない。
- Server状態の取得失敗、認証切れ、session終了、切替途中にはゲーム操作を停止する。切替後は旧ゲームsocketを閉じ、session単位の表示・フォーム・キュー履歴を入れ替える。
- 接続情報がないことを「全接続OK」と表示しない。ARの管理接続・ゲーム接続・QR発行可否はセッション管理欄で確認する。

## QRの自動発行

- 対象sessionが現在の切替先で `WAITING` のとき、DeviceManagerが割当・ARのCONNECTED報告・Server自身のゲーム接続を照合し、QR発行可能になったteamから順に既存の `PARTICIPANT_JOIN_QR_REQUESTED { teamId }` をStaff WebSocketで送る。
- requestIdはsessionStorageに切替ID・割当version・team単位で保持する。同じ発行の再試行では同じIDを使い、通信結果が不明でも新しいQRで有効な参加コードを不用意に失効させない。
- 複数のStaff画面から同時に要求されても、ServerがQR発行を直列化し、登録ARに有効なQRがあれば新しい要求を拒否する。再発行できるのは、ARのQR表示失敗・表示不能・期限切れ、またはServer側の配信失敗が確認された場合だけ。
- Serverはjoin URLを対象teamのARだけへ送り、Staff WebにはURL・join codeを返さない。画面はDeviceManagerの最新発行IDとARのREADY報告をポーリングし、QR送信済み・表示待ち・表示完了を区別する。
- QR要求の通信エラーは対象teamのカードに表示する。後続のServer状態で今回または別Staffによる発行が確認できたらエラーを解消し、ARの現在状態を表示する。再発行の失敗は、前のQRが残っているだけでは成功扱いにしない。
- QR表示の失敗・期限切れ・Serverが検出した配信失敗はteamカードの操作から再発行する。再発行は新requestIdで行い、正常表示中のQRは自動で置き換えない。送信に失敗したQRは再接続のCONNECTEDだけでは復旧済みとしない。
- 発行・再試行・再発行のボタンと送信処理は同じ準備中判定を使い、現在の切替先がWAITINGの場合だけ操作できる。ACTIVE・FINISHEDや置換済みの切替ではボタンを表示しない。
- READYは切替・QR表示の準備状況を示す。ゲーム開始は別のスタッフ操作で、全端末のREADYは待たない。少なくとも1組、同じteamの参加者WebとARが現在ゲーム接続していることはServerが開始要求時に確認する。条件を満たさない場合は理由を表示し、接続後に再試行する。

APIとDOの保存キーは[Server手順](../../game-server/docs/session-switch.md)を参照。DB migration・WebSocket protocolの追加はない。

## 参加者端末の再登録（救済QR）

参加者がシークレットモードのウィンドウを閉じた・端末を替えたなどで参加者Cookieを失うと、ARのQRは使用済みのため読み直しても登録できない（ゲーム開始後はARのQRも再発行できない）。その場合は「チーム状況」（`/staff/teams`）の「参加者端末の再登録」を使う。

- teamのボタン → 確認 → `POST /api/admin/sessions/{sessionId}/teams/{teamId}/participant-rescue` で、そのteam用のjoin URL（5分有効）を受け取り、Staff画面にQRとして出す（`ParticipantRescuePanel`）。ARには出さない。
- 現在の回が `WAITING` / `ACTIVE` のときだけ押せる。一度も参加登録していないteamは `TEAM_NOT_JOINED` で拒否される（最初の登録は上のARのQRで行う）。
- 読み取ると旧端末の登録は失効し、旧端末がまだ開いていれば「参加登録が切り替わりました」になる。進行はServerにあるので、新しい端末は現在の段階から続けられる。
- QRは期限が来たら画面から消える。押すたびに新しいcodeになり、前に出したQRは使えなくなる。

## 検証

Serverの`npm test`、`npm run typecheck`、`tests/device-switch-integration.mjs`に加え、Webで次を実行する。

```powershell
npm run typecheck
npm run lint
npm run build
npm run test:staff
```

ブラウザ試験は、専用ローカルD1へmigrationを適用し、共有問題設定を1行登録してから、`apps/game-server`で`npm run dev:test`を起動する。設定がないと`POST /api/admin/sessions/next`は`PUZZLE_CONFIG_MISSING`で409になる。次に上記WS URLを指定したWebをlocalhost:3000で起動し、`npm run test:staff:browser`を実行する。Chromeを使う場合は`$env:PLAYWRIGHT_CHROMIUM_CHANNEL = 'chrome'`。専用ローカルD1のA〜D端末登録を書き換えるため、通常開発用・本番のDBを接続しない。

```powershell
# apps/game-server で実行。値はローカル試験専用。
npx wrangler d1 migrations apply game-server-db --local --config tests/wrangler.jsonc --persist-to .wrangler/integration-tests
npx wrangler d1 execute game-server-db --local --config tests/wrangler.jsonc --persist-to .wrangler/integration-tests --command "INSERT OR IGNORE INTO game_puzzle_configs (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec) VALUES (1, 210, 590, 'High', 200, -25)"
```

ブラウザ試験は、ログイン、別スタッフ端末との準備共有、再読込、切替確認・キャンセル、未完了切替の置換、cueの新session追従、ログアウト、412×915・393×759での表示を確認する。実ARのCONNECTED・QR描画は実機試験で別途確認する。
