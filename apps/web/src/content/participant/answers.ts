/**
 * 謎解きの正解値。
 *
 * ここだけ書き換えれば、判定・不一致画面・完了画面すべてに反映される。
 * 座標 (x, y, z) はデザインに記載がなかったため仮の値。実際の謎に合わせて差し替えること。
 * 星座の正解は仮の値。中謎の波長・感度の選択肢と正解は #17（答えの決定）の game-flow.md に合わせている。
 */
export const answers = {
  /** Mission 1 · 観測結果（表面に見えた星座） */
  observation: {
    constellation: "ケンタウルス座",
  },
  /** Mission 2 · 干渉を抑える観測条件 */
  interference: {
    wavelength: "590",
    sensitivity: "High",
  },
  /** Mission 3 · 停止波の送信先（観測端末の逆探知結果） */
  target: {
    az: 214,
    el: 38,
  },
} as const;

/**
 * 入力内容を画面またぎで保持するためのキー。
 * ゲーム中の進捗はチームごとに分ける（同じ端末で別チームを試しても混ざらない）。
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

export type InterferenceInput = {
  wavelength: string;
  sensitivity: string;
};

/** 手打ちの途中（空欄など）も保持できるよう、文字列のまま持つ */
export type TargetInput = {
  az: string;
  el: string;
};

export const emptyObservation: ObservationInput = {
  constellation: "",
};

export const emptyInterference: InterferenceInput = {
  wavelength: "",
  sensitivity: "",
};

export const initialTarget: TargetInput = { az: "", el: "" };

export function isObservationCorrect(input: ObservationInput) {
  return input.constellation === answers.observation.constellation;
}

function sameNumber(input: string, answer: number) {
  return /^\d+$/.test(input) && Number(input) === answer;
}

export function targetMatches(input: TargetInput) {
  return {
    az: sameNumber(String(input.az), answers.target.az),
    el: sameNumber(String(input.el), answers.target.el),
  };
}

export function isTargetCorrect(input: TargetInput) {
  return Object.values(targetMatches(input)).every(Boolean);
}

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
