"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TeamId } from "@machikane/core";
import { isMock } from "@/lib/api";
import { useStaffAuth } from "../components/StaffAuthGate";
import { useStaffSession } from "./StaffSessionProvider";
import { StaffHttpError, staffHttp } from "./http";

const TEAM_SLOTS: readonly TeamId[] = ["A", "B", "C", "D"];
const button = "min-h-11 rounded-lg border border-base-line bg-base-panel2 px-4 py-2 text-sm font-semibold text-white transition hover:border-signal-cyan disabled:cursor-not-allowed disabled:opacity-40";

type ArDevice = {
  clientId: string;
  teamSlot: TeamId | null;
  assignment: { sessionId: string; teamId: TeamId } | null;
  assignmentVersion: number;
  switchId: string | null;
  revoked: boolean;
};

type DeviceListResponse = { devices: ArDevice[] };
type RegisterResponse = {
  clientId: string;
  teamSlot: TeamId;
  credential: string;
  revokedClientIds: string[];
};
type PendingAction = { kind: "register" | "revoke"; teamSlot: TeamId } | null;

function apiErrorMessage(error: unknown): string {
  if (!(error instanceof StaffHttpError)) return "端末操作に失敗しました。通信状態を確認してください。";
  if (error.status === 401) return "スタッフログインの有効期限が切れました。再度ログインしてください。";
  if (error.status === 403) return "この操作は許可されていません。";
  if (error.code === "INVALID_REQUEST") return "端末IDは英数字、ハイフン、アンダースコアで入力してください。";
  if (error.code === "NOT_FOUND") return "対象の端末が見つかりません。最新状態を読み直してください。";
  if (error.code === "UNAVAILABLE") return "Serverに接続できません。状態を確認してから再試行してください。";
  return `端末操作に失敗しました（${error.code}）。`;
}

export function ArDeviceManagementPanel() {
  const { requireLogin } = useStaffAuth();
  const { busy: sessionBusy, refresh: refreshSessionManagement } = useStaffSession();
  const [devices, setDevices] = useState<ArDevice[]>([]);
  const [clientIds, setClientIds] = useState<Partial<Record<TeamId, string>>>({});
  const [listLoaded, setListLoaded] = useState(false);
  const [loading, setLoading] = useState(!isMock);
  const [saving, setSaving] = useState<TeamId | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [issued, setIssued] = useState<RegisterResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const requestGeneration = useRef(0);
  // Every list request shares one generation, including the initial StrictMode request.
  // Older replies must never replace a newer registration or a refreshed list.
  const loadDevices = useCallback(() => {
    if (isMock) return Promise.resolve();
    const generation = ++requestGeneration.current;
    return staffHttp<DeviceListResponse>("/api/admin/devices").then((result) => {
      if (generation !== requestGeneration.current) return;
      if (!result || !Array.isArray(result.devices)) throw new Error("Invalid device list");
      const nextClientIds: Partial<Record<TeamId, string>> = {};
      for (const teamSlot of TEAM_SLOTS) {
        const device = result.devices.find((candidate) => candidate.teamSlot === teamSlot);
        if (device) nextClientIds[teamSlot] = device.clientId;
      }
      setDevices(result.devices);
      setListLoaded(true);
      setClientIds(nextClientIds);
    }).catch((failure) => {
      if (generation !== requestGeneration.current) return;
      if (failure instanceof StaffHttpError && failure.status === 401) requireLogin();
      setError(apiErrorMessage(failure));
    }).finally(() => {
      if (generation === requestGeneration.current) setLoading(false);
    });
  }, [requireLogin]);

  const refreshDevices = useCallback(async () => {
    if (isMock) return;
    setLoading(true);
    setListLoaded(false);
    setError("");
    await loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    void loadDevices();
    return () => { requestGeneration.current += 1; };
  }, [loadDevices]);

  const deviceForSlot = (teamSlot: TeamId) => devices.find((device) => device.teamSlot === teamSlot) ?? null;

  async function register(teamSlot: TeamId) {
    const clientId = (clientIds[teamSlot] ?? "").trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(clientId)) {
      setError("端末IDは1〜64文字の英数字、ハイフン、アンダースコアで入力してください。");
      setPending(null);
      return;
    }
    const deviceInOtherSlot = devices.find((device) => device.clientId === clientId
      && device.teamSlot !== null && device.teamSlot !== teamSlot);
    if (deviceInOtherSlot) {
      setError(`端末 ${clientId} はすでにチーム${deviceInOtherSlot.teamSlot ?? "?"}に登録されています。別の端末IDを指定してください。`);
      setPending(null);
      return;
    }

    setSaving(teamSlot);
    setPending(null);
    setIssued(null);
    setCopied(false);
    setError("");
    setNotice("");
    try {
      const result = await staffHttp<RegisterResponse>("/api/admin/devices", { clientId, teamSlot });
      setIssued(result);
      setNotice(result.revokedClientIds.length > 0
        ? `チーム${teamSlot}の端末を登録しました。旧端末 ${result.revokedClientIds.join(", ")} は失効しました。`
        : `チーム${teamSlot}の端末を登録しました。`);
      await refreshDevices();
      await refreshSessionManagement();
    } catch (failure) {
      if (failure instanceof StaffHttpError && failure.status === 401) requireLogin();
      setError(apiErrorMessage(failure));
    } finally {
      setSaving(null);
    }
  }

  async function revoke(teamSlot: TeamId) {
    const device = deviceForSlot(teamSlot);
    if (!device) return;
    setSaving(teamSlot);
    setPending(null);
    setIssued(null);
    setError("");
    setNotice("");
    try {
      await staffHttp(`/api/admin/devices/${encodeURIComponent(device.clientId)}/revoke`, {});
      setNotice(`チーム${teamSlot}の端末 ${device.clientId} を失効しました。`);
      await refreshDevices();
      await refreshSessionManagement();
    } catch (failure) {
      if (failure instanceof StaffHttpError && failure.status === 401) requireLogin();
      setError(apiErrorMessage(failure));
    } finally {
      setSaving(null);
    }
  }

  async function copyCredential() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.credential);
      setCopied(true);
    } catch {
      setError("自動コピーできませんでした。表示中のcredentialを選択してコピーしてください。");
    }
  }

  return (
    <section aria-labelledby="ar-device-management-title" className="rounded-xl border border-base-line bg-base-panel p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ar-device-management-title" className="text-lg font-semibold text-white">AR端末管理</h2>
        <button type="button" className={button} disabled={isMock || loading || sessionBusy || saving !== null} onClick={() => void refreshDevices()}>
          {loading ? "読込中…" : "端末一覧を更新"}
        </button>
      </div>

      <p className="mt-2 text-sm text-signal-dim">
        A〜DのAR端末を登録・交換します。登録後に発行されるcredentialをAR端末へ設定してください。
      </p>
      {isMock && <p className="mt-3 rounded border border-signal-amber/40 bg-signal-amber/10 px-3 py-2 text-sm text-signal-amber">モック表示中です。実際の端末登録にはServer接続が必要です。</p>}
      {listLoaded && devices.some((device) => device.teamSlot === null) && <p className="mt-3 rounded border border-signal-amber/40 bg-signal-amber/10 px-3 py-2 text-sm text-signal-amber">
        チーム枠が未設定の端末があります：{devices.filter((device) => device.teamSlot === null).map((device) => device.clientId).join("、")}。該当IDをチーム枠へ登録し直すと、その端末のcredentialが再発行されます。
      </p>}
      {error && <p role="alert" className="mt-3 rounded border border-signal-red/40 bg-signal-red/10 px-3 py-2 text-sm text-signal-red">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded border border-signal-green/40 bg-signal-green/10 px-3 py-2 text-sm text-signal-green">{notice}</p>}

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {TEAM_SLOTS.map((teamSlot) => {
          const device = deviceForSlot(teamSlot);
          const clientId = clientIds[teamSlot] ?? "";
          const actionPending = pending?.teamSlot === teamSlot ? pending : null;
          const disabled = isMock || !listLoaded || loading || sessionBusy || saving !== null;
          return (
            <article key={teamSlot} className="space-y-3 rounded-lg border border-base-line bg-base-bg p-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-semibold text-white">チーム {teamSlot}</h3>
                <span className={`text-xs ${device ? "text-signal-green" : "text-signal-dim"}`}>{device ? "登録済み" : "未登録"}</span>
              </div>
              {device && <div className="text-sm text-signal-dim">
                <p>端末ID：<code className="break-all text-white">{device.clientId}</code></p>
                <p className="mt-1">割当：{device.assignment ? `${device.assignment.sessionId} / チーム${device.assignment.teamId}` : "未割当"}</p>
              </div>}
              <label className="block text-xs text-signal-dim" htmlFor={`ar-device-client-${teamSlot}`}>
                {device ? "登録・交換する端末ID" : "端末ID"}
                <input
                  id={`ar-device-client-${teamSlot}`}
                  value={clientId}
                  maxLength={64}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => {
                    setClientIds((current) => ({ ...current, [teamSlot]: event.target.value }));
                    setIssued((current) => current?.teamSlot === teamSlot ? null : current);
                    setPending(null);
                    setError("");
                  }}
                  placeholder={`例: ipad-ar-${teamSlot.toLowerCase()}`}
                  className="mt-1 min-h-11 w-full rounded border border-base-line bg-base-panel px-3 py-2 font-mono text-sm text-white placeholder:text-signal-dim focus:border-signal-cyan focus:outline-none"
                />
              </label>
              <p className="text-xs text-signal-dim">
                同じIDならcredentialを再発行します。別のIDならこのチーム枠の旧端末を失効して交換します。
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} disabled={disabled || clientId.trim().length === 0} onClick={() => { setError(""); setPending({ kind: "register", teamSlot }); }}>
                  {device ? "登録・credential再発行" : "端末を登録"}
                </button>
                {device && <button type="button" className={`${button} border-signal-red/40`} disabled={disabled} onClick={() => { setError(""); setPending({ kind: "revoke", teamSlot }); }}>
                  端末を失効
                </button>}
              </div>
              {actionPending && <div role="alertdialog" aria-label={`チーム${teamSlot}の端末操作確認`} className="space-y-3 rounded border border-signal-amber/50 bg-signal-amber/10 p-3 text-sm">
                <p className="text-signal-amber">
                  {actionPending.kind === "revoke"
                    ? `${device?.clientId ?? "端末"}の認証を失効し、接続中なら切断します。`
                    : device
                      ? `チーム${teamSlot}の登録を更新します。旧credentialは無効になり、接続中の端末は切断されます。`
                      : `端末 ${clientId.trim()} をチーム${teamSlot}に登録します。`}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={`${button} border-signal-amber`} disabled={disabled} onClick={() => void (actionPending.kind === "revoke" ? revoke(teamSlot) : register(teamSlot))}>
                    {saving === teamSlot ? "処理中…" : "実行する"}
                  </button>
                  <button type="button" className={button} disabled={saving !== null} onClick={() => setPending(null)}>キャンセル</button>
                </div>
              </div>}
            </article>
          );
        })}
      </div>

      {issued && <div className="mt-5 space-y-3 rounded-lg border border-signal-amber/50 bg-signal-amber/10 p-4">
        <h3 className="font-semibold text-white">チーム{issued.teamSlot}のcredential（今回だけ表示）</h3>
        <p className="text-sm text-signal-amber">この値は再表示できません。AR端末へ安全に設定してください。紛失した場合は同じ端末IDで再発行します。</p>
        <code className="block break-all rounded bg-base-bg p-3 font-mono text-sm text-white">{issued.credential}</code>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={button} onClick={() => void copyCredential()}>{copied ? "コピーしました" : "credentialをコピー"}</button>
          <button type="button" className={button} onClick={() => { setIssued(null); setCopied(false); }}>表示を閉じる</button>
        </div>
        <p className="text-xs text-signal-dim">ARは`clientId`「{issued.clientId}」とこのcredentialを`CLIENT_HELLO`に設定します。</p>
      </div>}
    </section>
  );
}
