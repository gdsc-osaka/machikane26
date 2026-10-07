"use client";

import { useState } from "react";
import {
  GameSession,
  FloorHoleId,
  FilterColor,
  ObservationAngle,
  TEAM_IDS,
} from "@machikane/core";
import {
  observationByHole,
  observationProgress,
  teamObservationProgress,
  pointConfig,
  observationMatchesAnswer,
} from "@machikane/core";
import { ANGLE_LABEL, ANGLE_OPTIONS } from "@/lib/labels";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";

const FILTERS: FilterColor[] = ["BLUE", "RED", "PURPLE", null];

export function ObservationPanel({ session }: { session: GameSession }) {
  const [editing, setEditing] = useState<FloorHoleId | null>(null);
  const [filter, setFilter] = useState<FilterColor>("BLUE");
  const [angle, setAngle] = useState<ObservationAngle | null>("SHALLOW");

  const rows = observationByHole(session);
  const { done, total } = observationProgress(session);
  const complete = done >= total;

  function openEditor(holeId: FloorHoleId) {
    const current = rows.find((r) => r.holeId === holeId)?.observation;
    const answer = pointConfig(session, holeId);
    // 代理登録はほぼ正解を入れる作業なので、未登録なら正解を初期値にする
    setFilter(current?.filter ?? answer?.correctFilter ?? "BLUE");
    setAngle(current?.angle ?? answer?.correctAngle ?? "SHALLOW");
    setEditing(holeId);
  }

  async function save(holeId: FloorHoleId) {
    await api.submitObservation({ holeId, filter, angle });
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
                <span className="w-16 font-mono font-semibold text-white">
                  {holeId} 班の孔
                </span>

                {observation ? (
                  <>
                    <span className="font-mono text-white">
                      filter {observation.filter ?? "—"}
                    </span>
                    <span className="text-white">
                      {observation.angle ? ANGLE_LABEL[observation.angle] : "—"}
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
                    正解 filter {answer.correctFilter ?? "—"} /{" "}
                    {answer.correctAngle ? ANGLE_LABEL[answer.correctAngle] : "—"}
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
                  <label className="flex flex-col gap-1 text-xs text-signal-dim">
                    観測角度
                    <select
                      value={angle ?? ""}
                      onChange={(e) =>
                        setAngle((e.target.value || null) as ObservationAngle | null)
                      }
                      className="rounded border border-base-line bg-base-panel px-2 py-1 text-xs text-white"
                    >
                      <option value="">—</option>
                      {ANGLE_OPTIONS.map((a) => (
                        <option key={a} value={a}>
                          {ANGLE_LABEL[a]}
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
        各チーム1孔、全4地点が揃うと Analysis を実行できる。AR認識が通らないチームは、ここから代理で登録する。正解は孔ごとに固定。
      </p>
    </section>
  );
}
