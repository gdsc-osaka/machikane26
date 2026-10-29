# ts-contracts

`packages/protocol` の通信仕様を、web / game-server などの TypeScript から使うための型と受信検証です。

正本は `packages/protocol/schemas` の JSON Schema です。このパッケージの `src/generated` はそこから生成したもので、手で編集しません。

## 使い方

```ts
import { parseMessage, type Message, type ParticipantStateSyncPayload } from "@machikane26/ts-contracts";

const result = parseMessage(event.data); // JSON として読み、websocket-message.schema.json で検証
if (result.ok && result.message.type === "STATE_SYNC") {
  result.message.payload; // StateSyncPayload に絞り込まれる
}
```

- `Message` … type で絞り込める全 message の union
- `PayloadByType["COORDINATES_SUBMITTED"]` … type ごとの payload 型
- `isMessage(data)` / `parseMessage(raw)` … Schema による検証

## Schema を変えたとき

```bash
npm run generate --workspace @machikane26/ts-contracts   # src/generated を作り直す
npm run check    --workspace @machikane26/ts-contracts   # 生成物が Schema と一致しているか
npm test         --workspace @machikane26/ts-contracts   # message-catalog の例で検証を確かめる
```

## 生成のしくみ

Schema は「Envelope 1つ + type ごとの if/then で payload を切り替える」形のため、汎用の型生成ツールでは type と payload の対応が失われます。`scripts/generate.mjs` は次の3つを出力します。

| ファイル | 中身 |
|---|---|
| `src/generated/types.ts` | 各 Schema の `$defs` を変換した型と、allOf の if/then から作った `PayloadByType`（type → payload） |
| `src/generated/validate-message.js` | Ajv の standalone 出力。実行時に eval せず、外部モジュールも読まないのでブラウザでそのまま動く |
| `src/generated/validate-message.d.ts` | 上の型宣言 |

`format` の `uuid` / `date-time` は standalone に埋め込めるよう正規表現で定義しています。

生成対象は`websocket-message.schema.json`から読み取ります。AR管理の3メッセージも[device-control.schema.json](../protocol/schemas/device-control.schema.json)から生成し、手書き型で複製しません。`x-transport`・`x-client-message-types`は生成・経路識別用のmetadataであり、payloadの検証条件としては扱いません。

Server側の生成型・validatorは[game-serverの生成先](../../apps/game-server/src/protocol/generated/messages.ts)にあり、`npm run protocol:generate --workspace machikane26-game-server`で再生成します。管理RESULTはrequestIdを持ちstateVersionを持たないため、Server側の送信方向の生成ではSchemaの`x-client-message-types`も参照し、stateVersionの不在だけでclient送信と判定しません。
