"use client";

import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { TeamId } from "@machikane/core";
import { isMock } from "@/lib/api";
import { useStaffSession } from "@/features/staff/session-management/StaffSessionProvider";
import {
  mockParticipantRescue,
  participantRescueSessionId,
  requestParticipantRescue,
  type ParticipantRescue,
} from "@/features/staff/session-management/participant-rescue";

const TEAMS: readonly TeamId[] = ["A", "B", "C", "D"];
const button = "min-h-11 rounded-lg border border-base-line bg-base-panel2 px-4 py-2 text-sm font-semibold text-white transition hover:border-signal-cyan disabled:cursor-not-allowed disabled:opacity-40";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
}

/**
 * 参加者端末の再登録（救済QR）。
 *
 * シークレットモードのウィンドウを閉じた・電池が切れて端末を替えたなどで、参加者の画面が
 * 「参加登録を確認できません」になったときに使う。チームの進行は Server にあるので、
 * 新しい端末で読み取れば、いまの段階から続けられる。
 *
 * 押す前に確認を挟む。読み取ると、それまでの端末の登録は無効になるため。
 */
export function ParticipantRescuePanel({ fallbackSessionId }: { fallbackSessionId: string | null }) {
  const { management } = useStaffSession();
  const sessionId = isMock ? fallbackSessionId : participantRescueSessionId(management);
  // 別の回に切り替わったら作り直し、前の回の QR・確認・エラーを持ち越さない
  return <RescueControls key={sessionId ?? ""} sessionId={sessionId} />;
}

function RescueControls({ sessionId }: { sessionId: string | null }) {
  const { fresh, busy } = useStaffSession();
  const [confirming, setConfirming] = useState<TeamId | null>(null);
  const [pending, setPending] = useState<TeamId | null>(null);
  const [rescue, setRescue] = useState<ParticipantRescue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const disabled = sessionId === null || pending !== null || (!isMock && (!fresh || busy));

  // 期限が来たら QR を消す（読み取っても EXPIRED になるだけなので、見せ続けない）
  useEffect(() => {
    if (rescue === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [rescue]);
  const visible = rescue !== null && Date.parse(rescue.expiresAt) > now ? rescue : null;

  async function issue(teamId: TeamId) {
    if (sessionId === null) return;
    setConfirming(null);
    setPending(teamId);
    setError(null);
    try {
      const result = isMock
        ? mockParticipantRescue(window.location.origin, teamId)
        : await requestParticipantRescue(sessionId, teamId);
      setNow(Date.now());
      setRescue(result);
    } catch (cause) {
      setRescue(null);
      setError(cause instanceof Error ? cause.message : "QRを発行できませんでした。");
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-labelledby="participant-rescue-heading" className="rounded-lg border border-base-line bg-base-panel p-4">
      <h2 id="participant-rescue-heading" className="text-sm font-medium text-white">参加者端末の再登録</h2>
      <p className="mt-1 text-xs text-signal-dim">
        参加者がブラウザ（シークレットモードなど）を閉じた・端末を替えたために「参加登録を確認できません」と出たときに使います。
        そのチーム用の登録QRをこの画面に表示し、参加者のスマートフォンで読み取ってもらいます。進行状況はそのまま引き継がれます。
      </p>
      <p className="mt-1 text-xs text-signal-amber">
        読み取ると、それまでの端末の登録は無効になります。QRの有効期限は5分です。
      </p>
      {sessionId === null && (
        <p className="mt-2 text-xs text-signal-dim">準備中または進行中の回があるときに使えます。</p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {TEAMS.map((teamId) => (
          <button key={teamId} className={button} disabled={disabled} onClick={() => setConfirming(teamId)}>
            {pending === teamId ? `チーム ${teamId} のQRを発行中…` : `チーム ${teamId} の再登録QR`}
          </button>
        ))}
      </div>

      {confirming && (
        <div role="alertdialog" aria-label={`チーム ${confirming} の再登録の確認`} className="mt-3 rounded border border-signal-amber/40 bg-signal-amber/10 p-3 text-xs text-signal-amber">
          <p>チーム {confirming} の再登録QRを表示します。読み取った端末に登録が移り、いまの端末はゲームから切断されます。</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className={button} disabled={disabled} onClick={() => void issue(confirming)}>表示する</button>
            <button className={button} onClick={() => setConfirming(null)}>やめる</button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded border border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">{error}</p>
      )}

      {visible && (
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="space-y-2 text-sm text-white">
            <p className="font-semibold">チーム {visible.teamId} の再登録QR</p>
            <p className="text-xs text-signal-dim">
              {formatTime(visible.expiresAt)} まで有効（残り {Math.max(0, Math.ceil((Date.parse(visible.expiresAt) - now) / 1000))} 秒）。
              参加者のスマートフォンのカメラで読み取ってもらってください。シークレットモードではなく、通常のブラウザで開くよう案内してください。
            </p>
            <button className={button} onClick={() => setRescue(null)}>QRを閉じる</button>
          </div>
          <div className="justify-self-start rounded-lg bg-white p-3 sm:justify-self-end">
            <QRCodeSVG value={visible.joinUrl} size={224} level="M" marginSize={4} title={`チーム ${visible.teamId} の再登録用QRコード`} />
          </div>
        </div>
      )}
    </section>
  );
}
