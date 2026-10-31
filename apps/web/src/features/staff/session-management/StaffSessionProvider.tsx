"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { StaffSessionManagement } from "@machikane/ts-contracts";
import type { TeamId } from "@machikane/core";
import { isConnected, isMock, issueParticipantJoinQr, pauseStaffOperations, setStaffSessionTarget } from "@/lib/api";
import { StaffHttpError, staffHttp } from "./http";
import { useStaffAuth } from "../components/StaffAuthGate";
import { isQrPreparation, type QrIssueAttempt } from "./qr-issuance";

type StaffContext = {
  management: StaffSessionManagement | null;
  fresh: boolean;
  busy: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  perform: (operation: () => Promise<unknown>) => Promise<boolean>;
  qrIssueAttempts: Partial<Record<TeamId, QrIssueAttempt>>;
  issueQr: (teamId: TeamId, mode: QrIssueMode) => Promise<void>;
};
type QrIssueMode = "initial" | "retry" | "reissue";
const Context = createContext<StaffContext | null>(null);
export function useStaffSession() {
  const context = useContext(Context);
  if (!context) throw new Error("StaffSessionProvider is missing");
  return context;
}

export function StaffSessionProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // ログインと予約台帳はゲーム進行に関わらないので、session管理とゲーム用WebSocketを起動しない。
  if (pathname === "/staff/login" || pathname === "/staff/reserve") return children;
  return <SessionManagementProvider>{children}</SessionManagementProvider>;
}

function SessionManagementProvider({ children }: { children: ReactNode }) {
  const isProjection = usePathname() === "/staff/nova/output";
  const { requireLogin } = useStaffAuth();
  const [management, setManagement] = useState<StaffSessionManagement | null>(null);
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const locked = useRef(false);
  const qrRequestIds = useRef(new Map<string, string>());
  const [qrIssueAttempts, setQrIssueAttempts] = useState<Partial<Record<TeamId, QrIssueAttempt>>>({});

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
      const stable = !value.assignmentConflict && !changing;
      setStaffSessionTarget(
        current?.sessionId ?? null,
        stable && current?.status === "ACTIVE" && current.phase !== "FINISHED",
        stable && current?.status === "WAITING" && current.phase === "OBSERVATION",
      );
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

  const getQrRequestId = useCallback((key: string): string => {
    const cached = qrRequestIds.current.get(key);
    if (cached) return cached;

    let requestId: string | null = null;
    try {
      const stored = window.sessionStorage.getItem(key);
      if (stored !== null && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(stored)) {
        requestId = stored;
      }
    } catch {
      // sessionStorage may be unavailable; the in-memory map still prevents same-page duplicates.
    }
    requestId ??= crypto.randomUUID();
    qrRequestIds.current.set(key, requestId);
    try { window.sessionStorage.setItem(key, requestId); } catch { /* see above */ }
    return requestId;
  }, []);

  const issueQr = useCallback(async (teamId: TeamId, mode: QrIssueMode): Promise<void> => {
    const currentManagement = management;
    const deviceSwitch = currentManagement?.deviceSwitch;
    const currentSession = currentManagement?.currentSession;
    const device = deviceSwitch?.devices.find((candidate) => candidate.teamId === teamId);
    if (!isQrPreparation(currentManagement) || deviceSwitch === null || deviceSwitch === undefined
      || currentSession === null || currentSession === undefined
      || device === undefined || !device.assigned || !device.qrIssueAllowed) {
      throw new Error(`チーム${teamId}のQRを発行できる切替状態ではありません。最新状態を確認してください。`);
    }

    const previousAttempt = qrIssueAttempts[teamId];
    const attemptMatches = previousAttempt?.switchId === deviceSwitch.switchId
      && previousAttempt.assignmentVersion === device.assignmentVersion;
    const qrFailure = device.failure !== null
      && ["QR_RENDER_FAILED", "QR_UNAVAILABLE", "QR_EXPIRED"].includes(device.failure.errorCode);
    if (mode === "initial" && (device.status !== "CONNECTED" || device.latestIssue !== null || attemptMatches)) {
      throw new Error(`チーム${teamId}は初回QR発行の対象ではありません。`);
    }
    if (mode === "retry" && (device.latestIssue !== null || !attemptMatches || previousAttempt?.status !== "failed")) {
      throw new Error(`チーム${teamId}に再試行できるQR発行要求がありません。`);
    }
    if (mode === "reissue" && !device.latestIssue?.expired && !qrFailure) {
      throw new Error(`チーム${teamId}のQRはまだ再発行できません。現在のQRを確認してください。`);
    }

    const issueKey = `${deviceSwitch.switchId}:${device.assignmentVersion}:${teamId}`;
    const previousIssueId = device.latestIssue?.issueRequestId ?? device.failure?.issueRequestId ?? "none";
    const storageKey = `machikane:staff-join-qr:${issueKey}:${mode === "reissue" ? `reissue:${previousIssueId}` : "initial"}`;
    const requestId = getQrRequestId(storageKey);
    const attempt: QrIssueAttempt = {
      switchId: deviceSwitch.switchId,
      assignmentVersion: device.assignmentVersion,
      requestId,
      previousIssueRequestId: device.latestIssue?.issueRequestId ?? null,
      status: "sending",
    };
    setQrIssueAttempts((current) => ({ ...current, [teamId]: attempt }));

    try {
      await issueParticipantJoinQr(currentSession.sessionId, teamId, requestId);
      setQrIssueAttempts((current) => ({ ...current, [teamId]: { ...attempt, status: "accepted" } }));
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : "QR発行に失敗しました。";
      setQrIssueAttempts((current) => ({ ...current, [teamId]: { ...attempt, status: "failed", message } }));
      // The team card reconciles this failure with the next Server snapshot. A global
      // actionError would outlive a successful issue whose RESULT alone was lost.
    }
  }, [getQrRequestId, management, qrIssueAttempts]);

  useEffect(() => {
    const deviceSwitch = management?.deviceSwitch;
    if (isMock || !fresh || busy || !isConnected() || !isQrPreparation(management)
      || deviceSwitch === null || deviceSwitch === undefined) return;

    const eligible = deviceSwitch.devices.filter((device) => device.assigned && device.status === "CONNECTED"
      && device.qrIssueAllowed && device.latestIssue === null
      && !(qrIssueAttempts[device.teamId]?.switchId === deviceSwitch.switchId
        && qrIssueAttempts[device.teamId]?.assignmentVersion === device.assignmentVersion));
    if (eligible.length === 0) return;

    void perform(async () => {
      await Promise.all(eligible.map((device) => issueQr(device.teamId, "initial")));
    });
  }, [management, fresh, busy, qrIssueAttempts, issueQr, perform]);

  const error = actionError ?? connectionError;
  return (
    <Context.Provider value={{ management, fresh, busy, error, refresh, perform, qrIssueAttempts, issueQr }}>
      {!isProjection && <nav aria-label="スタッフ画面" className="flex flex-wrap items-center justify-between gap-3 border-b border-base-line bg-base-panel px-6 py-3 text-sm">
        <div className="flex gap-5"><Link href="/staff">ダッシュボード</Link><Link href="/staff/cue">演出キュー</Link><Link href="/staff/nova/control">NOVA操作</Link></div>
        {isMock && <span className="text-signal-amber">モック表示</span>}
      </nav>}
      {!isProjection && !isMock && error && <p role="alert" className="mx-auto max-w-6xl px-6 py-3 text-sm text-signal-red">{error}</p>}
      {!isProjection && !isMock && !fresh && <p role="status" className="mx-auto max-w-6xl px-6 py-3 text-sm text-signal-amber">最新の状態を確認しています。確認できるまで運営操作を止めています。</p>}
      {children}
    </Context.Provider>
  );
}
