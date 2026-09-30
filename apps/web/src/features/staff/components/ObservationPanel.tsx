"use client";

import { useState } from "react";
import { GameSession, FloorHoleId, FilterColor, TEAM_IDS } from "@machikane/core";
import {
  observationByHole,
  observationProgress,
  teamObservationProgress,
  teamOfHole,
  pointConfig,
  observationMatchesAnswer,
} from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";

// 謎の確定前の暫定候補。確定したらここを差し替える。
const COLORS = ["BLUE", "RED", "GREEN"];
const PATTERNS = ["♡", "△", "○", "☆"];
const FILTERS: FilterColor[] = ["BLUE", "RED", "GREEN", null];

export function ObservationPanel({ session }: { session: GameSession }) {
  const [editing, setEditing] = useState<FloorHoleId | null>(null);
  const [color, setColor] = useState(COLORS[0]);
  const [pattern, setPattern] = useState(PATTERNS[0]);
  const [filter, setFilter] = useState<FilterColor>(COLORS[0] as FilterColor);

  const rows = observationByHole(session);
  const { done, total } = observationProgress(session);
  const complete = done >= total;

  function openEditor(holeId: FloorHoleId) {
    const current = rows.find((r) => r.holeId === holeId)?.observation;
    setColor(current?.color ?? COLORS[0]);
    setPattern(current?.pattern ?? PATTERNS[0]);
    setFilter(current?.filter ?? (COLORS[0] as FilterColor));
    setEditing(holeId);
  }

  async function save(holeId: FloorHoleId) {
    await api.submitObservation({ holeId, color, pattern, filter });
    setEditing(null);
  }

  return (
    <section className="rounded-lg border border-base-line bg-base-panel">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-base-line px-4 py-3">
        <h2 className="text-sm font-medium text-white">観測データ</h2>
        <div className="flex flex-wrap items-center gap-2">
          {TEAM_IDS.map((id) => {
            const p = teamObservationProgress(session, id);
            return (
              <span key={id} className="font-mono text-xs text-signal-dim">
                {id}{" "}
                <span className={p.done === p.total ? "text-signal-green" : "text-signal-amber"}>
                  {p.done}/{p.total}
                </span>
              </span>
            );
          })}
          <Badge tone={complete ? "green" : "amber"}>
            {done} / {total}
          </Badge>
        </div>
      </div>

      <div className="divide-y divide-base-line">
        {rows.map(({ holeId, observation }) => {
          const isEditing = editing === holeId;
          const answer = pointConfig(session, holeId);
          const matches = observation ? observationMatchesAnswer(session, observation) : null;
          return (
            <div key={holeId} className="px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                <span className="w-10 font-mono font-semibold text-white">{holeId}</span>
                <span className="w-8 font-mono text-signal-dim">
                  {teamOfHole(holeId)}
                </span>

                {observation ? (
                  <>
                    <span className="font-mono text-white">{observation.color}</span>
                    <span className="font-mono text-lg leading-none text-white">
                      {observation.pattern}
                    </span>
                    <span className="font-mono text-signal-dim">
                      filter {observation.filter ?? "—"}
                    </span>
                    {matches === false && (
                      <span className="text-signal-red">正解と不一致</span>
                    )}
                  </>
                ) : (
                  <span className="text-signal-amber">未登録</span>
                )}

                {answer && (
                  <span className="font-mono text-signal-dim">
                    正解 {answer.materialColor} {answer.pattern} / filter{" "}
                    {answer.correctFilter ?? "—"}
                  </span>
                )}

                <div className="ml-auto flex gap-2">
                  <button
                    onClick={() => (isEditing ? setEditing(null) : openEditor(holeId))}
                    className="rounded border border-base-line bg-base-panel2 px-2 py-1 text-xs text-signal-dim transition hover:text-white"
                  >
                    {isEditing ? "閉じる" : observation ? "訂正" : "代理登録"}
                  </button>
                  {observation && (
                    <button
                      onClick={() => api.clearObservation(holeId)}
                      className="rounded border border-signal-red/40 bg-signal-red/10 px-2 py-1 text-xs text-signal-red transition hover:bg-signal-red/20"
                    >
                      取消
                    </button>
                  )}
                </div>
              </div>

              {isEditing && (
                <div className="mt-2 flex flex-wrap items-end gap-2 rounded border border-base-line bg-base-panel2 p-2">
                  <label className="flex flex-col gap-1 text-xs text-signal-dim">
                    色
                    <select
                      value={color}
                      onChange={(e) => setColor(e.target.value)}
                      className="rounded border border-base-line bg-base-panel px-2 py-1 text-xs text-white"
                    >
                      {COLORS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-signal-dim">
                    模様
                    <select
                      value={pattern}
                      onChange={(e) => setPattern(e.target.value)}
                      className="rounded border border-base-line bg-base-panel px-2 py-1 text-xs text-white"
                    >
                      {PATTERNS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-signal-dim">
                    使用フィルター
                    <select
                      value={filter ?? ""}
                      onChange={(e) => setFilter((e.target.value || null) as FilterColor)}
                      className="rounded border border-base-line bg-base-panel px-2 py-1 text-xs text-white"
                    >
                      {FILTERS.map((f) => (
                        <option key={f ?? "none"} value={f ?? ""}>
                          {f ?? "なし"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    onClick={() => save(holeId)}
                    className="rounded border border-signal-cyan/40 bg-signal-cyan/10 px-3 py-1.5 text-xs text-signal-cyan transition hover:bg-signal-cyan/20"
                  >
                    保存
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="border-t border-base-line px-4 py-2.5 text-xs text-signal-dim">
        各チーム2孔ずつ、全8地点が揃うと Analysis を実行できる。AR認識が通らないチームは、ここから代理で登録する。正解は孔ごとに固定。
      </p>
    </section>
  );
}
