/**
 * 参加者が画面に入力する値と、その下書きの保存先。
 *
 * 正解は持たない。正誤の判定は Game Server だけが行う（正解は D1 の team_puzzle_configs にあり、
 * 参加者 Web には届かない）。モックで動かすときの正解は features/participant/mock/puzzle.ts にある。
 */

/**
 * 入力の下書きを画面またぎで保持するためのキー。
 * チームごとに分ける（同じ端末で別チームを試しても混ざらない）。
 */
export const storageKeys = {
  setup: "machikane26:setup",
} as const;

export function teamStorageKey(
  segment: string,
  name: "observation" | "interference" | "target",
) {
  return `machikane26:${segment || "team?"}:${name}`;
}

/** Mission 1 の選択肢。実在する星座から4つ。 */
export const constellationOptions = [
  "オリオン座",
  "ケンタウルス座",
  "さそり座",
  "カシオペヤ座",
] as const;

export type ObservationInput = {
  constellation: string;
};

export const emptyObservation: ObservationInput = {
  constellation: "",
};

/**
 * OBSERVATION_SUBMITTED に入れる値。
 *
 * protocol では pointId・color・pattern の具体的な値がまだ決まっていない（open-decisions 2.1）。
 * 画面で選ぶのは星座だけなので、それを pattern に入れ、残りは仮の値にしている。
 */
export function observationPayload(teamId: string, input: ObservationInput) {
  return {
    pointId: `${teamId}-1`,
    color: "UNSPECIFIED",
    pattern: input.constellation,
  };
}

/** Mission 2。protocol の field 名は sync、画面上の名前は「感度」 */
export type InterferenceInput = {
  wavelength: string;
  sensitivity: string;
};

export const emptyInterference: InterferenceInput = {
  wavelength: "",
  sensitivity: "",
};

/**
 * Mission 3 の座標（観測端末に表示された値を手で写す）。
 * 手打ちの途中（空欄など）も保持できるよう、文字列のまま持つ。
 */
export type TargetInput = {
  ra: string;
  dec: string;
};

export const initialTarget: TargetInput = { ra: "", dec: "" };

/** 参加登録（QRコード読み取り直後）。選ぶのはチームだけ。 */
export type SetupInput = {
  teamId: string;
};

export const emptySetup: SetupInput = {
  teamId: "",
};

export function isSetupComplete(input: SetupInput) {
  return Boolean(input.teamId);
}
