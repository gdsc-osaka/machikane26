"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { StaffSessionManagement } from "@machikane/ts-contracts";
import { isMock, pauseStaffOperations, setStaffSessionTarget } from "@/lib/api";
import { StaffHttpError, staffHttp } from "./http";

type StaffContext = {
  management: StaffSessionManagement | null;
  fresh: boolean;
  busy: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  perform: (operation: () => Promise<unknown>) => Promise<boolean>;
};
const Context = createContext<StaffContext | null>(null);
export function useStaffSession() {
  const context = useContext(Context);
  if (!context) throw new Error("StaffSessionProvider is missing");
  return context;
}

export function StaffSessionProvider({ children }: { children: ReactNode }) {
  const [authorized, setAuthorized] = useState<boolean | null>(isMock ? true : null);
  const [management, setManagement] = useState<StaffSessionManagement | null>(null);
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const generation = useRef(0);
  const mounted = useRef(false);
  const locked = useRef(false);
  const hadAuthorization = useRef(false);

  const unauthorized = useCallback((failure: unknown) => {
    if (failure instanceof StaffHttpError && failure.status === 401) {
      setAuthorized(false);
      setManagement(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    if (isMock) return;
    const version = ++generation.current;
    try {
      const value = await staffHttp<StaffSessionManagement>("/api/admin/session-management");
      if (!mounted.current || version !== generation.current) return;
      setManagement(value);
      setAuthorized(true);
      hadAuthorization.current = true;
      setFresh(true);
      setConnectionError(null);
      const current = value.currentSession;
      const changing = value.deviceSwitch !== null && value.deviceSwitch.devices.some((device) => !device.assigned);
      setStaffSessionTarget(current?.sessionId ?? null, current?.status === "ACTIVE" && current.phase !== "FINISHED" && !value.assignmentConflict && !changing);
    } catch (failure) {
      if (!mounted.current || version !== generation.current) return;
      setFresh(false);
      setStaffSessionTarget(null, false);
      unauthorized(failure);
      if (failure instanceof StaffHttpError && failure.status === 401 && !hadAuthorization.current) setConnectionError(null);
      else setConnectionError(failure instanceof Error ? failure.message : "Serverに接続できません。");
    }
  }, [unauthorized]);

  useEffect(() => {
    mounted.current = true;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (!locked.current) await refresh();
      if (!stopped) timer = setTimeout(poll, 2_000);
    }
    void poll();
    return () => {
      stopped = true;
      mounted.current = false;
      generation.current += 1;
      clearTimeout(timer);
      setStaffSessionTarget(null, false);
    };
  }, [refresh]);

  const perform = useCallback(async (operation: () => Promise<unknown>): Promise<boolean> => {
    if (locked.current || isMock) return false;
    locked.current = true;
    generation.current += 1;
    setBusy(true);
    setActionError(null);
    setFresh(false);
    pauseStaffOperations();
    let success = false;
    try { await operation(); success = true; }
    catch (failure) {
      if (mounted.current) {
        unauthorized(failure);
        setActionError(failure instanceof Error ? failure.message : "操作を完了できませんでした。");
      }
    } finally {
      if (mounted.current) { await refresh(); setBusy(false); }
      locked.current = false;
    }
    return success;
  }, [unauthorized, refresh]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = password;
    setPassword("");
    await perform(() => staffHttp("/api/auth/staff/login", { password: value }));
  }

  async function logout() {
    if (locked.current) return;
    locked.current = true;
    generation.current += 1;
    setBusy(true);
    setActionError(null);
    setFresh(false);
    setStaffSessionTarget(null, false);
    try {
      await staffHttp("/api/auth/staff/logout", {});
      hadAuthorization.current = false;
      setAuthorized(false);
      setManagement(null);
    } catch (failure) {
      unauthorized(failure);
      setActionError(failure instanceof Error ? failure.message : "ログアウトに失敗しました。");
    } finally { locked.current = false; setBusy(false); }
  }

  const error = actionError ?? connectionError;
  if (!isMock && authorized !== true) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-6 py-10">
        <h1 className="text-2xl font-semibold text-white">スタッフログイン</h1>
        <p className="text-sm text-signal-dim">運営用パスワードを入力してください。</p>
        {error && <p role="alert" className="text-sm text-signal-red">{error}</p>}
        {authorized === null ? <button className="min-h-11 rounded border border-base-line px-4 py-3" onClick={() => void refresh()}>接続を確認する</button> : (
          <form className="space-y-4" onSubmit={login}>
            <label className="block text-sm">パスワード
              <input className="mt-2 block min-h-11 w-full rounded border border-base-line bg-base-panel px-3 py-3 text-white" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} disabled={busy} />
            </label>
            <button className="min-h-11 rounded bg-signal-cyan px-6 py-3 font-semibold text-base-bg disabled:opacity-40" disabled={busy}>{busy ? "確認中…" : "ログイン"}</button>
          </form>
        )}
      </main>
    );
  }
  return (
    <Context.Provider value={{ management, fresh, busy, error, refresh, perform }}>
      <nav aria-label="スタッフ画面" className="flex flex-wrap items-center justify-between gap-3 border-b border-base-line bg-base-panel px-6 py-3 text-sm">
        <div className="flex gap-5"><Link href="/staff">ダッシュボード</Link><Link href="/staff/cue">演出キュー</Link></div>
        {isMock ? <span className="text-signal-amber">モック表示</span> : <button className="min-h-11 rounded border border-base-line px-4 py-2 disabled:opacity-40" disabled={busy} onClick={() => void logout()}>ログアウト</button>}
      </nav>
      {!isMock && error && <p role="alert" className="mx-auto max-w-6xl px-6 py-3 text-sm text-signal-red">{error}</p>}
      {!isMock && !fresh && <p role="status" className="mx-auto max-w-6xl px-6 py-3 text-sm text-signal-amber">最新の状態を確認しています。確認できるまで運営操作を止めています。</p>}
      {children}
    </Context.Provider>
  );
}
