import { GameSession, TEAM_IDS } from "@machikane/core";
import {
  observationByHole,
  observationProgress,
  teamObservationProgress,
  teamOfHole,
  pointConfig,
  observationMatchesAnswer,
} from "@machikane/core";
import { Badge } from "@/components/ui/Badge";

export function ObservationPanel({ session }: { session: GameSession }) {
  const rows = observationByHole(session);
  const { done, total } = observationProgress(session);
  const complete = done >= total;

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
                  <span className="ml-auto font-mono text-signal-dim">
                    正解 {answer.materialColor} {answer.pattern} / filter{" "}
                    {answer.correctFilter ?? "—"}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="border-t border-base-line px-4 py-2.5 text-xs text-signal-dim">
        各チーム2孔ずつ、全8地点が揃うと Analysis を実行できる。正解は孔ごとに固定。登録が進まない場合はバグ対策画面から代理で登録する。
      </p>
    </section>
  );
}
