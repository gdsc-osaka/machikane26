"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { disposeStaffApi } from "@/lib/api";

type Status = "checking" | "ready" | "unavailable";
const LOGOUT_CHANNEL = "machikane26-staff-auth";

export function StaffAuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [status, setStatus] = useState<Status>("checking");
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const requireLogin = useCallback(() => {
    disposeStaffApi();
    setStatus("checking");
    setExpiresAt(null);
    router.replace("/staff/login");
  }, [router]);

  const checkSession = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/staff/session", { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) { requireLogin(); return; }
      if (!response.ok) throw new Error("Session unavailable");
      const body: unknown = await response.json();
      const expiry = typeof body === "object" && body !== null && "expiresAt" in body
        ? Date.parse(String(body.expiresAt)) : NaN;
      if (!Number.isFinite(expiry) || expiry <= Date.now()) { requireLogin(); return; }
      setExpiresAt(expiry);
      setStatus("ready");
    } catch {
      disposeStaffApi();
      setStatus("unavailable");
    }
  }, [requireLogin]);

  useEffect(() => {
    if (pathname === "/staff/login") return;
    const initial = window.setTimeout(() => { void checkSession(); }, 0);
    const interval = window.setInterval(() => { void checkSession(); }, 60_000);
    const onFocus = () => { void checkSession(); };
    window.addEventListener("focus", onFocus);
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(LOGOUT_CHANNEL);
    if (channel) channel.onmessage = (event) => { if (event.data === "logout") requireLogin(); };
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(initial);
      window.removeEventListener("focus", onFocus);
      channel?.close();
      disposeStaffApi();
    };
  }, [pathname, checkSession, requireLogin]);

  useEffect(() => {
    if (pathname === "/staff/login" || expiresAt === null) return;
    const remaining = expiresAt - Date.now();
    const timer = window.setTimeout(requireLogin, Math.max(0, remaining));
    return () => window.clearTimeout(timer);
  }, [pathname, expiresAt, requireLogin]);

  async function logout() {
    if (signingOut) return;
    setSigningOut(true);
    setStatus("checking");
    disposeStaffApi();
    try {
      const response = await fetch("/api/auth/staff/logout", {
        method: "POST", credentials: "same-origin", cache: "no-store",
      });
      if (!response.ok) throw new Error("Logout unavailable");
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel(LOGOUT_CHANNEL);
        channel.postMessage("logout");
        channel.close();
      }
      requireLogin();
    } catch {
      setStatus("unavailable");
    } finally {
      setSigningOut(false);
    }
  }

  if (pathname === "/staff/login") return children;
  if (status !== "ready") {
    return <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold">{status === "checking" ? "ログイン状態を確認中" : "ログイン状態を確認できません"}</h1>
      {status === "unavailable" && <>
        <p className="text-sm text-signal-dim">通信状態を確認してから、もう一度お試しください。</p>
        <button type="button" onClick={() => { setStatus("checking"); void checkSession(); }}
          className="min-h-11 rounded bg-white px-5 text-base-bg">再試行</button>
      </>}
    </main>;
  }
  return <>
    <div className="mx-auto flex max-w-6xl justify-end px-6 pt-4">
      <button type="button" onClick={() => { void logout(); }} disabled={signingOut}
        className="min-h-11 rounded border border-white/30 px-4 text-sm disabled:opacity-50">ログアウト</button>
    </div>
    {children}
  </>;
}
