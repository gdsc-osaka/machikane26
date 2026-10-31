"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { disposeStaffApi, isMock } from "@/lib/api";
import { checkStaffSession, logoutStaff, staffLoginPath } from "../auth";

/** logoutFailed: Server で失効できず、この端末はまだログイン中。操作は止めたまま、ログアウトの再試行を促す */
type Status = "checking" | "ready" | "unavailable" | "logoutFailed";
const LOGOUT_CHANNEL = "machikane26-staff-auth";
const StaffAuthContext = createContext<{ requireLogin: () => void } | null>(null);

export function useStaffAuth() {
  const context = useContext(StaffAuthContext);
  if (!context) throw new Error("StaffAuthGate is missing");
  return context;
}

export function StaffAuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [status, setStatus] = useState<Status>("checking");
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const generation = useRef(0);
  const signingOutRef = useRef(false);
  const manualRetryOnly = useRef(false);
  const isLoginPage = pathname === "/staff/login";
  const isProjection = pathname === "/staff/nova/output";
  const bypass = isMock || isLoginPage;
  // 戻り先のためだけに読む。依存に入れると画面の移動ごとに確認と接続が作り直される
  const pathnameRef = useRef(pathname);
  useEffect(() => { pathnameRef.current = pathname; }, [pathname]);

  const requireLogin = useCallback(() => {
    generation.current++;
    disposeStaffApi();
    setStatus("checking");
    setExpiresAt(null);
    router.replace(staffLoginPath(pathnameRef.current));
  }, [router]);

  const checkSession = useCallback(async () => {
    if (signingOutRef.current || manualRetryOnly.current) return;
    const requestGeneration = ++generation.current;
    const check = await checkStaffSession();
    if (generation.current !== requestGeneration) return;
    if (check.status === "unauthenticated") { requireLogin(); return; }
    if (check.status === "unavailable") {
      disposeStaffApi();
      setStatus("unavailable");
      return;
    }
    setExpiresAt(Date.now() + check.expiresInMs);
    setStatus("ready");
  }, [requireLogin]);

  useEffect(() => {
    if (bypass) {
      manualRetryOnly.current = false;
      signingOutRef.current = false;
      return;
    }
    const generationRef = generation;
    const initial = window.setTimeout(() => { void checkSession(); }, 0);
    const interval = window.setInterval(() => { void checkSession(); }, 45_000);
    // 裏にある間はタイマーが間引かれる。スリープ明けのタブレットは focus が来ないこともあるので、
    // 表示に戻ったときにも確かめる
    const onFocus = () => { void checkSession(); };
    const onVisible = () => { if (document.visibilityState === "visible") void checkSession(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(LOGOUT_CHANNEL);
    if (channel) channel.onmessage = (event) => { if (event.data === "logout") requireLogin(); };
    return () => {
      generationRef.current++;
      window.clearInterval(interval);
      window.clearTimeout(initial);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
      disposeStaffApi();
    };
  }, [bypass, checkSession, requireLogin]);

  useEffect(() => {
    if (bypass || expiresAt === null) return;
    const remaining = expiresAt - Date.now();
    const timer = window.setTimeout(requireLogin, Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [bypass, expiresAt, requireLogin]);

  async function logout() {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    generation.current++;
    setSigningOut(true);
    setStatus("checking");
    disposeStaffApi();
    if (await logoutStaff()) {
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(LOGOUT_CHANNEL);
        channel.postMessage("logout");
        channel.close();
      }
      requireLogin();
    } else {
      manualRetryOnly.current = true;
      setStatus("logoutFailed");
    }
    signingOutRef.current = false;
    setSigningOut(false);
  }

  if (bypass) return <StaffAuthContext.Provider value={{ requireLogin }}>{children}</StaffAuthContext.Provider>;
  const retryCheck = () => { manualRetryOnly.current = false; setStatus("checking"); void checkSession(); };
  if (status !== "ready") {
    const heading = signingOut ? "ログアウト中" : status === "checking" ? "ログイン状態を確認中"
      : status === "logoutFailed" ? "ログアウトできませんでした" : "ログイン状態を確認できません";
    return <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold">{heading}</h1>
      {status === "unavailable" && <>
        <p className="text-sm text-signal-dim">通信状態を確認してから、もう一度お試しください。</p>
        <button type="button" onClick={retryCheck} className="min-h-11 rounded bg-white px-5 text-base-bg">再試行</button>
      </>}
      {status === "logoutFailed" && <>
        <p className="text-sm text-signal-dim">この端末はまだログイン中です。通信状態を確認してから、もう一度ログアウトしてください。</p>
        <button type="button" onClick={() => { void logout(); }} disabled={signingOut}
          className="min-h-11 rounded bg-white px-5 text-base-bg disabled:opacity-50">ログアウトを再試行</button>
        <button type="button" onClick={retryCheck} disabled={signingOut}
          className="min-h-11 rounded border border-white/30 px-5 text-sm disabled:opacity-50">スタッフ画面に戻る</button>
      </>}
    </main>;
  }
  return <StaffAuthContext.Provider value={{ requireLogin }}>
    {!isProjection && <div className="mx-auto flex max-w-6xl justify-end px-6 pt-4">
      <button type="button" onClick={() => { void logout(); }} disabled={signingOut}
        className="min-h-11 rounded border border-white/30 px-4 text-sm disabled:opacity-50">ログアウト</button>
    </div>}
    {children}
  </StaffAuthContext.Provider>;
}
