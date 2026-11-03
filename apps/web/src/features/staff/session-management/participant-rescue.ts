import type { TeamId } from "@machikane/core";
import type { StaffSessionManagement } from "@machikane/ts-contracts";
import { staffHttp } from "./http";

/**
 * 参加者端末の再登録（救済QR）。
 *
 * 参加者がプライベートブラウズのウィンドウを閉じた・端末を替えたなどで参加者 Cookie を失ったとき、
 * Staff 画面に、そのチーム用の短い期限の参加登録 QR を出す。AR には出さない（プレイ中の AR 画面を
 * ふさがないため）。読み取ると、それまでの端末の登録は無効になる（Server が close 4001 で切る）。
 */
export type ParticipantRescue = { teamId: TeamId; joinUrl: string; expiresAt: string };

export function participantRescuePath(sessionId: string, teamId: TeamId): string {
  return `/api/admin/sessions/${encodeURIComponent(sessionId)}/teams/${teamId}/participant-rescue`;
}

/** 押すたびに新しい code を発行する（前に出した救済 QR は使えなくなる） */
export async function requestParticipantRescue(sessionId: string, teamId: TeamId): Promise<ParticipantRescue> {
  const result = await staffHttp<ParticipantRescue>(participantRescuePath(sessionId, teamId), {});
  return { teamId, joinUrl: result.joinUrl, expiresAt: result.expiresAt };
}

/** モック: 参加者 Web のモックは join code `A`〜`D` をそのチームとして受け付ける */
export function mockParticipantRescue(origin: string, teamId: TeamId, now = Date.now()): ParticipantRescue {
  return { teamId, joinUrl: new URL(`/join?code=${teamId}`, origin).toString(), expiresAt: new Date(now + 5 * 60_000).toISOString() };
}

/**
 * 救済 QR を出せる回か。開始前（準備中）と進行中だけ。終わった回は Server も拒否する。
 * どのチームが一度でも参加登録したかは Server が確かめる（未登録のチームは TEAM_NOT_JOINED）。
 */
export function participantRescueSessionId(management: StaffSessionManagement | null): string | null {
  const current = management?.currentSession;
  if (!current || current.status === "FINISHED" || current.phase === "FINISHED") return null;
  return current.sessionId;
}
