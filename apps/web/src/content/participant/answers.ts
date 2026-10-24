/**
 * 謎解きの正解値と、参加者が画面に入力する値。
 *
 * ここだけ書き換えれば、判定・不一致画面・完了画面すべてに反映される。
 * 小謎の角度は正誤を判定しない（観測結果として記録するだけ）。中謎の波長・感度の選択肢と正解は #17（答えの決定）の game-flow.md に合わせている。
 * 座標は AR（iOS）のモックと同じ RA 12 / DEC 35 にしている。
 */
export const answers = {
  /** Mission 2 · 干渉を抑える観測条件 */
  interference: {
    wavelength: "590",
    sensitivity: "High",
  },
  /** Mission 3 · 停止波の送信先（観測端末の逆探知結果） */
  target: {
    ra: 12,
    dec: 35,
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
  name: "observation" | "interference" | "target" | "targetConfirmed",
) {
  return `${teamStoragePrefix(segment)}${name}`;
}

/** そのチームの入力すべてに共通する先頭部分（まとめて消すときに使う） */
export function teamStoragePrefix(segment: string) {
  return `machikane26:${segment || "team?"}:`;
}

/**
 * Mission 1 の観測結果。物質がいちばん強く輝く水平の角度（Yaw）を、観測端末の表示から写す。
 * 観測端末の Yaw は −180°〜180° で表示されるので、同じ範囲で受け付ける。
 * 手打ちの途中（空欄・「-」だけなど）も保持できるよう、文字列のまま持つ。
 */
export type ObservationInput = {
  yaw: string;
};

export const emptyObservation: ObservationInput = {
  yaw: "",
};

export const YAW_MIN = -180;
export const YAW_MAX = 180;

/** 整数で、−180〜180 の範囲に入っているか */
export function isYawValid(value: string) {
  return /^-?\d+$/.test(value) && Number(value) >= YAW_MIN && Number(value) <= YAW_MAX;
}

/** Mission 2 の観測波長（nm） */
export const wavelengthOptions = [450, 420, 590, 640] as const;

/** Mission 2 の感度 */
export const sensitivityOptions = ["Low", "Mid", "High", "Max"] as const;

/** Mission 2 の下書き。選択肢の文字列のまま持ち、未選択は空文字。 */
export type InterferenceInput = {
  wavelength: string;
  sensitivity: string;
};

export const emptyInterference: InterferenceInput = {
  wavelength: "",
  sensitivity: "",
};

/** 選択肢にない値（選択肢が変わる前の下書きなど）は未選択に戻す */
export function normalizeInterference(input: InterferenceInput): InterferenceInput {
  return {
    wavelength: wavelengthOptions.some((v) => String(v) === input.wavelength) ? input.wavelength : "",
    sensitivity: sensitivityOptions.some((v) => v === input.sensitivity) ? input.sensitivity : "",
  };
}

export function isInterferenceCorrect(input: InterferenceInput) {
  return (
    input.wavelength === answers.interference.wavelength &&
    input.sensitivity === answers.interference.sensitivity
  );
}

/**
 * Mission 3 の座標（観測端末に表示された値を手で写す）。
 * 手打ちの途中（空欄など）も保持できるよう、文字列のまま持つ。
 */
export type TargetInput = {
  ra: string;
  dec: string;
};

export const initialTarget: TargetInput = { ra: "", dec: "" };

/** 正解と判定された側の値。確定した側は入力を固定し、違う側だけを入れ直してもらう。 */
export type TargetConfirmed = {
  ra: string | null;
  dec: string | null;
};

export const initialTargetConfirmed: TargetConfirmed = { ra: null, dec: null };

function sameNumber(input: string, answer: number) {
  return /^\d+$/.test(input) && Number(input) === answer;
}

export function targetMatches(input: TargetInput) {
  return {
    ra: sameNumber(input.ra, answers.target.ra),
    dec: sameNumber(input.dec, answers.target.dec),
  };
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
