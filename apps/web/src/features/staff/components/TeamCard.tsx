"use client";

import { useState } from "react";
import {
  Team,
  Wavelength,
  Sensitivity,
  WAVELENGTHS,
  SENSITIVITIES,
} from "@machikane/core";
import {
  PROGRESS_LABEL,
  PROGRESS_TONE,
  retryHint,
} from "@/features/staff/labels";
import {
  observationByPoint,
  isArConnected,
  teamPuzzle,
  teamOfPoint,
  teamProgress,
} from "@machikane/core";
import { GameSession } from "@machikane/core";
import { Badge } from "@/components/ui/Badge";
import { api } from "@/lib/api";
import { useAction } from "@/features/staff/hooks/useAction";

/** 代理入力の水平角。0〜360の整数だけを通し、それ以外は null */
function parseYaw(input: string): number | null {
  if (input.trim() === "") return null;
  const yaw = Number(input);
  return Number.isInteger(yaw) && yaw >= 0 && yaw <= 360 ? yaw : null;
}

export function TeamCard({ team, session }: { team: Team; session: GameSession }) {
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const { run, error, retryable, busy } = useAction();
  const hint = retryHint(retryable);
  // 小謎は1チーム1地点（2026-10-06 変更）。
  const observations = observationByPoint(session).filter(
    (r) => teamOfPoint(session, r.pointId) === team.teamId
  );
  /*
    代理入力のフォームは、サーバーの値で初期化しない。
    useState の初期値は初回描画のときしか効かないので、あとから参加者が
    入力しても古いまま残る。その状態で「上書き」を押すと、空欄が null として
    送られて参加者の入力を消してしまう。
    空欄は「変更しない」として扱い、入っている値は下の表示とプレースホルダで見る。
  */
  // 観測孔ごとに別の入力。1チーム1孔だが、ループで出している以上まとめて持たない
  const [obsYaw, setObsYaw] = useState<Record<string, string>>({});
  const puzzle = teamPuzzle(session, team.teamId);
  // null は「情報が無い」。切断と区別する
  const arConnected = isArConnected(session, team.teamId);
  /**
   * ARの接続を要求するのは大謎のStep指定だけ（database-design 6.3）。
   *
   * あれは接続中のAR端末へ直接送る指示なので、未接続では届かない。ほかの代理操作は
   * サーバーの状態を書き換えるだけなのでARが落ちていても通る。一括で止めると、
   * AR障害のときにこそ必要な救済操作まで使えなくなる。
   *
   * 止めるのは切断が分かっているときだけ。接続一覧が STATE_SYNC に無い間は
   * 情報が無いので止めない。押させて、サーバーの INVALID_STATE を画面に出す。
   * 未接続の検証の正本はサーバーなので、画面側で先に止めるのは親切さの範囲。
   */
  const arBlocked = busy || arConnected === false;
  const arBlockedReason =
    arConnected === false
      ? "対象チームのAR端末が接続していません。接続後に押し直してください"
      : undefined;
  const interferenceResolved = team.interferenceCleared && team.finalPuzzleUnlocked;
  const canForceClear = session.global.phase === "INTERFERENCE" && !interferenceResolved;
  const canMarkReady = session.global.phase !== "FINISHED" && team.coordinatesRevealed && !team.ready;
  /*
    中謎の正解は全チーム共通。両方合っていなければ不一致。
    正解が未取得（STATE_SYNCにまだ入っていない）なら判定しない。
  */
  const midMismatch =
    puzzle !== null &&
    (team.wavelength !== null || team.sensitivity !== null) &&
    (team.wavelength !== puzzle.correctWavelength ||
      team.sensitivity !== puzzle.correctSensitivity);
  // 表示は進行管理側と同じ桁数に揃える。生の浮動小数点をそのまま出すと読めない
  const [wavelengthInput, setWavelengthInput] = useState("");
  const [sensitivityInput, setSensitivityInput] = useState("");
  const [raInput, setRaInput] = useState("");
  const [decInput, setDecInput] = useState("");

  return (
    <div role="region" aria-label={`チーム ${team.teamId} の進行状況`} className="rounded-lg border border-base-line bg-base-panel">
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
          {/*
            小謎で参加者が入れるのは水平角だけ。反応色はAR端末が認識する
            ので、ここには出さない。正誤はServerが判定する（2026-10-25 に
            判定する方針へ変更）。ここでは入力された角度と正解を並べて出す
          */}
          <div className="mb-1.5 text-xs font-medium text-white">小謎</div>
          {observations.map(({ pointId, observation }) => (
            <div key={pointId} className="space-y-0.5 font-mono text-xs">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="w-10 text-signal-dim">入力</span>
                {observation ? (
                  <>
                    {/* 保存されたことと正解したことは別。不正解でも観測は残る */}
                    <span
                      className={
                        observation.correct === true
                          ? "text-signal-green"
                          : observation.correct === false
                            ? "text-signal-red"
                            : "text-signal-dim"
                      }
                    >
                      {observation.correct === true
                        ? "正解"
                        : observation.correct === false
                          ? "不正解"
                          : "入力済み"}
                    </span>
                    <span className="text-white">
                      {observation.yaw !== null ? `${observation.yaw}°` : "—"}
                    </span>
                  </>
                ) : (
                  <span className="text-signal-amber">未入力</span>
                )}
              </div>
              {/* 正解はServerだけが持つ。STATE_SYNCで届くまでは「—」のまま */}
              <div className="flex flex-wrap items-baseline gap-x-2 text-signal-dim">
                <span className="w-10">正解</span>
                <span>{puzzle?.correctObservationYaw != null ? `${puzzle.correctObservationYaw}°` : "—"}</span>
              </div>
            </div>
          ))}
        </div>

        {/* ── 中謎 ───────────────────────────── */}
        <div className="rounded border border-base-line bg-base-panel2 p-2">
          <div className="mb-1.5 text-xs font-medium text-white">中謎</div>
          <div className="space-y-0.5 font-mono text-xs">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="w-10 text-signal-dim">入力</span>
              <span className="text-white">波長 {team.wavelength ?? "—"}</span>
              <span className="text-white">
                感度 {team.sensitivity ?? "—"}
              </span>
              {midMismatch && <span className="text-signal-red">正解と不一致</span>}
            </div>
            {/* 正解はServerだけが持つ。STATE_SYNCで届くまでは「—」のまま */}
            <div className="flex flex-wrap items-baseline gap-x-2 text-signal-dim">
              <span className="w-10">正解</span>
              <span>波長 {puzzle?.correctWavelength ?? "—"}</span>
              <span>
                感度 {puzzle?.correctSensitivity ?? "—"}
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
              <span>赤経 {puzzle?.correctRa ?? "—"}</span>
              <span>赤緯 {puzzle?.correctDec ?? "—"}</span>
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

          {arConnected === false && (
            <div className="border-t border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
              AR未接続。大謎のStep指定は停止中です。中謎の強制突破・READY指定はAR接続を必要としません
            </div>
          )}

          {/* 押したのに何も起きない、を防ぐ。拒否された理由をそのまま出す */}
          {error && (
            <div role="alert" className="border-t border-signal-red/40 bg-signal-red/10 px-3 py-2 text-xs text-signal-red">
              {error}
              {hint && `（${hint}）`}
            </div>
          )}

          {recoveryOpen && (
            <div className="space-y-3 border-t border-base-line px-3 py-3">
              {/* 参加者が解けているのに入力できない時。値を書くだけで進行は動かない */}
              <div className="border-b border-base-line pb-1 text-xs font-medium text-white">
                答えを代わりに入れる
              </div>

              {/*
                小謎で参加者が入れるのは水平角だけ。反応色はAR端末が認識するので
                こちらは値を持たない（protocol の OBSERVATION_SUBMITTED も同じ）
              */}
              <div>
                <div className="mb-1 text-xs text-signal-dim">小謎（水平角）</div>
                {observations.map(({ pointId, observation }) => {
                  const input = obsYaw[pointId] ?? "";
                  const yaw = parseYaw(input);
                  // 空欄は「変更しない」。範囲外は押させず、理由をその場に出す
                  const invalid = input !== "" && yaw === null;
                  return (
                    <div key={pointId} className="space-y-1">
                      <div className="flex items-end gap-2">
                        <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-signal-dim">
                          水平角（0〜360）
                          <input
                            value={input}
                            onChange={(e) =>
                              setObsYaw((prev) => ({ ...prev, [pointId]: e.target.value }))
                            }
                            inputMode="numeric"
                            type="number"
                            min={0}
                            max={360}
                            placeholder={
                              observation?.yaw !== null && observation?.yaw !== undefined
                                ? `いまの値 ${observation.yaw} のまま`
                                : "0〜360"
                            }
                            className={`w-full min-w-0 rounded border bg-base-panel2 px-2 py-1 font-mono text-xs text-white ${
                              invalid ? "border-signal-red" : "border-base-line"
                            }`}
                          />
                        </label>
                        <button
                          onClick={() =>
                            run(async () => {
                              if (yaw === null) return;
                              await api.submitObservation({ pointId, yaw });
                              setObsYaw((prev) => ({ ...prev, [pointId]: "" }));
                            })
                          }
                          disabled={busy || yaw === null}
                          className="shrink-0 whitespace-nowrap rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber disabled:opacity-50"
                        >
                          上書き
                        </button>
                      </div>
                      {invalid && (
                        <p className="text-xs text-signal-red">0〜360 の整数を入れてください</p>
                      )}
                    </div>
                  );
                })}
              </div>


              {/* 中謎：どちらも4択なのでセレクトで選ぶ */}
              <div>
                <div className="mb-1 text-xs text-signal-dim">中謎（波長・感度）</div>
                <div className="flex items-end gap-2">
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-signal-dim">
                    波長 nm
                    <select
                      value={wavelengthInput}
                      onChange={(e) => setWavelengthInput(e.target.value)}
                      className="w-full min-w-0 rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    >
                      <option value="">
                        {team.wavelength !== null
                          ? `いまの値（${team.wavelength}）のまま`
                          : "選んでください"}
                      </option>
                      {WAVELENGTHS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-signal-dim">
                    感度
                    <select
                      value={sensitivityInput}
                      onChange={(e) => setSensitivityInput(e.target.value)}
                      className="w-full min-w-0 rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    >
                      <option value="">
                        {team.sensitivity !== null
                          ? `いまの値（${team.sensitivity}）のまま`
                          : "選んでください"}
                      </option>
                      {SENSITIVITIES.map((v) => (
                        <option key={v} value={v}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    onClick={() =>
                      run(async () => {
                        // 空欄は「変更しない」。触っていない側を null で消さない
                        const patch = {
                          ...(wavelengthInput !== "" && {
                            wavelength: Number(wavelengthInput) as Wavelength,
                          }),
                          ...(sensitivityInput !== "" && {
                            sensitivity: sensitivityInput as Sensitivity,
                          }),
                        };
                        if (Object.keys(patch).length === 0) return;
                        await api.updateSettings(team.teamId, patch);
                        setWavelengthInput("");
                        setSensitivityInput("");
                      })
                    }
                    disabled={busy || (wavelengthInput === "" && sensitivityInput === "")}
                    className="shrink-0 whitespace-nowrap rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber disabled:opacity-50"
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
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-signal-dim">
                    赤経 ra
                    <input
                      value={raInput}
                      onChange={(e) => setRaInput(e.target.value)}
                      inputMode="numeric"
                      type="number"
                      placeholder={team.ra !== null ? `いまの値 ${team.ra} のまま` : "未入力"}
                      className="w-full min-w-0 rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    />
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-signal-dim">
                    赤緯 dec
                    <input
                      value={decInput}
                      onChange={(e) => setDecInput(e.target.value)}
                      inputMode="numeric"
                      type="number"
                      placeholder={team.dec !== null ? `いまの値 ${team.dec} のまま` : "未入力"}
                      className="w-full min-w-0 rounded border border-base-line bg-base-panel2 px-2 py-1 font-mono text-xs text-white"
                    />
                  </label>
                  <button
                    onClick={() =>
                      run(async () => {
                        const patch = {
                          ...(raInput !== "" && { ra: Number(raInput) }),
                          ...(decInput !== "" && { dec: Number(decInput) }),
                        };
                        if (Object.keys(patch).length === 0) return;
                        await api.updateSettings(team.teamId, patch);
                        setRaInput("");
                        setDecInput("");
                      })
                    }
                    disabled={busy || (raInput === "" && decInput === "")}
                    className="shrink-0 whitespace-nowrap rounded border border-base-line bg-base-panel2 px-3 py-1.5 text-xs text-white transition hover:border-signal-amber disabled:opacity-50"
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
                    onClick={() => run(() => api.forceClearInterference(team.teamId))}
                    disabled={busy || !canForceClear}
                    title={interferenceResolved ? "中謎解除と大謎解放は確定済みです" : canForceClear ? "ARの応答を待たず、中謎解除と大謎解放を確定します" : "干渉中に操作できます"}
                    className="min-h-11 w-full rounded border border-signal-cyan/40 bg-signal-cyan/10 px-3 py-3 text-xs text-signal-cyan transition hover:bg-signal-cyan/20 disabled:opacity-50"
                  >
                    {interferenceResolved ? "中謎解除済み" : "中謎クリア扱いにする"}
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
                        disabled={arBlocked}
                        title={
                          arBlockedReason ??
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
                    onClick={() => run(() => api.markTeamReady(team.teamId))}
                    disabled={busy || !canMarkReady}
                    title={team.ready ? "READYは確定済みです" : team.coordinatesRevealed ? "解答値を変更せずREADYを確定します" : "座標表示の解禁後に操作できます"}
                    className="min-h-11 w-full rounded border border-signal-green/40 bg-signal-green/10 px-3 py-3 text-xs text-signal-green transition hover:bg-signal-green/20 disabled:opacity-50"
                  >
                    {team.ready ? "READY済み" : "READYにする"}
                  </button>
                  {!team.coordinatesRevealed && <p className="mt-1 text-xs text-signal-dim">座標表示が解禁されると操作できます。</p>}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
