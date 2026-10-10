"use client";

import { useState } from "react";
import { GameSession } from "@machikane/core";
import { observationProgress, readyTeamIds } from "@machikane/core";
import { PHASE_LABEL, PHASE_TONE } from "@/lib/labels";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";

/**
 * 進行確認用のヘッダー。
 *
 * 手動の演出（Analysis・暴走・停止信号）は別端末の /staff/cue が持つので、
 * ここには置かない。残っているのは状況の表示と、全体をやり直すリセットだけ。
 */
export function PhaseBar({ session }: { session: GameSession }) {
  const [confirmReset, setConfirmReset] = useState(false);

  const globalState = session.global;
  const { done: observedCount, total: observationTotal } = observationProgress(session);
  const observationComplete = observedCount >= observationTotal;

  // クリア済みも READY を通過しているので、停止信号を出せる側として数える
  const finishedCount =
    readyTeamIds(session).length + session.teams.filter((t) => t.stage === "cleared").length;
  const allFinished = finishedCount >= session.teams.length;

  return (
    <header className="sticky top-0 z-10 border-b border-base-line bg-base-bg/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-white">研究室モニター</h1>
          <span className="font-mono text-xs text-signal-dim">
            session: {globalState.sessionId.slice(0, 8)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-signal-dim">全体フェーズ</span>
          <Badge tone={PHASE_TONE[globalState.phase]}>{PHASE_LABEL[globalState.phase]}</Badge>

          {/* 演出端末が Analysis を出せる条件なので、進行側でも見えるようにしておく */}
          <span className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-signal-dim">
            観測データ{" "}
            <span className={observationComplete ? "text-signal-green" : "text-signal-amber"}>
              {observedCount} / {observationTotal}
            </span>
          </span>

          {/* 停止信号を出せる条件。押すのは演出端末だが、待ち状況は進行側でも要る */}
          <span className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-signal-dim">
            READY{" "}
            <span className={allFinished ? "text-signal-green" : "text-signal-amber"}>
              {finishedCount} / {session.teams.length}
            </span>
          </span>

          {globalState.analysisStarted && <Badge tone="dim">Analysis 実行済</Badge>}

          {!confirmReset ? (
            <button
              onClick={() => setConfirmReset(true)}
              className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs font-medium text-signal-dim transition hover:text-white"
            >
              この回を最初からやり直す
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded border border-signal-amber/40 bg-signal-amber/10 px-2 py-1">
              <span className="text-xs text-signal-amber">
                全チームを参加前に戻します。観測データも消えます。よいですか？
              </span>
              <button
                onClick={() => {
                  api.resetSession();
                  setConfirmReset(false);
                }}
                className="rounded bg-signal-amber px-2 py-0.5 text-xs font-semibold text-base-bg"
              >
                実行
              </button>
              <button
                onClick={() => setConfirmReset(false)}
                className="text-xs text-signal-dim transition hover:text-white"
              >
                取消
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
