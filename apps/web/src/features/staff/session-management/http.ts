export class StaffHttpError extends Error {
  constructor(public readonly status: number, public readonly code: string) {
    const messages: Record<string, string> = {
      UNAUTHENTICATED: "パスワードを確認してログインしてください。",
      REVOKED: "ログインが失効しました。再度ログインしてください。",
      EXPIRED: "ログインの有効期限が切れました。",
      UNAVAILABLE: "Serverに接続できません。状態を確認してから再試行してください。",
      PUZZLE_CONFIG_MISSING: "Serverに共通の正解設定が登録されていません。Server担当に確認してください。",
      DEVICES_NOT_READY: "同じチーム枠に複数のAR端末が登録されています。端末設定を確認してください。",
      SWITCH_IN_PROGRESS: "別の切替が進行中です。最新の進捗を確認してください。",
      CONFLICT: "別のスタッフ操作で状態が変わりました。最新の状態を確認してやり直してください。",
      SESSION_NOT_PREPARED: "対象のセッションは準備が完了していません。",
      RATE_LIMITED: "試行回数が多すぎます。時間をおいてログインしてください。",
      SESSION_NOT_FOUND: "対象のセッションがServerにありません。最新の状態を確認してください。",
      SESSION_FINISHED: "この回は終了しています。終了後は参加者端末を再登録できません。",
      TEAM_NOT_JOINED: "このチームはまだ参加登録していません。最初の登録はAR端末に表示されるQRで行ってください。",
    };
    super(messages[code] ?? `操作を完了できませんでした（${code}）。`);
  }
}

export async function staffHttp<T = void>(path: string, body?: unknown, timeoutMs = 10_000): Promise<T> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      controller.abort();
      reject(new StaffHttpError(503, "UNAVAILABLE"));
    }, timeoutMs);
  });
  try {
    return await Promise.race([request(), timeout]);
  } finally {
    clearTimeout(timeoutId);
  }

  async function request(): Promise<T> {
    let response: Response;
    try {
      response = await fetch(path, {
        method: body === undefined ? "GET" : "POST",
        credentials: "same-origin", cache: "no-store", signal: controller.signal,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch { throw new StaffHttpError(503, "UNAVAILABLE"); }
    // Logout succeeds without a response body; do not try to decode it as JSON.
    if (response.status === 204) return undefined as T;
    let data: unknown;
    try { data = await response.json(); }
    catch { throw new StaffHttpError(response.ok ? 503 : response.status, "UNAVAILABLE"); }
    const error = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ? data.error : "UNAVAILABLE";
    if (!response.ok) throw new StaffHttpError(response.status, error);
    return data as T;
  }
}
