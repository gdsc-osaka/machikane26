"use client";

import { useState } from "react";
import { Team } from "@machikane/core";
import {
  PROGRESS_LABEL,
  PROGRESS_TONE,
  retryHint,
} from "@/features/staff/labels";
import {
  observationByPoint,
  isArConnected,
  teamPuzzle,
  teamOfPoint,
  teamProgress,
} from "@machikane/core";
import { GameSession } from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";
import { useAction } from "@/features/staff/hooks/useAction";

export function TeamCard({ team, session }: { team: Team; session: GameSession }) {
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const { run, error, retryable, busy } = useAction();
  const hint = retryHint(retryable);
  // 小謎は1チーム1地点（2026-10-06 変更）。
  const observations = observationByPoint(session).filter(
    (r) => teamOfPoint(session, r.pointId) === team.teamId
  );
  const puzzle = teamPuzzle(session, team.teamId);
  // null は「情報が無い」。切断と区別する
  const arConnected = isArConnected(session, team.teamId);
  /**
   * ARの接続を要求するのは大謎のStep指定だけ（database-design 6.3）。
   *
   * あれは接続中のAR端末へ直接送る指示なので、未接続では届かない。ほかの強制操作は
   * サーバーの状態を書き換えるだけなのでARが落ちていても通る。一括で止めると、
   * AR障害のときにこそ必要な救済操作まで使えなくなる。
   *
   * 止めるのは切断が分かっているときだけ。接続一覧が STATE_SYNC に無い間は
   * 情報が無いので止めない。押させて、サーバーの INVALID_STATE を画面に出す。
   * 未接続の検証の正本はサーバーなので、画面側で先に止めるのは親切さの範囲。
   */
  const arBlocked = busy || arConnected === false;
  const arBlockedReason =
    arConnected === false
      ? "対象チームのAR端末が接続していません。接続後に押し直してください"
      : undefined;
  const interferenceResolved = team.interferenceCleared && team.finalPuzzleUnlocked;
  const canForceClear = session.global.phase === "INTERFERENCE" && !interferenceResolved;
  const canMarkReady = session.global.phase !== "FINISHED" && team.coordinatesRevealed && !team.ready;
  /*
    中謎の正解は全チーム共通。両方合っていなければ不一致。
    正解が未取得（STATE_SYNCにまだ入っていない）なら判定しない。
  */
  const midMismatch =
    puzzle !== null &&
    (team.wavelength !== null || team.sensitivity !== null) &&
    (team.wavelength !== puzzle.correctWavelength ||
      team.sensitivity !== puzzle.correctSensitivity);
  // 表示は進行管理側と同じ桁数に揃える。生の浮動小数点をそのまま出すと読めない
  return (
    <div role="region" aria-label={`チーム ${team.teamId} の進行状況`} className="rounded-lg border border-base-line bg-base-panel">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-base-line px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-lg font-semibold text-white">{team.teamId}</span>
          <span className="text-sm text-signal-dim">{team.teamName}</span>
        </div>
        {/* 終わり方は全チーム共通なので、クリアの有無でバッジを分けない。
            どこまで進んだかは stage がそのまま示す。 */}
        <Badge tone={PROGRESS_TONE[teamProgress(session, team)]}>{PROGRESS_LABEL[teamProgress(session, team)]}</Badge>
      </div>

      <div className="space-y-3 px-4 py-3">
        {/* 謎ごとに、参加者の入力と正解を並べて出す。
            詰まった時にまず知りたいのは「どの謎で」なので、データの種類ではなく
            謎の単位でまとめる。 */}

        {/* ── 小謎 ───────────────────────────── */}
        <div className="rounded border border-base-line bg-base-panel2 p-2">
          {/*
            小謎で参加者が入れるのは水平角だけ。反応色はAR端末が認識する
            ので、ここには出さない。正誤はServerが判定する（2026-10-25 に
            判定する方針へ変更）。ここでは入力された角度と正解を並べて出す
          */}
          <div className="mb-1.5 text-xs font-medium text-white">小謎</div>
          {observations.map(({ pointId, observation }) => (
            <div key={pointId} className="space-y-0.5 font-mono text-xs">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="w-10 text-signal-dim">入力</span>
                {observation ? (
                  <>
                    {/* 保存されたことと正解したことは別。不正解でも観測は残る */}
                    <span
                      className={
                        observation.correct === true
                          ? "text-signal-green"
                          : observation.correct === false
                            ? "text-signal-red"
                            : "text-signal-dim"
                      }
                    >
                      {observation.correct === true
                        ? "正解"
                        : observation.correct === false
                          ? "不正解"
                          : "入力済み"}
                    </span>
                    <span className="text-white">
                      {observation.yaw !== null ? `${observation.yaw}°` : "—"}
                    </span>
                  </>
                ) : (
                  <span className="text-signal-amber">未入力</span>
                )}
              </div>
              {/* 正解はServerだけが持つ。STATE_SYNCで届くまでは「—」のまま */}
              <div className="flex flex-wrap items-baseline gap-x-2 text-signal-dim">
                <span className="w-10">正解</span>
                <span>{puzzle?.correctObservationYaw != null ? `${puzzle.correctObservationYaw}°` : "—"}</span>
              </div>
            </div>
          ))}
        </div>

        {/* ── 中謎 ───────────────────────────── */}
        <div className="rounded border border-base-line bg-base-panel2 p-2">
          <div className="mb-1.5 text-xs font-medium text-white">中謎</div>
          <div className="space-y-0.5 font-mono text-xs">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="w-10 text-signal-dim">入力</span>
              <span className="text-white">波長 {team.wavelength ?? "—"}</span>
              <span className="text-white">
                感度 {team.sensitivity ?? "—"}
              </span>
              {midMismatch && <span className="text-signal-red">正解と不一致</span>}
            </div>
            {/* 正解はServerだけが持つ。STATE_SYNCで届くまでは「—」のまま */}
            <div className="flex flex-wrap items-baseline gap-x-2 text-signal-dim">
              <span className="w-10">正解</span>
              <span>波長 {puzzle?.correctWavelength ?? "—"}</span>
              <span>
                感度 {puzzle?.correctSensitivity ?? "—"}
              </span>
            </div>
          </div>
        </div>

        {/* ── 大謎 ───────────────────────────── */}
        <div className="rounded border border-base-line bg-base-panel2 p-2">
          <div className="mb-1.5 text-xs font-medium text-white">
            大謎
          </div>
          <div className="space-y-0.5 font-mono text-xs">
            {/* ARが逆探知の完了時に表示した赤経・赤緯を、参加者がWebへ入れる */}
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="w-10 text-signal-dim">入力</span>
              <span className="text-white">赤経 {team.ra ?? "—"}</span>
              <span className="text-white">赤緯 {team.dec ?? "—"}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2 text-signal-dim">
              <span className="w-10">正解</span>
              <span>赤経 {puzzle?.correctRa ?? "—"}</span>
              <span>赤緯 {puzzle?.correctDec ?? "—"}</span>
            </div>
          </div>
        </div>

        {/* エラーリカバリー系（折りたたみ） */}
        <div className="rounded border border-base-line">
          <button
            onClick={() => setRecoveryOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 text-xs text-signal-amber"
          >
            <span>進行が止まった場合の対応</span>
            <span>{recoveryOpen ? "閉じる ▲" : "開く ▼"}</span>
          </button>

          {arConnected === false && (
            <div className="border-t border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
              AR未接続。大謎のStep指定は停止中です。中謎の強制突破・READY指定はAR接続を必要としません
            </div>
          )}

          {/* 押したのに何も起きない、を防ぐ。拒否された理由をそのまま出す */}
          {error && (
            <div role="alert" className="border-t border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
              {error}
              {hint && `（${hint}）`}
            </div>
          )}

          {recoveryOpen && (
            <div className="space-y-3 border-t border-base-line px-3 py-3">
              <p className="text-xs text-signal-dim">
                参加者の回答を代わりに送信する操作はありません。進行が止まったときは、下の強制操作で状態を進めます。
              </p>

              {/* 回答の値は変えず、Serverの進行状態だけを強制的に動かす */}
              <div className="border-b border-base-line pb-1 text-xs font-medium text-white">
                強制遷移
              </div>

              <div className="space-y-2">
                <div>
                  <div className="mb-1 text-xs text-signal-dim">
                    中謎（突破扱いにして大謎を解放する）
                  </div>
                  <button
                    onClick={() => run(() => api.forceClearInterference(team.teamId))}
                    disabled={busy || !canForceClear}
                    title={interferenceResolved ? "中謎解除と大謎解放は確定済みです" : canForceClear ? "ARの応答を待たず、中謎解除と大謎解放を確定します" : "干渉中に操作できます"}
                    className="min-h-11 w-full rounded border border-signal-cyan/40 bg-signal-cyan/10 px-3 py-3 text-xs text-signal-cyan transition hover:bg-signal-cyan/20 disabled:opacity-50"
                  >
                    {interferenceResolved ? "中謎解除済み" : "中謎クリア扱いにする"}
                  </button>
                </div>

                <div>
                  <div className="mb-1 text-xs text-signal-dim">
                    大謎（完了済みStep数を指定してARへ戻す）
                  </div>
                  <div className="flex gap-2">
                    {([1, 2, 3] as const).map((step) => (
                      <button
                        key={step}
                        onClick={() => run(() => api.setFinalPuzzleStep(team.teamId, step))}
                        disabled={arBlocked}
                        title={
                          arBlockedReason ??
                          (step === 3
                            ? "3Step完了。ARに座標が出た状態まで進める"
                            : `Step ${step} まで完了した状態に戻す`)
                        }
                        className="flex-1 rounded border border-signal-cyan/40 bg-signal-cyan/10 px-2 py-1.5 text-xs text-signal-cyan transition hover:bg-signal-cyan/20 disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        Step {step}
                        <span className="ml-1 font-mono text-[11px] opacity-70">
                          {step === 1 ? "35%" : step === 2 ? "65%" : "100%"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-xs text-signal-dim">
                    座標が表示済みなら、回答値を変えずREADYまで進める
                  </div>
                  <button
                    onClick={() => run(() => api.markTeamReady(team.teamId))}
                    disabled={busy || !canMarkReady}
                    title={team.ready ? "READYは確定済みです" : team.coordinatesRevealed ? "解答値を変更せずREADYを確定します" : "座標表示の解禁後に操作できます"}
                    className="min-h-11 w-full rounded border border-signal-green/40 bg-signal-green/10 px-3 py-3 text-xs text-signal-green transition hover:bg-signal-green/20 disabled:opacity-50"
                  >
                    {team.ready ? "READY済み" : "READYにする"}
                  </button>
                  {!team.coordinatesRevealed && <p className="mt-1 text-xs text-signal-dim">座標表示が解禁されると操作できます。</p>}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
