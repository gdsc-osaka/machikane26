# iPad 管理接続・セッション切替・参加QR

対象仕様: 全体repository PR #34 の head `f1fb7c208ec499d2bb51d3c22d2968547e0acf2d` および同PRが取り込んだ #36。全体repositoryのCIには変更を加えていません。

## 構成

- `/ws/device-control` はゲームとは独立し、固定clientIdと端末credentialを `CLIENT_HELLO` で認証。端末credentialはKeychainに保存し、URL・clientId・固定teamはUserDefaultsに保存。join URLやcredentialをログに出さない。
- 管理socketから正式な割当を受信するまでゲームsessionを新規作成しない。新しい割当versionは旧QRとゲーム接続・ゲーム進行を解除し、指定のsession/teamで既存 `/ws` に接続。ゲームのHELLOと最初のSTATE_SYNCで割当を照合してからCONNECTEDを報告する。
- 同じversion・同じ指示は既存進行を初期化しない。古いversionを無視し、同じversionの矛盾や異なるteamの指示を拒否する。旧socket callbackはgeneration、旧QR描画callbackはissueRequestIdで除外する。
- PR #34のゲームsocket `PARTICIPANT_JOIN_QR_SET` をURLを変更せずQR描画。期限・session・teamを確認し、QRのViewが可視になった後に管理socketからREADYを発行。QRが隠された場合・期限切れ・描画失敗はFAILEDとして報告。QRを読み取ったことは推測しない。明示ボタンで体験画面へ移れる。
- 管理socketまたはゲームsocketの一時切断を分離。管理socket断では旧QRを隠し、ゲームsocketの自動再接続を停止してから、管理再接続後の最新割当を待つ。保管していた古いsessionを優先しない。

## 端末設定

1. Server担当に管理接続の `wss://<server>/ws/device-control`、登録済み固定clientId・固定teamSlot・端末固有credentialを用意してもらう。credentialの登録・更新はServer担当の運用手順に従う。
2. iPadの端末設定「端末の管理接続」にURL、clientId、チーム、credentialを入力して「管理接続を開始」。URL・ID・teamは保存され、credentialはKeychainに保存される。既存の固定session接続は管理接続中に使用しない。
3. Staffが新sessionと切替を実行した後、認証・同期が成功すると自動でCONNECTED。Staff側でQR発行を行い、iPadに表示されればREADY。代表スマートフォンで読み取り正しいチームへ参加できることを確認し、スタッフ操作で体験画面へ戻す。
4. アプリを再起動すると保存済み端末設定で管理接続を復元し、Serverの最新割当を待つ。QRのURLは保存しないため、再起動時はStaffの新規QR発行が必要。

## 確認状況・残り

- 実装の分岐は `tests/ServerARConnection/DeviceControlPolicyTests.swift` で旧世代・同世代衝突・固定team・QR可視／期限・READY wireを検証する。既存 `ProductionTransportTests` はQR交換や旧team排除を検証する。

## リンク接続とチーム選択（結合確認待ち）

- 接続画面にHTTPSまたはWSSのServerリンクとA〜D選択を追加。管理パスは `/ws/device-control` へ正規化し、URL中の認証情報・クエリ・非暗号化HTTPは受け付けない。新しい端末IDは `anon_` とUUIDを組み合わせて端末内に保存し、管理／ゲーム両接続のdeviceTokenは空文字とする。IDは秘密情報ではなく認証ではない。
- 管理HELLO後、`AR_TEAM_CLAIM_REQUESTED` の結果を待ってからチームを変更する。占有中は使用者IDと割当世代を保持した確認ダイアログを出し、同意時だけその2値を添えて上書きを要求する。キャンセルや競合時は旧割当を維持する。旧世代の回答が戻った場合は再選択を求める。
- 再接続ではServerの現在の割当を優先する。別のiPadに上書きされていた場合は自動で取り返さず、接続設定での明示選択を待つ。旧管理接続の4000は恒久切断として扱い、ゲーム表示・QRもリセットする。
- claimの応答が10秒届かない場合は、既に確保が成功している可能性を考慮して管理接続を張り直す。Serverの現在割当を再取得し、要求先と異なれば再選択を案内する。上書き要求を自動で再送しない。古い接続世代・要求IDのタイムアウトは無視する。
- 既存credential方式は「高度な設定」に残し、Keychainの既存情報を維持する。参加者用QRの発行・READYは既存のServer割当と実際の同期を条件にする。直接ゲーム接続の旧設定は折りたたんで保持する。
- この機能はServer／Protocol側の匿名HELLO・claim対応が必要。旧Serverへ匿名接続することはできない。無認証のためIDは偽装可能であり、第三者による上書き操作を認証で防ぐ機能はない。

**検証状態:** このWindows環境にSwiftコンパイラ・iOS SDKはない。`tests/ServerARConnection/DeviceControlPolicyTests.swift` に追加したclaim envelope・競合世代・URL正規化のテストを含め、Swiftコンパイル、iPadでのダイアログ・再接続、実Serverとの結合は未実施。結合可能なServerとiPadを用いて、通常取得、占有拒否／キャンセル、確認後の上書き、スリープ復帰、通信断直後の再同期、参加者QRと旧credential接続を確認する。手動Swiftテストのコマンドは `../production-20261027/README.md` を参照。
- WindowsではSwift/iOSビルド・Playgrounds importを実行できないため、既存個人repoのmacOS Actions、iPad実機、PR #34の実Server/Workerdでの結合試験が別途必要。
- 特に管理WSの切断・再接続、途中での複数切替、ゲーム初回sync timeout、QR再発行／期限切れ、非同期描画や旧socketのcallback、背景復帰、4台のteam別QRと参加者スマホの実読み取り、Staff画面の4/4を実機で確認する。これは未確認であり完了とは扱わない。
- Staff Webの操作・Server本番D1 migration・端末登録・旧ACTIVE sessionの終了仕様は本iPad実装の範囲外。RA/DECはユーザー確認で「度・整数・RA 217／DEC -62」を採用。Server・参加者Webの度単位契約は main に入り、実通信・4台での確認は [Issue #49](https://github.com/gdsc-osaka/machikane26/issues/49) で追跡する。

## 復帰処理の追加確認（2026-11-02）

個人リポジトリの実機確認済み `04c2485` から、連続する inactive / background で復帰予定を消さない修正と未完了通知の多重送信防止を統合した。`scripts/test-reconnect-service.sh` は通信サービス本体と実状態機械を使い、URLSession境界をfixtureに置き換えて匿名・従来接続の復帰を検証する。

Swift SDKがないため、このブランチでのSwiftコンパイル・fixture実行・iPad実機での再確認は未実施。実機確認済みなのは元コミットの従来接続であり、今回の匿名接続を含む統合版ではない。時間同期は運用コードを維持し、fixture時のみネットワーク測定を止める。
