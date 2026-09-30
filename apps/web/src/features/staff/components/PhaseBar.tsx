"use client";

import { useState } from "react";
import { GameSession } from "@machikane/core";
import {
  canStartAnalysis,
  canTransmitStopSignal,
  canTriggerRampage,
  observationProgress,
} from "@machikane/core";
import { PHASE_LABEL, PHASE_TONE, STAGE_LABEL } from "@/lib/labels";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";

export function PhaseBar({ session }: { session: GameSession }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmTransmit, setConfirmTransmit] = useState(false);

  const globalState = session.global;
  const teams = session.teams;

  // 有効・無効の判定はすべて domain/rules に委ねる。
  // サーバーが受理判定に使うのと同じ関数なので、両者がずれない。
  const { done: observedCount, total: observationTotal } = observationProgress(session);
  const observationComplete = observedCount >= observationTotal;
  const analysisAvailable = canStartAnalysis(session);
  const canTransmit = canTransmitStopSignal(session);
  const rampageAvailable = canTriggerRampage(session);

  const readyTeams = teams.filter((t) => t.stage === "ready");
  const clearedTeams = teams.filter((t) => t.stage === "cleared");
  const pendingTeams = teams.filter((t) => t.stage !== "ready" && t.stage !== "cleared");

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

          {/* Phase 3：Analysis */}
          <div className="flex items-center gap-2 rounded border border-base-line bg-base-panel2 px-2 py-1">
            <span className="font-mono text-xs text-signal-dim">
              観測データ{" "}
              <span className={observationComplete ? "text-signal-green" : "text-signal-amber"}>
                {observedCount} / {observationTotal}
              </span>
            </span>
            <button
              onClick={() => api.startAnalysis()}
              disabled={!analysisAvailable}
              title={
                globalState.analysisStarted
                  ? "Analysisは実行済みです"
                  : !observationComplete
                    ? "全8地点の観測データが揃うと実行できます"
                    : "解析結果を参加者画面へ表示します"
              }
              className="rounded border border-signal-cyan/40 bg-signal-cyan/10 px-3 py-1 text-xs font-medium text-signal-cyan transition hover:bg-signal-cyan/20 disabled:cursor-not-allowed disabled:opacity-30"
            >
              {globalState.analysisStarted ? "Analysis 実行済" : "Analysis 実行"}
            </button>
          </div>

          <button
            onClick={() => api.triggerRampage()}
            disabled={!rampageAvailable}
            className="rounded border border-signal-red/40 bg-signal-red/10 px-3 py-1.5 text-xs font-medium text-signal-red transition hover:bg-signal-red/20 disabled:cursor-not-allowed disabled:opacity-30"
          >
            暴走を手動発火
          </button>

          {/* Phase 11-12：最終送信 */}
          {!confirmTransmit ? (
            <button
              onClick={() => setConfirmTransmit(true)}
              disabled={!canTransmit}
              title={
                globalState.phase === "stopped"
                  ? "送信済みです"
                  : readyTeams.length === 0
                    ? "READYのチームが1つ以上必要です"
                    : "停止信号を送信してゲームを終了します"
              }
              className="rounded border border-signal-green/40 bg-signal-green/10 px-3 py-1.5 text-xs font-semibold text-signal-green transition hover:bg-signal-green/20 disabled:cursor-not-allowed disabled:opacity-30"
            >
              TRANSMIT STOP SIGNAL
              <span className="ml-2 font-mono font-normal">
                READY {readyTeams.length + clearedTeams.length} / {teams.length}
              </span>
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded border border-signal-green/40 bg-signal-green/10 px-2 py-1">
              <span className="text-xs text-signal-green">
                {readyTeams.length}チームに停止信号を送信します。
                {pendingTeams.length > 0 && (
                  <span className="text-signal-amber">
                    {" "}
                    未READY: {pendingTeams.map((t) => `${t.teamId}(${STAGE_LABEL[t.stage]})`).join(" ")}
                  </span>
                )}
              </span>
              <button
                onClick={() => {
                  api.transmitStopSignal();
                  setConfirmTransmit(false);
                }}
                className="rounded bg-signal-green px-2 py-0.5 text-xs font-semibold text-base-bg"
              >
                送信
              </button>
              <button
                onClick={() => setConfirmTransmit(false)}
                className="text-xs text-signal-dim hover:text-white"
              >
                取消
              </button>
            </div>
          )}

          {!confirmReset ? (
            <button
              onClick={() => setConfirmReset(true)}
              className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs font-medium text-signal-dim transition hover:text-white"
            >
              セッションリセット
            </button>
          ) : (
            <div className="flex items-center gap-2 rounded border border-signal-amber/40 bg-signal-amber/10 px-2 py-1">
              <span className="text-xs text-signal-amber">全チーム初期化します。よいですか？</span>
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
                className="text-xs text-signal-dim hover:text-white"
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
