"use client";

import { useState } from "react";
import { GameSession } from "@machikane/core";
import { observationProgress, readyTeamIds } from "@machikane/core";
import { PHASE_LABEL, PHASE_TONE, retryHint } from "@/features/staff/labels";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";
import { useAction } from "@/features/staff/hooks/useAction";

/**
 * 進行確認用のヘッダー。
 *
 * ゲーム開始と全体の進行状況を表示する。Analysis以降の演出キューは別端末の
 * /staff/cue で操作する。
 */
export function PhaseBar({ session, stale }: { session: GameSession; stale: boolean }) {
  const [confirmStart, setConfirmStart] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const { run, error, retryable, busy } = useAction();
  const hint = retryHint(retryable);

  const globalState = session.global;
  // null は「サーバーから観測が届いていないので件数が分からない」
  const observed = observationProgress(session);
  const observationComplete = observed !== null && observed.done >= observed.total;

  // クリア済みも READY を通過しているので、停止信号を出せる側として数える
  const finishedCount =
    readyTeamIds(session).length + session.teams.filter((t) => t.result === "CLEARED").length;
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

          {globalState.sessionStatus === "WAITING" && globalState.phase === "OBSERVATION" ? (
            !confirmStart ? (
              <button
                onClick={() => setConfirmStart(true)}
                disabled={stale || busy}
                className="min-h-11 rounded border border-signal-cyan/50 bg-signal-cyan/15 px-4 py-2 text-sm font-semibold text-signal-cyan transition hover:bg-signal-cyan/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                ゲームスタート
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded border border-signal-amber/40 bg-signal-amber/10 px-3 py-2">
                <span className="max-w-sm text-xs text-signal-amber">
                  Serverが現在のAR切替とQR準備完了を確認してから開始します。開始後、参加者Webは観測画面へ進み、Hardwareはこのsessionの演出信号を受け取ります。開始しますか？
                </span>
                <button
                  onClick={async () => {
                    await run(() => api.startGame());
                    setConfirmStart(false);
                  }}
                  disabled={stale || busy}
                  className="min-h-11 rounded bg-signal-cyan px-3 py-2 text-sm font-semibold text-base-bg disabled:cursor-not-allowed disabled:opacity-50"
                >
                  開始する
                </button>
                <button
                  onClick={() => setConfirmStart(false)}
                  disabled={busy}
                  className="min-h-11 px-3 py-2 text-sm text-signal-dim transition hover:text-white disabled:opacity-50"
                >
                  取消
                </button>
              </div>
            )
          ) : (
            <span className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-signal-dim">
              {globalState.sessionStatus === "ACTIVE"
                ? "ゲーム開始済み"
                : globalState.sessionStatus === "FINISHED" ? "セッション終了済み" : "ゲーム開始待ち"}
            </span>
          )}

          {/* 演出端末が Analysis を出せる条件なので、進行側でも見えるようにしておく */}
          <span className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-signal-dim">
            観測データ{" "}
            <span className={observationComplete ? "text-signal-green" : "text-signal-amber"}>
              {observed === null ? "—" : `${observed.done} / ${observed.total}`}
            </span>
          </span>

          {/* 停止信号を出せる条件。押すのは演出端末だが、待ち状況は進行側でも要る */}
          <span className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-signal-dim">
            READY{" "}
            <span className={allFinished ? "text-signal-green" : "text-signal-amber"}>
              {finishedCount} / {session.teams.length}
            </span>
          </span>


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
                onClick={async () => {
                  await run(() => api.resetSession());
                  setConfirmReset(false);
                }}
                disabled={busy}
                className="rounded bg-signal-amber px-2 py-0.5 text-xs font-semibold text-base-bg disabled:opacity-50"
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

      {/* 押したのに何も起きない、を防ぐ */}
      {error && (
        <div className="border-t border-signal-red/40 bg-signal-red/10 px-6 py-2 text-xs text-signal-red">
          {error}
          {hint && `（${hint}）`}
        </div>
      )}
    </header>
  );
}
