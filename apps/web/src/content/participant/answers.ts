/**
 * 謎解きの正解値。
 *
 * ここだけ書き換えれば、判定・不一致画面・完了画面すべてに反映される。
 * 座標 (x, y, z) はデザインに記載がなかったため仮の値。実際の謎に合わせて差し替えること。
 */
export const answers = {
  /** Mission 1 · 観測結果 */
  observation: {
    color: "RED",
    angle: "浅い角度",
  },
  /** Mission 2 · 干渉の同期条件 */
  interference: {
    wavelength: "470",
    sync: "SYNC 3",
  },
  /** Mission 3 · 停止波の送信先（ARの逆探知結果） */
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

export type ObservationInput = {
  color: string;
  angle: string;
  patternConfirmed: boolean;
};

export type InterferenceInput = {
  wavelength: string;
  sync: string;
};

export type TargetInput = {
  az: number;
  el: number;
};

export const emptyObservation: ObservationInput = {
  color: "",
  angle: "",
  patternConfirmed: false,
};

export const emptyInterference: InterferenceInput = {
  wavelength: "",
  sync: "",
};

export const initialTarget: TargetInput = { az: 0, el: 0 };

export function isObservationCorrect(input: ObservationInput) {
  return (
    input.color === answers.observation.color &&
    input.angle === answers.observation.angle
  );
}

export function targetMatches(input: TargetInput) {
  return {
    az: input.az === answers.target.az,
    el: input.el === answers.target.el,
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
