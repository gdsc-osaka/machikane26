# 予約システム 設計

作成日: 2026-10-31。対象: 統合 Worker `machikane26` の `/reserve` と `/staff/reserve`。

開催は 2026-11-01〜11-03。公開期限は 2026-10-31 中。設計はこの期限に合わせて機能を削ってある。削った機能は「対象外」に列挙する。

## 目的

来場者が事前に時間枠と難易度を選んで予約し、当日は受付で予約番号を照合して入場する。運営は枠ごとのチーム編成を画面で把握し、チェックイン・代理予約・キャンセル・枠閉鎖を行う。

## 置き場所

LP (`machikane26LP`) は静的サイトのまま変更しない。予約機能は `machikane26` モノレポに追加する。別リポジトリは同じ Worker に同居できないため、これは構成上の要請でもある。

| 区分 | 場所 | 公開 URL |
|---|---|---|
| 参加者画面 | `apps/web/src/app/(reserve)/reserve/` | `https://machi26.gdgoc-osaka.jp/reserve` |
| スタッフ画面 | `apps/web/src/app/staff/reserve/` | `/staff/reserve` |
| API | game-server 側のハンドラ | `/api/reserve/*` |
| 編成ロジック | `apps/game-server/src/reservation/assign.ts` | — |
| Durable Object | `apps/game-server/src/durable-objects/reservation-desk.ts` | — |

LP 側の変更は `dist/index.html` の 1 行のみ。

```html
<meta name="reservation-url" content="https://machi26.gdgoc-osaka.jp/reserve">
```

この 1 行で、トップ・開催情報・最下部の 3 つの予約ボタンへ URL が反映される（`dist/app.js` の既存挙動）。

### Worker のルーティング

`wrangler.jsonc` の `assets.run_worker_first` は変更しない。`cloudflare/router.ts` には追加する。

この 2 つは別の層である。`run_worker_first` は「アセットより先に Worker を動かすパス」の指定で、既に `/api/*` を含むため変更不要。一方 `cloudflare/router.ts` は Worker 内で Next.js と game-server のどちらへ渡すかを決めており、`/api/*` を一括では渡さず列挙された正確なパスだけを game-server へ送る。したがって `/api/reserve` 系は `router.ts` に述語を追加しないと Next.js へ流れて 404 になる。

既存の `/staff` は `"use client"` のページで、静的アセットとして配信され、ブラウザから `/api/*` を叩いている。`/reserve` も同じ作りにする（クライアントコンポーネントが `/api/reserve/*` を fetch する）。こうすると参加者画面はアセットとして配信され、本番のアセット配信設定に手を入れずに済む。

サーバーコンポーネントで枠を描画しないのは SEO や初期表示のためではなく、公開当日に本番ルーティングを変更しないためである。

## 状態の持ち方

予約は「最後の 1 席を 2 人が同時に取る」競合が必ず発生する。これを単一の Durable Object `ReservationDesk`（インスタンス名 `desk` 固定）に集約して解決する。DO は単一スレッドで直列化されるため、空き確認と確保を 1 つの関数内で完結でき、ロックも楽観的並行制御も書かない。

D1 を使わない理由は、D1 に対話的トランザクションが無く、`batch()` と条件付き UPDATE による楽観ロックを自前で書く必要があるため。この期限で選ぶ実装ではない。KV は結果整合のため予約には使えない。

`wrangler.jsonc` に以下を追加する。

- `durable_objects.bindings` に `{ "name": "RESERVATION_DESK", "class_name": "ReservationDesk" }`
- `migrations` に `{ "tag": "v4", "new_sqlite_classes": ["ReservationDesk"] }`

規模は 3 日間で最大 1,152 名（48 枠 × 4 チーム席 × 6 名）。単一 DO の容量・スループットとして問題にならない。

永続化は既存 DO と同じく `ctx.storage` の key-value API を使う（`storage.get` / `put` / `delete` / `list`）。リポジトリ内に `storage.sql` の利用例は無く、新しい流儀を 1 箇所だけ持ち込まない。

## タイムテーブル

コード内の定数とする。固定表であり、DB 化は不要。

- 開催日: 2026-11-01、2026-11-02、2026-11-03
- 時間帯: 10:00 開始 〜 17:30 開始、30 分刻み（25 分の体験 + 5 分の入れ替え）
- 1 日 16 枠、全 48 枠
- 1 枠あたりのチーム席: 4
- 1 チームの最大人数: 6

`slotId` は `YYYYMMDD-HHMM` 形式（例: `20261101-1030`）とする。

昼休憩は設けない。48 枠すべてを稼働させる。スタッフ画面の「枠を閉じる」は、機材トラブルなど運用中の例外に備えた保険として持つ。

### タイムゾーン

Workers の実行時刻は UTC。開催時刻は JST。枠の定数は JST の壁時計として定義し、現在時刻との比較は UTC エポック秒に変換してから行う。`Date` のローカルタイムゾーン依存の API を使わない。

### 受付終了

枠の開始時刻の 5 分前を過ぎた枠は予約できない（空き状況で `×`、理由は「受付終了」）。過去の枠も同様。スタッフの代理予約はこの制限を受けない（現場で飛び込みを入れるため）。

### 予約の期限と端末ごと1件

予約は枠の開始から 10 分後に期限切れになる（遅れて来た組を受け入れる余裕）。判定はサーバーの時刻で行い、照会の応答に `expired` として返す。端末の時計は使わない。

期限内の予約は端末ごとに 1 件までとする（2026-11-02 追加）。ログインが無く「1 人」を見分けられないため、端末の `localStorage` に残った控えで判定するベストエフォートで、控えを消せば 2 件目も取れる。うっかりの二重予約と、時間を過ぎた予約が残って次の予約へ進めない問題を防ぐのが目的。

- 「別の時間に変更する」では、画面に出している予約の控えを `replaces: { reservationId, cancelToken }` として送る。確認画面で「いまの予約はキャンセルされます」と伝えた予約だけを送り、localStorage を読み直さない（別のタブが書き換えた控えを黙って取り消さないため）
- 通常の予約では `replaces` を送らない。送る前に localStorage の控えを照会し、期限内の予約があればその完了画面へ戻す（別のタブで予約済みの場合など）
- 控えが期限内で受付前 → 新しい予約と**入れ替える**。新しい席の確保と前の予約のキャンセルを DO の中で 1 回の書き込みにまとめ、新しい席が取れなければ前の予約は残る。同じ枠での入れ替えは前の席を先に空けてから割り当てる（空き状況はいまの席も数えるため、満席になった自分の枠は画面からは選べない。サーバー側の整合のための扱い）
- 控えが期限内で受付済み → `409 CHECKED_IN` で断る（受付済みは本人から取り消せないため）。期限が過ぎれば新しく予約できる
- 控えが期限切れ・キャンセル済み・照合できない → 無視して通常どおり予約する。期限切れの予約はそのまま残す
- スタッフの代理予約には適用しない

7 名以上の組は、あらかじめ 6 名以下のグループに分かれ、各グループの代表者がそれぞれの端末から予約する。

## 予約とゲーム入場の分離

予約システムは、ゲーム本体の認証経路を一切共有しない。

ゲームへの入場は `/join?token=...` の 1 経路のみで、スタッフが発行するチームごとの QR からしか入れない。`POST /api/auth/participant/join` がサーバー側でトークンを検証し（発行から 25 分で失効、1 チームにつき 1 台）、成功して初めて HttpOnly Cookie `machikane26_participant_access` が発行される。ゲームの `/ws` WebSocket はこの Cookie を検証する。`/teamA`〜`/teamD` は静的生成された器であり、Cookie 無しで直接開いても WebSocket を張れず `StageGuard` に止められる。

この分離を崩さないため、次を守る。

- 予約の完了画面から、`/join`・`/teamA`〜`/teamD`・その他ゲーム側の画面へリンクを置かない
- `reservationId` と `cancelToken` を、参加登録の QR トークンと混同できる形式にしない。どちらも相手側の API では一切受け付けない
- 予約の API (`/api/reserve/*`) は参加者 Cookie を読まないし、発行もしない

予約番号はゲームの入場資格ではなく、受付でスタッフが照合するための番号である。

## 難易度

`EASY` / `NORMAL` / `HARD` の 3 種。同一枠に複数難易度が混在してよい。難易度はチーム単位の属性であり、チームを最初に作った予約が決める。

## データモデル（DO の key-value storage）

枠を 1 つのレコードにまとめ、そのレコードだけで編成の判断が完結するようにする。1 予約の処理が 1 回の `get` と 1 回の `put` で済み、チーム人数のような導出値をどこにも二重に持たない。

| キー | 値 |
|---|---|
| `slot:<slotId>` | `SlotRecord` |
| `res:<reservationId>` | `{ slotId: string }` |

```ts
type Difficulty = "EASY" | "NORMAL" | "HARD";
type ReservationStatus = "booked" | "checked_in" | "cancelled";

interface SlotRecord {
  closed: boolean;
  teams: TeamRecord[];           // 最大 4。seatIndex の昇順
}

interface TeamRecord {
  teamId: string;
  seatIndex: number;             // 0..3
  difficulty: Difficulty;
  open: boolean;                 // true = 相席を受け入れる
  members: MemberRecord[];
}

interface MemberRecord {
  reservationId: string;
  partySize: number;
  status: ReservationStatus;
  cancelTokenHash: string;       // sha256Hex。生のトークンは保存しない
  createdAt: number;
  updatedAt: number;
}
```

`res:<reservationId>` は予約番号から枠を引くための不変のポインタで、`slotId` だけを持つ。予約の状態は `SlotRecord` の中だけにあり、2 箇所が食い違うことがない。

チームの現在人数は `members` のうち `status !== "cancelled"` の `partySize` の合計として求める。チーム側に人数を持たない。難易度は `TeamRecord` にのみ持ち、同一チーム内で難易度が食い違う状態を表現できないようにする。

キャンセルによってチームの人数が 0 になった場合、その `TeamRecord` を配列から取り除いてチーム席を解放する。0 にならない場合、`open` は変更しない。

空き状況の一覧は `storage.list({ prefix: "slot:" })` で読む。`slot:<slotId>` のレコードが無い枠は、まだ誰も予約していない空の枠として扱う（書き込み時に初めて作る）。

`reservationId` は読み上げと手入力に耐える形式とする。紛らわしい文字を除いた `ABCDEFGHJKMNPQRSTUVWXYZ23456789` の 31 文字から 6 文字。`crypto.getRandomValues` で生成し、`res:` キーが既にあれば引き直す。`cancelToken` は別に 32 バイトのランダム値を 16 進で表し、保存するのは `sha256Hex`（既存の `src/auth/tokens.ts`）によるハッシュのみ。予約番号から `cancelToken` を推測できない。

## 編成アルゴリズム

`assign.ts` に純関数として切り出し、DO から呼ぶ。I/O を持たないため単体テストできる。

```
assignTeam(slotState, partySize, difficulty) -> Assign | Reject

partySize < 1 または partySize > 6
    → Reject("6 名を超える場合は分けてご予約ください")

partySize <= 3:
    候補 = slotState.teams のうち
             difficulty が一致 かつ open かつ (capacity - filled) >= partySize
    候補があれば、残席が最も少ないものへ合流          ← best-fit
    候補が無ければ、空きチーム席へ新チーム (open = true)
    空きチーム席も無ければ → Reject("満席")

partySize >= 4:
    空きチーム席へ新チーム (open = false)             ← 単独チーム確定
    空きチーム席が無ければ → Reject("満席")
```

best-fit（残席が最も少ない所へ入れる）を採ることで、席が自然に詰まり、空きチーム席が温存される。「不人気な時間帯では 4 人程度のチームにまとまる」という運用上の希望は、別ルールを足さずこの挙動の帰結として満たされる。

`open` の意味を明示する。4 名以上の予約で作られたチームは `open = false` とし、後から他のグループが合流することはない。3 名以下の予約で作られたチームは `open = true` で、同難易度の 3 名以下の予約を受け入れる。結果として 2 名 + 2 名が 1 チーム 4 名になる一方、4 名のグループは 4 名のまま体験する。

キャンセルでチームが空になった場合、そのチーム行を削除してチーム席を解放する。空にならない場合、`open` の値は変更しない。

## API

すべて `Cache-Control: no-store`。

| メソッド | パス | 用途 |
|---|---|---|
| GET | `/api/reserve/availability?size=N&difficulty=D` | 全 48 枠について、その条件で予約可能かを返す |
| POST | `/api/reserve` | 予約する。body: `{ slotId, partySize, difficulty }` |
| GET | `/api/reserve/:id?token=...` | 予約の控えを取得する |
| POST | `/api/reserve/:id/cancel` | キャンセルする。body: `{ cancelToken }` |

`availability` の各枠は `{ slotId, state, remainingSeats }` を返す。

`state` は、問い合わせた `size` と `difficulty` の組でその枠を予約できるかを表す。

| state | 意味 |
|---|---|
| `open` | 予約できる |
| `few` | 予約できるが残りわずか（下の定義に該当） |
| `full` | その条件では入れない（空きチーム席が無く、合流できるチームも無い） |
| `closed` | スタッフが閉じた枠 |
| `past` | 受付終了（開始 5 分前を過ぎた） |

`remainingSeats` は「その条件の予約を今から受け入れられる人数の上限」とする。空きチーム席が 1 つ以上あれば最低 6、合流のみ可能な場合は合流先の最大残席数になる。枠全体の物理的な空席数ではない。来場者に見せるのはこの数と state だけで、他のチームの構成は見せない。

`few` は、空きチーム席が 0 で、かつ合流によってのみ予約できる状態とする。この定義なら「次に誰かが取ると埋まるかもしれない」という来場者への示唆として正しい。

スタッフ API も同じ `/api/reserve/` 配下に置き、`/api/reserve/staff/` で始める。`router.ts` の述語を 1 つで済ませ、ハンドラを 1 モジュールにまとめるため。認証は既存のスタッフ Cookie（`machikane26_staff_session`）を `http/admin.ts` と同じ要領で検証する。認証の仕組みは新規に作らない。

| メソッド | パス | 用途 |
|---|---|---|
| GET | `/api/reserve/staff/day?date=YYYY-MM-DD` | その日の全枠とチーム構成 |
| POST | `/api/reserve/staff/check-in` | チェックイン |
| POST | `/api/reserve/staff/cancel` | スタッフによるキャンセル（トークン不要） |
| POST | `/api/reserve/staff/book` | 代理予約（受付終了の制限を受けない） |
| POST | `/api/reserve/staff/slot` | 枠を閉じる / 開ける |

枠を閉じても、その枠の既存の予約は消さない。閉鎖は新規予約の受け入れを止めるだけで、既に予約した人の扱い（別枠への振り替えか返金か）は現場の判断に委ねる。スタッフ画面は閉じた枠の既存予約を引き続き表示する。自動で連絡する手段は持たない（連絡先を取得していないため）。

## 画面

### 参加者

1. `/reserve` — 人数（1〜6）と難易度を選ぶ。この時点では枠を見せない。
2. 選択後、`availability` を取得し、**全枠を一覧で `◯ / 残りわずか / ×` 表示**する。`×` には理由を添える（満席 / 受付終了 / 本日は終了）。日付でタブを切る。
3. 枠をタップ → 確認 → `POST /api/reserve`。
4. 完了画面 — **予約番号**、日時、難易度、人数、および次の 2 点を目立つ形で表示する。
   - 「料金は当日、受付でお支払いください」
   - 「来られなくなった場合は、必ずこの画面からキャンセルしてください」

   キャンセルボタンと「別の時間に変更する」ボタンを置く。変更は上の入れ替えで行う。受付済みで期限内なら変更・キャンセルとも出さず、期限切れ・キャンセル済みなら「新しく予約する」を出す。`localStorage` に `{ reservationId, cancelToken }` を保存し、再訪時は `/reserve` から完了画面へ復帰できるようにする。`localStorage` が使えない環境でも予約自体は成立するため、画面には予約番号を必ず文字として表示する。

LP と同じ宇宙観測研究室の世界観に揃える。ただし今回は可読性と操作の確実性を優先し、LP のローディング演出や星空キャンバスは持ち込まない。

### スタッフ `/staff/reserve`

既存の `StaffAuthGate` をそのまま使う。認証の仕組みは新規に作らない。

- その日の枠を時系列に並べ、各枠の 4 つのチーム席の中身（難易度・人数・予約番号・状態）を表示する
- 予約番号の入力でチェックイン
- 代理予約（飛び込み客をその場で入れる）
- キャンセル（無断不来を含む）
- 枠を閉じる / 開ける

自動更新は 15 秒間隔のポーリングとする。WebSocket は使わない。予約はゲーム進行と違い秒単位の即時性を要さず、既存のゲーム用 WebSocket に相乗りすると障害の影響範囲が広がるため。

## エラー処理

- 枠確保の競合 → `409` を返し、画面は空き状況を取り直して再選択させる
- 不正な `cancelToken` → `404` を返す（予約の存在自体を漏らさない）
- `POST /api/reserve` の二重送信 → 送信中はボタンを無効化する。サーバ側では重複を能動的に検出しない（二重予約はスタッフ画面でキャンセルできる）
- DO 障害 → 参加者画面に「現在オンライン予約を受け付けられません。会場受付へお越しください」と表示する。紙の受付へ退避できることを運用の前提とする

個人情報を一切取得しないため、保持・削除ポリシーの検討は不要。

## テスト

- `assignTeam` の純関数テスト。境界は 6 名、7 名、0 名、チーム席 4 つが埋まった状態、同難易度の合流、難易度不一致で合流しないこと、best-fit の選択順、`open = false` のチームへ合流しないこと
- DO の往復テスト。予約 → 控え取得 → キャンセル → 同じ枠が再び空くこと
- 受付終了判定のテスト。JST 境界と、スタッフ代理予約が制限を受けないこと
- 既存の `cloudflare/tests` と同じ `node --test` の流儀に合わせる
- デプロイ後に本番 URL で 1 予約を通し、スタッフ画面で見えることとキャンセルできることを確認する

## 対象外

次は今回作らない。

- QR コード（予約番号の手入力で足りる）
- メール送信および氏名・連絡先の取得
- 多言語対応
- 予約の集計・分析画面
