"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { StaffSessionManagement } from "@machikane/ts-contracts";
import { isMock, pauseStaffOperations, setStaffSessionTarget } from "@/lib/api";
import { StaffHttpError, staffHttp } from "./http";
import { useStaffAuth } from "../components/StaffAuthGate";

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
  const pathname = usePathname();
  if (pathname === "/staff/login") return children;
  return <SessionManagementProvider>{children}</SessionManagementProvider>;
}

function SessionManagementProvider({ children }: { children: ReactNode }) {
  const { requireLogin } = useStaffAuth();
  const [management, setManagement] = useState<StaffSessionManagement | null>(null);
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const locked = useRef(false);

  const unauthorized = useCallback((failure: unknown) => {
    if (failure instanceof StaffHttpError && failure.status === 401) {
      setManagement(null);
      requireLogin();
    }
  }, [requireLogin]);

  const refresh = useCallback(async () => {
    if (isMock) return;
    const version = ++generation.current;
    try {
      const value = await staffHttp<StaffSessionManagement>("/api/admin/session-management");
      if (!mounted.current || version !== generation.current) return;
      setManagement(value);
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
      setConnectionError(failure instanceof Error ? failure.message : "Serverに接続できません。");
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

  const error = actionError ?? connectionError;
  return (
    <Context.Provider value={{ management, fresh, busy, error, refresh, perform }}>
      <nav aria-label="スタッフ画面" className="flex flex-wrap items-center justify-between gap-3 border-b border-base-line bg-base-panel px-6 py-3 text-sm">
        <div className="flex gap-5"><Link href="/staff">ダッシュボード</Link><Link href="/staff/cue">演出キュー</Link></div>
        {isMock && <span className="text-signal-amber">モック表示</span>}
      </nav>
      {!isMock && error && <p role="alert" className="mx-auto max-w-6xl px-6 py-3 text-sm text-signal-red">{error}</p>}
      {!isMock && !fresh && <p role="status" className="mx-auto max-w-6xl px-6 py-3 text-sm text-signal-amber">最新の状態を確認しています。確認できるまで運営操作を止めています。</p>}
      {children}
    </Context.Provider>
  );
}
