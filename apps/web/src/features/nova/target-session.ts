/**
 * NOVAが従う Staff Web の対象セッションを決める。
 *
 * Staff Web は2秒ごとに session-management を取り直し、1回でも失敗すると fresh=false になる。
 * そのたびに対象を null にすると、上映画面が SESSION_SWITCH_PENDING を付けて AUTOマスターを解除する。
 * 操作画面も Staff WebSocket を張り直し、再接続扱いでもう一度解除する。保留は次の取得で外れるが、
 * マスターは OFF のまま残る。
 *
 * そこで一時的な失敗では、最後に確認できた対象を保つ。対象を外すのは次のときだけにする。
 * - ログアウトした（session-management を持っていない）
 * - 確認できない状態が NOVA_TARGET_SESSION_GRACE_MS を超えて続いた
 * - 確認できた結果が別のセッション・対象なしだった（猶予を待たずにすぐ反映する）
 */
export const NOVA_TARGET_SESSION_GRACE_MS = 30_000;

export type NovaTargetSessionInput = {
  /** session-management を受け取っていて、ログイン中である */
  signedIn: boolean;
  /** 最新の取得に成功し、運営操作の途中でもない */
  confirmed: boolean;
  /** 最新の取得で Server が返した現在のセッション */
  currentSessionId: string | null;
  /** 最後に確認できたセッション */
  lastConfirmedSessionId: string | null;
  /** 確認できない状態が猶予を超えて続いた */
  graceExpired: boolean;
};

export type NovaTargetSession = {
  sessionId: string | null;
  /** 最新の確認はできていないが、直前に確認した対象を保っている */
  holding: boolean;
};

export function resolveNovaTargetSession(input: NovaTargetSessionInput): NovaTargetSession {
  if (!input.signedIn) return { sessionId: null, holding: false };
  if (input.confirmed) return { sessionId: input.currentSessionId, holding: false };
  if (input.graceExpired || input.lastConfirmedSessionId === null) {
    return { sessionId: null, holding: false };
  }
  return { sessionId: input.lastConfirmedSessionId, holding: true };
}
