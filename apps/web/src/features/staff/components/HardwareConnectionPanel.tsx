"use client";

import { useEffect, useRef, useState } from "react";
import type { StaffHardwareStatus, UpdateHardwareDeviceConfiguration } from "@machikane/ts-contracts";
import { Badge } from "@/components/ui/Badge";
import { isMock } from "@/lib/api";
import { StaffHttpError, staffHttp } from "../session-management/http";
import { useStaffAuth } from "./StaffAuthGate";
import { hardwareSettingsConflict, startHardwareSettingsDraft, syncHardwareSettingsDraft } from "./hardware-settings";

const PATH = "/api/admin/hardware";
const POLL_INTERVAL_MS = 3_000;

export function HardwareConnectionPanel() {
  const { requireLogin } = useStaffAuth();
  const [status, setStatus] = useState<StaffHardwareStatus | null>(null);
  const [fresh, setFresh] = useState(false);
  const [editor, setEditor] = useState<UpdateHardwareDeviceConfiguration | null>(null);
  const [saveConflict, setSaveConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const generation = useRef(0);
  const savingRef = useRef(false);
  const mounted = useRef(false);
  const draft = editor?.configuration;
  const conflict = saveConflict || !!(editor && status && hardwareSettingsConflict(editor, status.configuration));

  useEffect(() => {
    const generationRef = generation;
    mounted.current = true;
    if (isMock) return () => { mounted.current = false; };
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        if (savingRef.current) return;
        const requestGeneration = ++generation.current;
        try {
          const value = await staffHttp<StaffHardwareStatus>(PATH);
          if (stopped || requestGeneration !== generation.current) return;
          setStatus(value);
          setEditor((current) => syncHardwareSettingsDraft(current, value.configuration));
          setFresh(true);
        } catch (failure) {
          if (stopped || requestGeneration !== generation.current) return;
          setFresh(false);
          if (failure instanceof StaffHttpError && failure.status === 401) requireLogin();
        }
      } finally {
        if (!stopped) timer = setTimeout(poll, POLL_INTERVAL_MS);
      }
    }
    // Start asynchronously, including after StrictMode's effect cleanup.
    timer = setTimeout(poll, 0);
    return () => {
      stopped = true;
      mounted.current = false;
      generationRef.current++;
      clearTimeout(timer);
    };
  }, [requireLogin]);

  async function save() {
    if (!editor || !draft || conflict || isMock || savingRef.current || !fresh) return;
    const configuration = { soundClientId: draft.soundClientId.trim(), ledClientId: draft.ledClientId.trim() };
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(configuration.soundClientId)
      || !/^[A-Za-z0-9_-]{1,64}$/.test(configuration.ledClientId)
      || configuration.soundClientId === configuration.ledClientId) {
      setError("端末IDは1〜64文字の英数字・ハイフン・アンダースコアで入力し、音PCとLEDで別々にしてください。");
      return;
    }
    savingRef.current = true;
    generation.current++;
    setSaving(true);
    setFresh(false);
    setError(null);
    setNotice(null);
    try {
      const value = await staffHttp<StaffHardwareStatus>(PATH, { configuration, expectedConfiguration: editor.expectedConfiguration } satisfies UpdateHardwareDeviceConfiguration);
      if (!mounted.current) return;
      setStatus(value);
      setEditor(startHardwareSettingsDraft(value.configuration));
      setSaveConflict(false);
      setFresh(true);
      setNotice("確認対象の端末IDを保存しました。");
    } catch (failure) {
      if (!mounted.current) return;
      if (failure instanceof StaffHttpError && failure.status === 401) requireLogin();
      if (failure instanceof StaffHttpError && failure.code === "CONFLICT") setSaveConflict(true);
      setError(failure instanceof Error ? failure.message : "端末IDを保存できませんでした。");
    } finally {
      savingRef.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  const devices = status?.devices ?? [
    { kind: "SOUND", clientId: "", connected: false },
    { kind: "LED", clientId: "", connected: false },
  ];

  return (
    <section aria-label="Hardware接続状態" className="rounded-lg border border-base-line bg-base-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-line px-4 py-3">
        <h2 className="text-sm font-medium text-white">Hardware接続状態</h2>
        <span className="text-xs text-signal-dim">{isMock ? "モックでは接続を確認できません" : "3秒ごとに自動更新"}</span>
      </div>
      <div className="space-y-4 p-4">
        {!isMock && !fresh && <p role="status" className="text-sm text-signal-amber">接続状態を確認できていません。Serverとの通信を確認中です。</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          {devices.map((device) => (
            <div key={device.kind} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-base-line p-3">
              <div className="min-w-0">
                <p className="text-sm text-white">{device.kind === "SOUND" ? "音PC" : "LED"}</p>
                <p className="break-all font-mono text-xs text-signal-dim">{device.clientId || "端末ID未取得"}</p>
              </div>
              <Badge tone={!fresh ? "dim" : device.connected ? "green" : "red"}>
                {!fresh ? "未確認" : device.connected ? "接続済み" : "未接続"}
              </Badge>
            </div>
          ))}
        </div>
        <p className="text-xs text-signal-dim">Serverが認識している認証済み接続です。切断の検知には時間差があります。音・光の動作は実機で確認してください。</p>
        {fresh && status && <p className="text-xs text-signal-dim">最終確認：{new Date(status.checkedAt).toLocaleTimeString("ja-JP")}</p>}
        {fresh && status && status.otherConnectedClientIds.length > 0 && (
          <p className="break-words text-xs text-signal-amber">設定以外の接続中端末：{status.otherConnectedClientIds.join("、")}</p>
        )}
        <details>
          <summary className="min-h-11 cursor-pointer py-3 text-sm text-signal-cyan">確認対象の端末IDを設定</summary>
          <form className="space-y-3 pt-2" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <p className="text-xs text-signal-dim">各機器がCLIENT_HELLOで送るclientIdに合わせてください。設定は全スタッフ共通で、セッションを切り替えても維持します。</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {(["soundClientId", "ledClientId"] as const).map((key) => (
                <label key={key} className="block text-sm text-white">
                  {key === "soundClientId" ? "音PCのclientId" : "LEDのclientId"}
                  <input value={draft?.[key] ?? ""} maxLength={64} required disabled={isMock || !draft || saving}
                    onChange={(event) => {
                      const value = event.target.value;
                      setEditor((current) => current ? { ...current, configuration: { ...current.configuration, [key]: value } } : current);
                      setNotice(null);
                    }}
                    className="mt-1 block min-h-11 w-full rounded border border-base-line bg-base-bg px-3 py-2 font-mono text-base text-white disabled:opacity-40" />
                </label>
              ))}
            </div>
            {conflict && <div role="alert" className="space-y-2 text-sm text-signal-amber">
              <p>別のスタッフが端末IDを更新しました。入力中の内容を破棄し、最新設定を読み込んでから編集し直してください。</p>
              <button type="button" disabled={!fresh || !status || saving}
                onClick={() => {
                  if (!status || !fresh || saving) return;
                  setEditor(startHardwareSettingsDraft(status.configuration));
                  setSaveConflict(false);
                  setError(null);
                  setNotice(null);
                }}
                className="min-h-11 rounded-lg border border-base-line px-4 py-2 text-white disabled:opacity-40">
                入力を破棄して最新設定を読み込む
              </button>
            </div>}
            <button type="submit" disabled={isMock || !fresh || !draft || saving || conflict}
              className="min-h-11 rounded-lg border border-base-line bg-base-panel2 px-4 py-2 text-sm font-semibold text-white transition hover:border-signal-cyan disabled:cursor-not-allowed disabled:opacity-40">
              {saving ? "保存中…" : "端末IDを保存"}
            </button>
            {error && <p role="alert" className="text-sm text-signal-red">{error}</p>}
            {notice && <p role="status" className="text-sm text-signal-green">{notice}</p>}
          </form>
        </details>
      </div>
    </section>
  );
}
