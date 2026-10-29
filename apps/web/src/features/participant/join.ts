import type { TeamId } from "@machikane26/ts-contracts";

/**
 * QR の join code を参加者セッション Cookie に交換する（protocol-design 3.2）。
 *
 * HTTP の形は protocol に決まっていないので、Web 側の案として次で呼ぶ
 * （docs/game-server-connection.md の「参加登録の HTTP」）。Server 側は未実装。
 *
 *   POST /api/auth/participant/join   { "joinCode": "..." }
 *   200 { "sessionId": "...", "teamId": "A" } ＋ Set-Cookie: machikane26_participant_access
 *   4xx { "error": "UNAUTHENTICATED" | "EXPIRED" | "REVOKED" | "ALREADY_REDEEMED" }
 *   503 { "error": "UNAVAILABLE" }
 *
 * Cookie は HttpOnly なので Web からは読めない。チームは応答の teamId で知る。
 */
export const PARTICIPANT_JOIN_PATH = "/api/auth/participant/join";
/** この端末の参加者 Cookie が有効かを確かめる（apps/game-server/src/http/participant-session.ts） */
export const PARTICIPANT_SESSION_PATH = "/api/auth/participant/session";

export type JoinFailure =
  /** 存在しない・失効させた code */
  | "invalid"
  /** 発行から 25 分を過ぎた code */
  | "expired"
  /** 使用済みの code（同じ QR をもう一度開いた・別の人が先に使った） */
  | "used"
  /** Server に届かない・Server が受け付けられない */
  | "unavailable";

export type JoinResult = { ok: true; teamId: TeamId } | { ok: false; reason: JoinFailure };

const FAILURES: Record<string, JoinFailure> = {
  UNAUTHENTICATED: "invalid",
  REVOKED: "invalid",
  EXPIRED: "expired",
  ALREADY_REDEEMED: "used",
};

function isTeamId(value: unknown): value is TeamId {
  return value === "A" || value === "B" || value === "C" || value === "D";
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await response.json();
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 応答を JoinResult にする。決めていない形はすべて unavailable として扱う */
export async function parseJoinResponse(response: Response): Promise<JoinResult> {
  const body = await readJson(response);
  if (response.ok) {
    return isTeamId(body?.teamId) ? { ok: true, teamId: body.teamId } : { ok: false, reason: "unavailable" };
  }
  const reason = typeof body?.error === "string" ? FAILURES[body.error] : undefined;
  return { ok: false, reason: reason ?? "unavailable" };
}

export async function redeemJoinCode(
  joinCode: string,
  fetchImpl: typeof fetch = fetch,
): Promise<JoinResult> {
  try {
    const response = await fetchImpl(PARTICIPANT_JOIN_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ joinCode }),
      credentials: "same-origin",
      cache: "no-store",
    });
    return await parseJoinResponse(response);
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

/**
 * モック用の join code。`A`〜`D` または `teamA`〜`teamD` をそのチームとして受け付ける。
 * QR から入る流れを、Server なしで画面だけ確かめるためのもの。
 */
export function redeemMockJoinCode(joinCode: string): JoinResult {
  const match = /^(?:team)?([A-D])$/i.exec(joinCode.trim());
  return match ? { ok: true, teamId: match[1].toUpperCase() as TeamId } : { ok: false, reason: "invalid" };
}

/**
 * join code は1回しか使えないので、同じ code の交換は1度だけ行う。
 * 開発時の StrictMode で effect が2回走っても、2回目で「使用済み」にならないようにする。
 */
const pending = new Map<string, Promise<JoinResult>>();

export function redeemJoinCodeOnce(joinCode: string, mock: boolean): Promise<JoinResult> {
  const key = `${mock ? "mock" : "server"}:${joinCode}`;
  let result = pending.get(key);
  if (!result) {
    result = mock ? Promise.resolve(redeemMockJoinCode(joinCode)) : redeemJoinCode(joinCode);
    pending.set(key, result);
    // Server に届かなかったときは、やり直せるように覚えておかない
    void result.then((value) => {
      if (!value.ok && value.reason === "unavailable") pending.delete(key);
    });
  }
  return result;
}

/**
 * 参加したチームをこの端末に覚えておく。
 * Cookie は読めないので、QR 以外から開き直したとき（/setup など）に元の画面へ戻す案内に使う。
 * どのチームの状態を見せるかは、接続後の STATE_SYNC（Cookie から Server が決めたチーム）が正。
 */
const JOINED_TEAM_KEY = "machikane26:joinedTeam";

export function rememberJoinedTeam(teamId: TeamId) {
  try {
    localStorage.setItem(JOINED_TEAM_KEY, teamId);
  } catch {
    // プライベートモードなどで書けない場合は覚えない（QR から開き直せば戻れる）
  }
}

export function readJoinedTeam(): TeamId | null {
  try {
    const value = localStorage.getItem(JOINED_TEAM_KEY);
    return isTeamId(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * WebSocket が開けないとき、この端末の参加登録（Cookie）が無い・失効しているのかを確かめる。
 * ブラウザは WebSocket の 401 を読めないので、Server が止まっているのと区別するために HTTP で聞く。
 *   registered: 登録は有効（つながらないのは Server・回線の問題）
 *   unregistered: Cookie が無い・失効・期限切れ（QR の読み取り直しが要る）
 *   unknown: Server に届かない（判断できない）
 */
export type RegistrationCheck = "registered" | "unregistered" | "unknown";

export async function checkParticipantRegistration(fetchImpl: typeof fetch = fetch): Promise<RegistrationCheck> {
  try {
    const response = await fetchImpl(PARTICIPANT_SESSION_PATH, { credentials: "same-origin", cache: "no-store" });
    if (response.ok) return "registered";
    return response.status === 401 ? "unregistered" : "unknown";
  } catch {
    return "unknown";
  }
}
