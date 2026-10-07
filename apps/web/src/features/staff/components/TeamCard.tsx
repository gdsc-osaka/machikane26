"use client";

import { useState } from "react";
import { Team, TeamStage, Difficulty, FilterColor } from "@machikane/core";
import { ANGLE_LABEL, STAGE_LABEL, STAGE_TONE } from "@/lib/labels";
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

const STAGE_OPTIONS: TeamStage[] = [
  "waiting",
  "observing",
  "analysis_revealed",
  "recovering",
  "star_pattern_observed",
  "panel_analysis",
  "ready",
  "cleared",
];

const DIFFICULTY_OPTIONS: Difficulty[] = ["EASY", "NORMAL", "HARD"];

export function TeamCard({ team, session }: { team: Team; session: GameSession }) {
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [answersOpen, setAnswersOpen] = useState(false);
  const puzzle = teamPuzzle(session, team.teamId);
  const points = teamPointConfigs(session, team.teamId);
  // 小謎は1チーム1孔（2026-10-06 変更）。
  const holes = observationByHole(session).filter(
    (r) => teamOfHole(r.holeId) === team.teamId
  );
  const outcome = teamOutcome(session, team);
  const [forceStageValue, setForceStageValue] = useState<TeamStage>(team.stage);
  // 表示は進行管理側と同じ桁数に揃える。生の浮動小数点をそのまま出すと読めない
  const [wavelengthInput, setWavelengthInput] = useState(team.wavelength?.toFixed(1) ?? "");
  const [syncInput, setSyncInput] = useState(team.sync?.toString() ?? "");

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

        {/* 参加前のチームだけ。通常は参加者WebがQRを読んだ時点で自動で進む。
            ここにあるのは、QRが読めない・端末が壊れたときの復旧手段。 */}
        {team.stage === "waiting" && (
          <button
            onClick={() => api.joinTeam(team.teamId)}
            className="w-full rounded border border-signal-cyan/40 bg-signal-cyan/10 px-2 py-1.5 text-xs text-signal-cyan transition hover:bg-signal-cyan/20"
          >
            参加開始（QRが読めない場合の代理操作）
          </button>
        )}

        {/* 小謎：担当する孔の登録状況 */}
        <div className="rounded border border-base-line bg-base-panel2 p-2">
          <div className="mb-1 text-xs text-signal-dim">観測孔（小謎）</div>
          <div className="font-mono text-xs">
            {holes.map(({ holeId, observation }) => {
              const mismatch =
                observation && observationMatchesAnswer(session, observation) === false;
              return (
                <div key={holeId} className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-white">{holeId}</span>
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
            <select
              value={team.filter ?? ""}
              onChange={(e) => api.setFilter(team.teamId, (e.target.value || null) as FilterColor)}
              title="小謎・大謎で使う現在のフィルター。AR側の認識が通らない場合に直接設定する"
              className="w-full rounded border border-base-line bg-base-panel px-1 py-0.5 font-mono text-xs text-white"
            >
              <option value="">—</option>
              <option value="BLUE">BLUE</option>
              <option value="RED">RED</option>
              <option value="PURPLE">PURPLE</option>
            </select>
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
                <div className="mb-1 text-signal-dim">小謎（担当孔）</div>
                <div className="space-y-1 font-mono">
                  {points.map((p) => (
                    <div key={p.holeId} className="flex gap-3">
                      <span className="w-10 text-white">{p.holeId}</span>
                      <span className="text-signal-dim">
                        filter {p.correctFilter ?? "—"} /{" "}
                        {p.correctAngle ? ANGLE_LABEL[p.correctAngle] : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {puzzle && (
                <>
                  <div>
                    <div className="mb-1 text-signal-dim">中謎</div>
                    <div className="font-mono text-signal-dim">
                      波長 {puzzle.correctWavelength ?? "未確定"} / sync{" "}
                      {puzzle.correctSync ?? "未確定"}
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

        {/* エラーリカバリー系（折りたたみ） */}
        <div className="rounded border border-base-line">
          <button
            onClick={() => setRecoveryOpen((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2 text-xs text-signal-amber"
          >
            <span>進行が止まった場合の対応</span>
            <span>{recoveryOpen ? "閉じる ▲" : "開く ▼"}</span>
          </button>

          {recoveryOpen && (
            <div className="space-y-3 border-t border-base-line px-3 py-3">
              {/* AR判定の代理送信（本命） */}
              <div>
                <div className="mb-1 text-xs text-signal-dim">
AR判定を代理送信（大謎クリアでREADYまで進み、最終送信の対象になる）
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => api.sendArEventOnBehalf(team.teamId, "STAR_PATTERN_OBSERVED")}
                    className="flex-1 rounded border border-signal-cyan/40 bg-signal-cyan/10 px-2 py-1.5 text-xs text-signal-cyan hover:bg-signal-cyan/20"
                  >
                    中謎クリア扱いにする
                  </button>
                  <button
                    onClick={() => api.sendArEventOnBehalf(team.teamId, "FINAL_SIGNAL_DECODED")}
                    className="flex-1 rounded border border-signal-green/40 bg-signal-green/10 px-2 py-1.5 text-xs text-signal-green hover:bg-signal-green/20"
                  >
                    大謎クリア扱いにする
                  </button>
                </div>
              </div>

              {/* AR端末へ同期される値の手当て */}
              <div>
                <div className="mb-1 text-xs text-signal-dim">
                  AR端末へ同期される値（反映されていない疑いがある時だけ触る）
                </div>
                <div className="flex items-end gap-2">
                  <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                    wavelength
                    <input
                      value={wavelengthInput}
                      onChange={(e) => setWavelengthInput(e.target.value)}
                      inputMode="decimal"
                      placeholder={team.wavelength?.toFixed(1) ?? "—"}
                      className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    />
                  </label>
                  <label className="flex flex-1 flex-col gap-1 text-xs text-signal-dim">
                    sync
                    <input
                      value={syncInput}
                      onChange={(e) => setSyncInput(e.target.value)}
                      inputMode="numeric"
                      placeholder={team.sync?.toString() ?? "—"}
                      className="rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    />
                  </label>
                  <button
                    onClick={() =>
                      api.updateSettings(team.teamId, {
                        wavelength: wavelengthInput === "" ? null : Number(wavelengthInput),
                        sync: syncInput === "" ? null : Number(syncInput),
                      })
                    }
                    className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber"
                  >
                    上書き
                  </button>
                </div>
              </div>

              {/* 応急処置：stage直接変更 */}
              <div>
                <div className="mb-1 text-xs text-signal-dim">stageを直接変更（応急処置。上記が使えない時のみ）</div>
                <div className="flex gap-2">
                  <select
                    value={forceStageValue}
                    onChange={(e) => setForceStageValue(e.target.value as TeamStage)}
                    className="flex-1 rounded border border-base-line bg-base-panel2 px-2 py-1 text-xs text-white"
                  >
                    {STAGE_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {STAGE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => api.forceStage(team.teamId, forceStageValue)}
                    className="rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white hover:border-signal-amber"
                  >
                    適用
                  </button>
                </div>
              </div>

              {/* 個別リセット */}
              <button
                onClick={() => api.resetTeam(team.teamId)}
                className="w-full rounded border border-signal-red/40 bg-signal-red/10 px-2 py-1.5 text-xs text-signal-red hover:bg-signal-red/20"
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
