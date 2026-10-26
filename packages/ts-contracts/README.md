# ts-contracts

`packages/protocol` の仕様をweb / game-server / hardwareから利用するためのTypeScript型やZod schemaの配置先です。

このcheckoutでは共有packageの実装はまだなく、重複する手書き型は置いていません。現在使える生成型・validatorは[game-serverの生成先](../../apps/game-server/src/protocol/generated/messages.ts)にあり、`npm run protocol:generate --workspace machikane26-game-server`で生成します。

AR管理の3メッセージは[Schema](../protocol/schemas/device-control.schema.json)・[通信契約](../protocol/docs/message-catalog.md)・JSON例として確定済みです。#26側の共有生成packageを統合するときもこのSchemaを入力に含めて生成し、手書き型で複製しません。管理RESULTはrequestIdを持ちstateVersionを持たないため、送信方向はSchemaの`x-client-message-types`も参照し、stateVersionの不在だけでclient送信と判定しないでください。
