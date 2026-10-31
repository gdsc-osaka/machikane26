"use client";

import { GameSession } from "@machikane/core";
import { PHASE_LABEL, PHASE_TONE } from "@/features/staff/labels";
import { Badge } from "@/components/ui/Badge";

/**
 * どのセッションの、どのフェーズを見ているかを示すヘッダー。
 *
 * 進行の操作はここに置かない。ゲーム開始から停止波までは一続きの手順なので、
 * /staff/cue（進行）へまとめてある。押す判断に使う件数も、同じ理由でそちらにある。
 */
export function PhaseBar({ session }: { session: GameSession }) {
  const globalState = session.global;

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
          <span className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-signal-dim">
            {globalState.sessionStatus === "ACTIVE"
              ? "ゲーム開始済み"
              : globalState.sessionStatus === "FINISHED" ? "セッション終了済み" : "ゲーム開始待ち"}
          </span>
        </div>
      </div>
    </header>
  );
}
