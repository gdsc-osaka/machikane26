"use client";

import { GameSession } from "@machikane/core";
import { correctObservationProgress, observationProgress, readyTeamIds } from "@machikane/core";
import { PHASE_LABEL, PHASE_TONE, retryHint } from "@/features/staff/labels";
import { Badge } from "@/components/ui/Badge";

/**
 * 進行確認用のヘッダー。
 *
 * 手動の演出（Analysis・未知信号・停止波）は別端末の /staff/cue が持つので、
 * ここには置かず、状況の表示だけを行う。
 */
export function PhaseBar({ session }: { session: GameSession }) {
  const globalState = session.global;
  // null は「サーバーから観測が届いていないので件数が分からない」
  const observed = observationProgress(session);
  const observationComplete = observed !== null && observed.done >= observed.total;
  // 回答が来たことと正解したことは別。不正解でも観測は保存される
  const correct = correctObservationProgress(session);

  // クリア済みも READY を通過しているので、停止信号を出せる側として数える
  const finishedCount =
    readyTeamIds(session).length + session.teams.filter((t) => t.result === "CLEARED").length;
  const allFinished = finishedCount >= session.teams.length;

  return (
    <header className="sticky top-0 z-10 border-b border-base-line bg-base-bg/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-white">研究室モニター</h1>
          <span className="break-all font-mono text-xs text-signal-dim">
            session: {globalState.sessionId}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-signal-dim">全体フェーズ</span>
          <Badge tone={PHASE_TONE[globalState.phase]}>{PHASE_LABEL[globalState.phase]}</Badge>

          {/* 演出端末が Analysis を出せる条件なので、進行側でも見えるようにしておく */}
          <span className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-signal-dim">
            観測データ{" "}
            <span className={observationComplete ? "text-signal-green" : "text-signal-amber"}>
              {observed === null ? "—" : `${observed.done} / ${observed.total}`}
            </span>
          </span>

          {/* 回答が来たことと正解したことは別。待つのか代理で入れるのかが変わる */}
          <span className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-signal-dim">
            正解{" "}
            <span
              className={
                correct !== null && correct.done >= correct.total
                  ? "text-signal-green"
                  : "text-signal-amber"
              }
            >
              {correct === null ? "—" : `${correct.done} / ${correct.total}`}
            </span>
          </span>

          {/* 停止信号を出せる条件。押すのは演出端末だが、待ち状況は進行側でも要る */}
          <span className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-signal-dim">
            READY{" "}
            <span className={allFinished ? "text-signal-green" : "text-signal-amber"}>
              {finishedCount} / {session.teams.length}
            </span>
          </span>
        </div>
      </div>
    </header>
  );
}
