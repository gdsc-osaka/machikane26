/**
 * 参加者が画面に入力する値と、その下書きの保存先。
 *
 * 正解は持たない。正誤の判定は Game Server だけが行う（正解は D1 の team_puzzle_configs にあり、
 * 参加者 Web には届かない）。モックで動かすときの正解は features/participant/mock/puzzle.ts にある。
 */

import type { SensitivityValue, WavelengthValue } from "@machikane26/ts-contracts";

/**
 * 入力の下書きを画面またぎで保持するためのキー。
 * チームごとに分ける（同じ端末で別チームを試しても混ざらない）。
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
 * 手打ちの途中（空欄・「-」だけなど）も保持できるよう、文字列のまま持つ。範囲と判定は mission1/yaw-field.tsx。
 */
export type ObservationInput = {
  yaw: string;
};

export const emptyObservation: ObservationInput = {
  yaw: "",
};

/**
 * OBSERVATION_SUBMITTED に入れる値。
 *
 * protocol には角度（Yaw）の項目がなく、pointId・color・pattern の具体的な値もまだ決まっていない（open-decisions 2.1）。
 * 画面で入力するのは角度だけなので、それを pattern に「yaw:-150」の形で入れ、残りは仮の値にしている。
 */
export function observationPayload(teamId: string, input: ObservationInput) {
  return {
    pointId: `${teamId}-1`,
    color: "UNSPECIFIED",
    pattern: `yaw:${Number(input.yaw)}`,
  };
}

/** Mission 2 の観測波長（nm）。値と並びは protocol（common.schema.json の wavelengthValue）に合わせる */
export const wavelengthOptions = [450, 420, 590, 640] as const satisfies readonly NonNullable<
  WavelengthValue
>[];

/** Mission 2 の感度。値と並びは protocol（common.schema.json の sensitivityValue）に合わせる */
export const sensitivityOptions = ["Low", "Mid", "High", "Max"] as const satisfies readonly NonNullable<
  SensitivityValue
>[];

/**
 * Mission 2 の下書き。選択肢の文字列のまま持ち、未選択は空文字。
 * protocol の field 名は wavelength・sensitivity（画面上は「観測波長」「感度」）。
 */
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

/** 両方そろっていれば Server へ送る値を返す。どちらか未選択なら null */
export function interferenceValues(input: InterferenceInput) {
  const wavelength = wavelengthOptions.find((v) => String(v) === input.wavelength);
  const sensitivity = sensitivityOptions.find((v) => v === input.sensitivity);
  return wavelength !== undefined && sensitivity !== undefined ? { wavelength, sensitivity } : null;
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

/**
 * Server が正解と返した側の値。確定した側は入力を固定し、違う側だけを入れ直してもらう。
 * 正解そのものではなく「この端末で送って合っていた値」なので、参加者 Web に正解を書くことにはならない。
 */
export type TargetConfirmed = {
  ra: string | null;
  dec: string | null;
};

export const initialTargetConfirmed: TargetConfirmed = { ra: null, dec: null };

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
