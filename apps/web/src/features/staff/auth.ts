/**
 * スタッフのログイン・ログアウト・状態確認の HTTP（apps/game-server/src/http/staff-login.ts）。
 *
 *   POST /api/auth/staff/login    { "password": "..." } → 200 + Set-Cookie / 401 / 429 / 503
 *   POST /api/auth/staff/logout   → 204 / 503（失効できず Cookie も残る）
 *   GET  /api/auth/staff/session  → 200 { expiresAt } / 401 / 503
 *
 * Cookie は HttpOnly なので Web からは読めない。ログイン中かどうかは毎回 Server に聞く。
 * 画面の判定は表示の出し分けにだけ使い、操作の権限は Server の Cookie 検証が正。
 */
export const STAFF_LOGIN_PATH = "/api/auth/staff/login";
export const STAFF_LOGOUT_PATH = "/api/auth/staff/logout";
export const STAFF_SESSION_PATH = "/api/auth/staff/session";

export type StaffSessionCheck =
  /** Cookie が有効。expiresInMs 後に期限が切れる */
  | { status: "active"; expiresInMs: number }
  /** Cookie が無い・失効・期限切れ（ログインし直しが要る） */
  | { status: "unauthenticated" }
  /** Server に届かない・決めていない形の応答（ログアウト扱いにはしない） */
  | { status: "unavailable" };

/**
 * ログイン画面とスタッフ画面は、必ずこの1つで判定する。
 * 片方だけが「切れている」と読むと、2つの画面の間で転送が往復して止まらなくなる。
 *
 * 残り時間は応答の Date（Server の時計）から測る。端末の時計がずれていても、
 * 期限より早く追い出したり、切れたあとも操作できるように見せたりしない。
 * Date が無いとき（ローカルの wrangler dev）だけ端末の時計を使う。
 */
export async function checkStaffSession(
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
  timeoutMs = 10_000,
): Promise<StaffSessionCheck> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error("Staff session check timed out"));
    }, timeoutMs);
  });
  try {
    const response = await Promise.race([
      fetchImpl(STAFF_SESSION_PATH, { credentials: "same-origin", cache: "no-store", signal: controller.signal }),
      timeout,
    ]);
    if (response.status === 401) return { status: "unauthenticated" };
    if (!response.ok) return { status: "unavailable" };
    const body: unknown = await response.json();
    const expiresAt = typeof body === "object" && body !== null && "expiresAt" in body
      ? Date.parse(String(body.expiresAt)) : NaN;
    if (!Number.isFinite(expiresAt)) return { status: "unavailable" };
    const serverNow = Date.parse(response.headers.get("Date") ?? "");
    const expiresInMs = expiresAt - (Number.isFinite(serverNow) ? serverNow : now());
    return expiresInMs > 0 ? { status: "active", expiresInMs } : { status: "unauthenticated" };
  } catch {
    return { status: "unavailable" };
  } finally {
    clearTimeout(timeoutId);
  }
}

export type LoginFailure =
  | "wrong-password"
  | "rate-limited"
  | "unavailable"
  /** 400・403 など、入力し直しても変わらない拒否 */
  | "rejected"
  /** Server に届かない */
  | "offline";

export type LoginResult = { ok: true } | { ok: false; reason: LoginFailure };

const LOGIN_FAILURES: Record<number, LoginFailure> = {
  401: "wrong-password",
  429: "rate-limited",
  503: "unavailable",
};

async function fetchWithTimeout(
  fetchImpl: typeof fetch, path: string, init: RequestInit, timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new Error("Staff authentication request timed out"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fetchImpl(path, { ...init, signal: controller.signal }), timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function loginStaff(password: string, fetchImpl: typeof fetch = fetch, timeoutMs = 10_000): Promise<LoginResult> {
  try {
    const response = await fetchWithTimeout(fetchImpl, STAFF_LOGIN_PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ password }),
    }, timeoutMs);
    if (response.ok) return { ok: true };
    return { ok: false, reason: LOGIN_FAILURES[response.status] ?? "rejected" };
  } catch {
    return { ok: false, reason: "offline" };
  }
}

/** パスワードや Server の内部の理由は出さない */
export const LOGIN_FAILURE_MESSAGES: Record<LoginFailure, string> = {
  "wrong-password": "パスワードが違います。",
  "rate-limited": "試行回数の上限に達しました。しばらく待ってください。",
  unavailable: "ログイン用サーバーを利用できません。しばらくしてからお試しください。",
  rejected: "ログインできません。もう一度お試しください。",
  offline: "サーバーに接続できません。通信状態を確認してください。",
};

/** 失効できたときだけ true。失敗を成功に見せない（Cookie が残っていて、まだ操作できるため） */
export async function logoutStaff(fetchImpl: typeof fetch = fetch, timeoutMs = 10_000): Promise<boolean> {
  try {
    const response = await fetchWithTimeout(fetchImpl, STAFF_LOGOUT_PATH, {
      method: "POST", credentials: "same-origin", cache: "no-store",
    }, timeoutMs);
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * ログインし直したあとに戻す画面。決まったスタッフ画面だけを受け付け、
 * `?next=` に入れた外部の URL や任意のパスへは飛ばさない（open redirect を作らない）。
 */
const STAFF_RETURN_PATHS: readonly string[] = [
  "/staff", "/staff/cue", "/staff/teams", "/staff/nova/control", "/staff/nova/output", "/staff/nova/guide", "/staff/reserve",
  "/staff/puzzles", "/staff/puzzles/easy", "/staff/puzzles/normal", "/staff/puzzles/hard",
];

export function staffLoginPath(returnTo: string): string {
  return STAFF_RETURN_PATHS.includes(returnTo) && returnTo !== "/staff"
    ? `/staff/login?next=${encodeURIComponent(returnTo)}`
    : "/staff/login";
}

export function staffReturnPath(search: string): string {
  const next = new URLSearchParams(search).get("next");
  return next !== null && STAFF_RETURN_PATHS.includes(next) ? next : "/staff";
}
