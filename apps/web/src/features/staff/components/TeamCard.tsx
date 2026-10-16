"use client";

import { useState } from "react";
import {
  Team,
  FilterColor,
  ObservationAngle,
  ForceableProgress,
  Wavelength,
  Sensitivity,
  WAVELENGTHS,
  SENSITIVITIES,
} from "@machikane/core";
import {
  ANGLE_LABEL,
  ANGLE_OPTIONS,
  PROGRESS_LABEL,
  PROGRESS_TONE,
  SENSITIVITY_LABEL,
} from "@/features/staff/labels";
import {
  teamPuzzle,
  teamPointConfigs,
  observationByPoint,
  observationMatchesAnswer,
  isArConnected,
  teamOfPoint,
  teamProgress,
  FORCEABLE_PROGRESS,
} from "@machikane/core";
import { GameSession } from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";
import { useAction } from "@/features/staff/hooks/useAction";

export function TeamCard({ team, session }: { team: Team; session: GameSession }) {
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const { run, error, busy } = useAction();
  const [forceValue, setForceValue] = useState<ForceableProgress>("interference_cleared");
  const puzzle = teamPuzzle(session, team.teamId);
  const points = teamPointConfigs(session, team.teamId);
  // 代理登録はほぼ正解を入れる作業なので、正解を初期値にしておく
  const [obsFilter, setObsFilter] = useState<FilterColor>(points[0]?.correctFilter ?? "BLUE");
  const [obsAngle, setObsAngle] = useState<ObservationAngle | null>(
    points[0]?.correctAngle ?? "SHALLOW"
  );
  // 小謎は1チーム1地点（2026-10-06 変更）。
  const observations = observationByPoint(session).filter(
    (r) => teamOfPoint(session, r.pointId) === team.teamId
  );
  // Step指定だけは接続中のARへ直接送る指示なので、未接続なら押せないようにする
  const arConnected = isArConnected(session, team.teamId);
  /**
   * 代理操作はARか参加者端末へ必ず伝わる必要があるので、ARが落ちている間は
   * 一切受け付けない。押せてしまうと、通ったのか通らなかったのか分からない
   * 状態のまま進んでしまう
   */
  const blocked = busy || !arConnected;
  const blockedReason = !arConnected
    ? "対象チームのAR端末が接続していません。接続後に押し直してください"
    : undefined;
  // 表示は進行管理側と同じ桁数に揃える。生の浮動小数点をそのまま出すと読めない
  const [wavelengthInput, setWavelengthInput] = useState(team.wavelength?.toString() ?? "");
  const [sensitivityInput, setSensitivityInput] = useState(team.sensitivity ?? "");
  // 中謎の正解は全チーム共通。両方合っていなければ不一致
  const midMismatch =
    puzzle !== null &&
    (team.wavelength !== null || team.sensitivity !== null) &&
    (team.wavelength !== puzzle.correctWavelength ||
      team.sensitivity !== puzzle.correctSensitivity);
  const [raInput, setRaInput] = useState(team.ra?.toString() ?? "");
  const [decInput, setDecInput] = useState(team.dec?.toString() ?? "");

  return (
    <div className="rounded-lg border border-base-line bg-base-panel">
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
          <div className="mb-1.5 text-xs font-medium text-white">小謎</div>
          {observations.map(({ pointId, observation }) => {
            const answer = points.find((p) => p.pointId === pointId);
            const mismatch =
              observation && observationMatchesAnswer(session, observation) === false;
            return (
              <div key={pointId} className="space-y-0.5 font-mono text-xs">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="w-10 text-signal-dim">入力</span>
                  {observation ? (
                    <>
                      <span className="text-white">{observation.filter ?? "—"}</span>
                      <span className="text-white">
                        {observation.angle ? ANGLE_LABEL[observation.angle] : "—"}
                      </span>
                      {mismatch && <span className="text-signal-red">不一致</span>}
                    </>
                  ) : (
                    <span className="text-signal-amber">未登録</span>
                  )}
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 text-signal-dim">
                  <span className="w-10">正解</span>
                  <span>{answer?.correctFilter ?? "—"}</span>
                  <span>{answer?.correctAngle ? ANGLE_LABEL[answer.correctAngle] : "—"}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* ── 中謎 ───────────────────────────── */}
        <div className="rounded border border-base-line bg-base-panel2 p-2">
          <div className="mb-1.5 text-xs font-medium text-white">中謎</div>
          <div className="space-y-0.5 font-mono text-xs">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="w-10 text-signal-dim">入力</span>
              <span className="text-white">波長 {team.wavelength ?? "—"}</span>
              <span className="text-white">
                感度 {team.sensitivity ? SENSITIVITY_LABEL[team.sensitivity] : "—"}
              </span>
              {midMismatch && <span className="text-signal-red">正解と不一致</span>}
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2 text-signal-dim">
              <span className="w-10">正解</span>
              <span>波長 {puzzle?.correctWavelength ?? "—"}</span>
              <span>
                感度 {puzzle ? SENSITIVITY_LABEL[puzzle.correctSensitivity] : "—"}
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
              <span>赤経 {puzzle?.correctRa ?? "未確定"}</span>
              <span>赤緯 {puzzle?.correctDec ?? "未確定"}</span>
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

          {!arConnected && (
            <div className="border-t border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
              AR未接続。代理操作はすべて止めています
            </div>
          )}

          {/* 押したのに何も起きない、を防ぐ。拒否された理由をそのまま出す */}
          {error && (
            <div className="border-t border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
              {error}
            </div>
          )}

          {recoveryOpen && (
            <div className="space-y-3 border-t border-base-line px-3 py-3">
              {/* 参加者が解けているのに入力できない時。値を書くだけで進行は動かない */}
              <div className="border-b border-base-line pb-1 text-xs font-medium text-white">
                答えを代わりに入れる
              </div>

              <div>
                <div className="mb-1 text-xs text-signal-dim">小謎（フィルター・角度）</div>
                {observations.map(({ pointId }) => (
                  <div key={pointId} className="flex items-end gap-2">
                    <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                      フィルター
                      <select
                        value={obsFilter ?? ""}
                        onChange={(e) => setObsFilter((e.target.value || null) as FilterColor)}
                        className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                      >
                        <option value="">なし</option>
                        <option value="BLUE">BLUE</option>
                        <option value="RED">RED</option>
                        <option value="PURPLE">PURPLE</option>
                      </select>
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                      観測角度
                      <select
                        value={obsAngle ?? ""}
                        onChange={(e) =>
                          setObsAngle((e.target.value || null) as ObservationAngle | null)
                        }
                        className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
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
                      onClick={() =>
                        run(() =>
                          api.submitObservation({ pointId, filter: obsFilter, angle: obsAngle })
                        )
                      }
                      disabled={blocked}
                      className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber disabled:opacity-50"
                    >
                      上書き
                    </button>
                  </div>
                ))}
              </div>

              {/* 中謎：どちらも4択なのでセレクトで選ぶ */}
              <div>
                <div className="mb-1 text-xs text-signal-dim">中謎（波長・感度）</div>
                <div className="flex items-end gap-2">
                  <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                    波長 nm
                    <select
                      value={wavelengthInput}
                      onChange={(e) => setWavelengthInput(e.target.value)}
                      className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    >
                      <option value="">—</option>
                      {WAVELENGTHS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                    感度
                    <select
                      value={sensitivityInput}
                      onChange={(e) => setSensitivityInput(e.target.value)}
                      className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    >
                      <option value="">—</option>
                      {SENSITIVITIES.map((v) => (
                        <option key={v} value={v}>
                          {SENSITIVITY_LABEL[v]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    onClick={() =>
                      run(() =>
                        api.updateSettings(team.teamId, {
                          wavelength:
                            wavelengthInput === "" ? null : (Number(wavelengthInput) as Wavelength),
                          sensitivity:
                            sensitivityInput === "" ? null : (sensitivityInput as Sensitivity),
                        })
                      )
                    }
                    disabled={blocked}
                    className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber disabled:opacity-50"
                  >
                    上書き
                  </button>
                </div>
              </div>


              {/* 大謎：ARに座標が出ない時、代わりに入れる */}
              <div>
                <div className="mb-1 text-xs text-signal-dim">
                  大謎（赤経・赤緯）
                </div>
                <div className="flex items-end gap-2">
                  <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                    赤経 ra
                    <input
                      value={raInput}
                      onChange={(e) => setRaInput(e.target.value)}
                      inputMode="numeric"
                      type="number"
                      placeholder={team.ra?.toString() ?? "—"}
                      className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    />
                  </label>
                  <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                    赤緯 dec
                    <input
                      value={decInput}
                      onChange={(e) => setDecInput(e.target.value)}
                      inputMode="numeric"
                      type="number"
                      placeholder={team.dec?.toString() ?? "—"}
                      className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    />
                  </label>
                  <button
                    onClick={() =>
                      run(() =>
                        api.updateSettings(team.teamId, {
                          ra: raInput === "" ? null : Number(raInput),
                          dec: decInput === "" ? null : Number(decInput),
                        })
                      )
                    }
                    disabled={blocked}
                    className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber disabled:opacity-50"
                  >
                    上書き
                  </button>
                </div>
              </div>


              {/* 謎そのものが今は解けない時。答えは記録せず段階だけ動かす */}
              <div className="border-b border-base-line pb-1 text-xs font-medium text-white">
                先へ進める
              </div>

              <div className="space-y-2">
                <div>
                  <div className="mb-1 text-xs text-signal-dim">
                    中謎（突破扱いにして大謎を解放する）
                  </div>
                  <button
                    onClick={() => run(() => api.sendArEventOnBehalf(team.teamId, "STAR_PATTERN_OBSERVED"))}
                    disabled={blocked}
                    className="w-full rounded border border-signal-cyan/40 bg-signal-cyan/10 px-2 py-1.5 text-xs text-signal-cyan transition hover:bg-signal-cyan/20 disabled:opacity-50"
                  >
                    中謎クリア扱いにする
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
                        disabled={blocked}
                        title={
                          blockedReason ??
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
                    座標入力（正解扱いにしてREADYまで進める）
                  </div>
                  <button
                    onClick={() => run(() => api.acceptCoordinates(team.teamId))}
                    disabled={blocked}
                    className="w-full rounded border border-signal-green/40 bg-signal-green/10 px-2 py-1.5 text-xs text-signal-green transition hover:bg-signal-green/20 disabled:opacity-50"
                  >
                    READYにする
                  </button>
                </div>
              </div>


              {/* 上のどれでも直らない時。取り返しがつかないので最後に置く */}
              <div className="border-b border-base-line pb-1 text-xs font-medium text-white">
                応急処置
              </div>

              <div>
                <div className="mb-1 text-xs text-signal-dim">
                  進み具合を直接変更（上記が使えない時のみ）
                </div>
                <div className="flex gap-2">
                  <select
                    value={forceValue}
                    onChange={(e) => setForceValue(e.target.value as ForceableProgress)}
                    className="flex-1 rounded border border-base-line bg-base-panel2 px-2 py-1 text-xs text-white"
                  >
                    {FORCEABLE_PROGRESS.map((p) => (
                      <option key={p} value={p}>
                        {PROGRESS_LABEL[p]}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => run(() => api.setTeamProgress(team.teamId, forceValue))}
                    disabled={blocked}
                    className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber disabled:opacity-50"
                  >
                    適用
                  </button>
                </div>
              </div>

              {/* 個別リセット */}
              <button
                onClick={() => run(() => api.resetTeam(team.teamId))}
                disabled={blocked}
                className="w-full rounded border border-signal-red/40 bg-signal-red/10 px-2 py-1.5 text-xs text-signal-red hover:bg-signal-red/20 disabled:opacity-50"
              >
                このチームだけリセット
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
