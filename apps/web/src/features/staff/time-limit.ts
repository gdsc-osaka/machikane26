// 未知信号の警告からの制限時間（18分）を、スタッフ画面で読む・動かすための小道具。
//
// 締切の正本は Server の interferenceEndsAt だけ。参加者の残り時間、NOVAの18分タイマーが
// これを読む。0 になっても最終送信へは自動で進まない（スタッフの「停止波ボタン表示」で進む）。
// スタッフは延長・短縮だけでき、一時停止は無い。

/** 1回のボタンで動かす秒数。protocol の上限（±600秒）に収まる */
export const TIME_LIMIT_ADJUSTMENTS = [-60, -10, 10, 60] as const;

/** 残り秒数。締切が分からないときは null。過ぎていれば 0 */
export function timeLimitRemainingSec(endsAt: string | null, nowMs: number): number | null {
  if (endsAt === null) return null;
  const ends = Date.parse(endsAt);
  if (!Number.isFinite(ends)) return null;
  return Math.max((ends - nowMs) / 1000, 0);
}

/**
 * 延長・短縮を受け付ける状態か。Server と同じ条件（干渉中・締切前）で、押しても
 * 拒否されるだけのボタンを出さない。
 */
export function timeLimitAdjustable(phase: string, endsAt: string | null, nowMs: number): boolean {
  const remaining = timeLimitRemainingSec(endsAt, nowMs);
  return phase === "INTERFERENCE" && remaining !== null && remaining > 0;
}

/** MM:SS。端数は切り上げる（残り 0.4 秒は 00:01、0 秒になったら 00:00） */
export function formatTimeLimit(totalSeconds: number): string {
  const safe = Math.max(Math.ceil(totalSeconds), 0);
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

/** ボタンの文言。「+1分」「-10秒」 */
export function timeLimitAdjustmentLabel(deltaSec: number): string {
  const sign = deltaSec > 0 ? "+" : "-";
  const abs = Math.abs(deltaSec);
  return abs % 60 === 0 ? `${sign}${abs / 60}分` : `${sign}${abs}秒`;
}
