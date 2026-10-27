// packages/protocol/schemas/common.schema.json の $defs に対応する型。
//
// 正本はスキーマで、ここはそれをTypeScriptから使うための写し。
// 仕様を変えるときはスキーマを先に直し、ここを追従させる。逆をやらない。

/** common.schema.json#/$defs/teamId */
export type TeamId = "A" | "B" | "C" | "D";

/** common.schema.json#/$defs/phase */
export type Phase =
  | "OBSERVATION"
  | "ANALYSIS"
  | "INTERFERENCE"
  | "FINAL_TRANSMISSION"
  | "FINISHED";

/** common.schema.json#/$defs/sessionStatus */
export type SessionStatus = "WAITING" | "ACTIVE" | "FINISHED";

/** common.schema.json#/$defs/teamResult */
export type TeamResult = "CLEARED" | "NOT_CLEARED" | null;

/** common.schema.json#/$defs/clientRole */
export type ClientRole = "PARTICIPANT_WEB" | "STAFF_WEB" | "AR" | "HARDWARE";

/**
 * common.schema.json#/$defs/measurementValue
 *
 * wavelength と sync の具体型が確定するまでの暫定。string も許される。
 *
 * 具体型は #26 で確定した（wavelength は 450/420/590/640、sensitivity は
 * Low/Mid/High/Max）。この型と `sync` という名前は #26 のマージ後に
 * 差し替える。それまでは暫定型のまま読む。
 */
export type MeasurementValue = string | number | null;

/**
 * common.schema.json#/$defs/coordinates
 *
 * ra は 0〜23、dec は 0〜90 の整数。範囲はスキーマ側で検証する。
 */
export interface Coordinates {
  ra: number;
  dec: number;
}

/** common.schema.json#/$defs/id — ^[A-Za-z0-9_-]+$ で最大64文字 */
export type ProtocolId = string;

/** common.schema.json#/$defs/timestamp — ISO 8601 */
export type Timestamp = string;
