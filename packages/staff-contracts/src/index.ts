// packages/protocol のスキーマに対応するTypeScriptの型。
//
// 正本は packages/protocol/schemas の JSON Schema。
// web / game-server / hardware がここを import して同じ形を使う。
//
// ここは手で書いている。スキーマから生成していないので、スキーマを変えたら
// 手で追従する必要があり、放っておくとずれる。game-server 側は
// scripts/generate-protocol.mjs が src/protocol/generated へ生成しており、
// 同じスキーマから2系統の型がある状態。将来どちらかへ寄せたい。
//
// 2026-10-26 時点でずれているもの:
//   sync / MeasurementValue  →  #26 で sensitivity と4択のenumに確定済み。
//                               #26 のマージ後にここを直す。

export * from "./common";
export * from "./state-sync";
// Staff HTTP API contracts, maintained separately from the WebSocket schemas.
export * from "./session-management";
export * from "./hardware";
