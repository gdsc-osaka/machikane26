/**
 * モック Server だけが使う正解。
 *
 * 本物の正解は Game Server の D1（team_puzzle_configs）にだけあり、参加者 Web には届かない。
 * ここは画面の通し確認のための仮の値。座標は AR（iOS）のモックと同じ RA 12 / DEC 35 にしている。
 */
export const mockPuzzle = {
  /** 小謎の、物質がいちばん強く輝く角度（Yaw） */
  observationYaw: 210,
  /** 中謎の観測波長（nm）。protocol の game-flow.md で確定した値 */
  wavelength: 590,
  /** 中謎の感度。protocol の game-flow.md で確定した値 */
  sensitivity: "High",
  /** 大謎の座標 */
  coordinates: { ra: 12, dec: 35 },
} as const;
