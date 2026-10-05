"use client";

import { useState } from "react";
import { Team, Difficulty } from "@machikane/core";
import { STAGE_LABEL, STAGE_TONE } from "@/lib/labels";
import {
  teamPuzzle,
  teamPointConfigs,
  observationByHole,
  observationMatchesAnswer,
  teamOfHole,
  teamOutcome,
} from "@machikane/core";
import { GameSession } from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";

const DIFFICULTY_OPTIONS: Difficulty[] = ["EASY", "NORMAL", "HARD"];

export function TeamCard({ team, session }: { team: Team; session: GameSession }) {
  const [answersOpen, setAnswersOpen] = useState(false);
  const puzzle = teamPuzzle(session, team.teamId);
  const points = teamPointConfigs(session, team.teamId);
  // 小謎は1チーム2孔。どちらの孔の話かが分かるよう、孔ごとに出す。
  const holes = observationByHole(session).filter(
    (r) => teamOfHole(r.holeId) === team.teamId
  );
  const outcome = teamOutcome(session, team);

  return (
    <div className="rounded-lg border border-base-line bg-base-panel">
      {/* ヘッダー */}
      <div className="flex items-center justify-between border-b border-base-line px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-lg font-semibold text-white">{team.teamId}</span>
          <span className="text-sm text-signal-dim">{team.teamName}</span>
        </div>
        {outcome === "unfinished" ? (
          // 終了したが未クリア。どこまで進んだかは併記して残す。
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-xs text-signal-dim">
              {STAGE_LABEL[team.stage]}
            </span>
            <Badge tone="dim">未クリア（終了）</Badge>
          </div>
        ) : (
          <Badge tone={STAGE_TONE[team.stage]}>{STAGE_LABEL[team.stage]}</Badge>
        )}
      </div>

      <div className="space-y-3 px-4 py-3">
        {/* 基本情報 */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-signal-dim">
          <div className="flex items-center gap-2">
            <span>難易度</span>
            <select
              value={team.difficulty}
              onChange={(e) => api.setDifficulty(team.teamId, e.target.value as Difficulty)}
              className="rounded border border-base-line bg-base-panel2 px-2 py-1 text-xs text-white"
            >
              {DIFFICULTY_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 小謎：担当する2孔それぞれの登録状況 */}
        <div className="rounded border border-base-line bg-base-panel2 p-2">
          <div className="mb-1 text-xs text-signal-dim">観測孔（小謎）</div>
          <div className="grid grid-cols-2 gap-2 font-mono text-xs">
            {holes.map(({ holeId, observation }) => {
              const mismatch =
                observation && observationMatchesAnswer(session, observation) === false;
              return (
                <div key={holeId} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-white">{holeId}</span>
                  {observation ? (
                    <>
                      <span className="text-white">{observation.color}</span>
                      <span className="text-sm leading-none text-white">
                        {observation.pattern}
                      </span>
                      {mismatch && <span className="text-signal-red">不一致</span>}
                    </>
                  ) : (
                    <span className="text-signal-amber">未登録</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* wavelength / sync / filter */}
        <div className="grid grid-cols-3 gap-2 rounded border border-base-line bg-base-panel2 p-2 font-mono text-xs">
          <div>
            <div className="text-signal-dim">wavelength</div>
            <div className="text-white">{team.wavelength?.toFixed(1) ?? "—"}</div>
          </div>
          <div>
            <div className="text-signal-dim">sync</div>
            <div className="text-white">{team.sync ?? "—"}</div>
          </div>
          <div>
            <div className="text-signal-dim">filter（AR現在値）</div>
            <div className="text-white">{team.filter ?? "—"}</div>
          </div>
        </div>

        {/* 正解データ（折りたたみ）。ヒント出しと代理入力の判断に使う */}
        <div className="rounded border border-base-line">
          <button
            onClick={() => setAnswersOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 text-xs text-signal-cyan"
          >
            <span>このチームの正解</span>
            <span>{answersOpen ? "閉じる ▲" : "開く ▼"}</span>
          </button>

          {answersOpen && (
            <div className="space-y-3 border-t border-base-line px-3 py-3 text-xs">
              <div>
                <div className="mb-1 text-signal-dim">小謎（担当2孔）</div>
                <div className="space-y-1 font-mono">
                  {points.map((p) => (
                    <div key={p.holeId} className="flex gap-3">
                      <span className="w-10 text-white">{p.holeId}</span>
                      <span className="text-white">{p.materialColor}</span>
                      <span className="text-white">{p.pattern}</span>
                      <span className="text-signal-dim">
                        filter {p.correctFilter ?? "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {puzzle && (
                <>
                  <div>
                    <div className="mb-1 text-signal-dim">中謎</div>
                    <div className="font-mono text-white">
                      再観測 {puzzle.reobservationPointId}
                      <span className="ml-3 text-signal-dim">
                        波長 {puzzle.correctWavelength ?? "未確定"} / sync{" "}
                        {puzzle.correctSync ?? "未確定"}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 text-signal-dim">
                      大謎（{puzzle.finalAnswers.length}組
                      {puzzle.finalAnswers.length > 1 ? " ・難易度により複数" : ""}）
                    </div>
                    <div className="space-y-1 font-mono">
                      {puzzle.finalAnswers.map((a, i) => (
                        <div key={i} className="flex gap-3 text-white">
                          <span className="w-10 text-signal-dim">{i + 1}</span>
                          <span>Sector {a.sectionId}</span>
                          <span className="text-signal-dim">
                            filter {a.filter ?? "—"}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-1 text-signal-dim">poster {puzzle.posterId}</div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
