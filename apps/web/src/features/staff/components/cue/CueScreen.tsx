"use client";

import { useState } from "react";
import { GameSession } from "@machikane/core";
import {
  canStartAnalysis,
  canStartInterference,
  canRequestFinalTransmission,
  canStartStopWaveEffect,
  correctObservationProgress,
  observationProgress,
  readyTeamIds,
} from "@machikane/core";
import { api, isMock } from "@/lib/api";
import { formatTime } from "@/features/staff/labels";
import { useWakeLock } from "@/features/staff/hooks/useWakeLock";
import { CueButton } from "./CueButton";
import type { StaffSessionManagement } from "@machikane/ts-contracts";

type Cue = {
  id: string;
  label: string;
  detail: string;
  /** 実行してよいか */
  ready: boolean;
  /** 待ちの理由。ready が false のときだけ出す */
  waiting: string;
  /** 済んだか。済んだものは次の合図の判定で飛ばす */
  done: boolean;
  fire: () => Promise<void>;
};

/**
 * ゲーム開始の可否。AR端末の切替が済んでいるかなど、進行状態だけでは決まらない
 * 条件がある。押せないときに何を待てばよいかを1行で返す。
 */
function startGameWaiting(session: GameSession, management: StaffSessionManagement | null, fresh: boolean): string {
  if (isMock) return "";
  if (!fresh) return "最新の状態を確認しています";
  if (management?.assignmentConflict) return "AR端末の割り当てが競合しています";
  if (management?.deviceSwitch?.devices.some((device) => !device.assigned)) return "AR端末の切替が終わっていません";
  if (management?.currentSession?.sessionId !== session.global.sessionId) return "別のセッションが選ばれています";
  if (management?.currentSession?.status !== "WAITING") return "このセッションは開始待ちではありません";
  if (management?.currentSession?.phase !== "OBSERVATION") return "観測フェーズではありません";
  return "";
}

function cueList(session: GameSession, management: StaffSessionManagement | null, fresh: boolean): Cue[] {
  // null は件数が分からない。サーバーが観測を送ってこない間はこちら
  const correct = correctObservationProgress(session);
  const observed = observationProgress(session);
  const ready = readyTeamIds(session);
  const phase = session.global.phase;
  const startWaiting = startGameWaiting(session, management, fresh);
  // core の can* はフェーズしか見ない。開始前は phase が OBSERVATION のままなので、
  // ここで止めないと「解析開始」が押せてしまう（Server は拒否するが、押せるのは紛らわしい）
  const started = session.global.sessionStatus !== "WAITING";

  return [
    {
      id: "start",
      label: "ゲーム開始",
      detail: "参加者の画面が観測へ進む。ここから本編",
      ready: session.global.sessionStatus === "WAITING" && phase === "OBSERVATION" && startWaiting === "",
      waiting: startWaiting || "開始できる状態ではありません",
      done: session.global.sessionStatus !== "WAITING",
      fire: () => api.startGame(),
    },
    {
      id: "analysis",
      label: "解析開始",
      // 押す条件にはしないが、観測と正解の件数は見えるようにする。Q02を始めて
      // よいかの判断材料で、揃っていなくても会場を見てStaffが決める
      detail:
        correct === null
          ? "回答状況を確認して、スタッフ操作で解析へ進みます"
          : `観測 ${observed === null ? "—" : `${observed.done} / ${observed.total}`}、正解 ${correct.done} / ${correct.total}。スタッフ操作で解析へ進みます`,
      ready: started && canStartAnalysis(session),
      waiting: started ? "観測フェーズではありません" : "ゲーム開始の実行待ち",
      done: phase !== "OBSERVATION",
      fire: () => api.startAnalysis(),
    },
    {
      id: "interference",
      label: "未知信号",
      detail: "音とLEDが鳴る。ここから中謎・大謎が始まる",
      ready: canStartInterference(session),
      waiting: "Analysisの実行待ち",
      done: phase !== "OBSERVATION" && phase !== "ANALYSIS",
      fire: () => api.startInterference(),
    },
    {
      id: "final",
      // READYは押す条件ではないが、何チーム終わったかは出すタイミングの判断材料になる。
      // 押せるようになったあとも見えるよう、detail 側にも出す
      label: "停止波ボタン表示",
      detail: `READY ${ready.length} / ${session.teams.length}。参加者の画面を切り替える。まだ音は鳴らない`,
      ready: canRequestFinalTransmission(session),
      waiting: `未知信号の発生待ち（READY ${ready.length} / ${session.teams.length}）`,
      done: phase === "FINAL_TRANSMISSION" || phase === "FINISHED",
      fire: () => api.requestFinalTransmission(),
    },
    {
      id: "stopwave",
      label: "停止波演出",
      detail: "NOVAの「3、2、1……送信！」に合わせて音とLEDを開始。演出が終わるとゲームクリア",
      ready: canStartStopWaveEffect(session),
      waiting: "停止波ボタンの表示待ち",
      done: phase === "FINISHED",
      fire: () => api.startStopWaveEffect(),
    },
  ];
}

/**
 * ゲーム開始から停止波までの進行。
 *
 * 参加者の前でこっそり押すので、探す・選ぶ・読む時間をなくしている。
 * 画面に出るのは「次の合図」1つだけで、押すと自動で次へ入れ替わる。
 * 順番を飛ばしたいときだけ、下の「すべての合図」から直接押す。
 *
 * 自動で入れ替わるぶん、通信が切れたまま古い状態を信じて押すと意図しない
 * 合図が飛ぶ。stale の間はボタンを止める。
 */
export function CueScreen({
  session,
  stale,
  management,
  fresh,
}: {
  session: GameSession;
  stale: boolean;
  management: StaffSessionManagement | null;
  fresh: boolean;
}) {
  const [allVisible, setAllVisible] = useState(false);
  // 押すとボタンが次の役割へ変わるので、何を送ったかが画面から消える。
  // 後から確認できるよう直前の1件だけ残す。
  const [lastFired, setLastFired] = useState<{ label: string; at: string } | null>(null);

  useWakeLock(true);


  function withRecord(cue: Cue): () => Promise<void> {
    return async () => {
      await cue.fire();
      setLastFired({ label: cue.label, at: new Date().toISOString() });
    };
  }

  const cues = cueList(session, management, fresh);
  const next = cues.find((c) => !c.done) ?? null;
  const remaining = cues.filter((c) => !c.done).length;

  /*
    この画面だけ白地にしている。暗い会場で光らせない目的の暗転モードをやめた
    ので、暗い配色にしておく理由が無くなった。合図を1つ出すだけの画面なので、
    進行画面（黒地）と見た目が違っても取り違えにくい。
  */
  return (
    // 進行画面と同じ暗い配色。見やすさは明暗の差で出す
    <div className="flex min-h-screen flex-col bg-base-bg text-signal-dim">
      <header className="border-b border-base-line bg-base-panel px-5 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-sm font-semibold tracking-tight text-white">進行</h1>
          <span className="break-all font-mono text-[11px] text-signal-dim">
            {session.global.sessionId}
          </span>
        </div>

        {/* 合図の数だけ並べ、出すたびに1つ埋まる */}
        <div className="mt-2.5 flex gap-1.5">
          {cues.map((c) => (
            <span
              key={c.id}
              title={c.label}
              className={`h-1.5 flex-1 rounded-full ${
                c.done ? "bg-signal-cyan" : c === next ? "bg-signal-cyan/40" : "bg-base-line"
              }`}
            />
          ))}
        </div>
      </header>

      {stale && (
        <p className="mx-5 mt-4 rounded-lg border border-signal-red/40 bg-signal-red/10 px-3 py-2 text-center text-xs text-signal-red">
          現在は送信できません。接続状態と、セッションが終了していないかを確認してください。
        </p>
      )}

      {/* 本番と取り違えると、押したのに何も起きない事故になる */}
      {isMock && (
        <p className="mx-5 mt-4 rounded-lg border border-signal-amber/40 bg-signal-amber/10 px-3 py-2 text-center text-xs text-signal-amber">
          モックで動いています。合図はどこにも届きません
        </p>
      )}

      {/* 画面の中心に1つだけ。親指の位置を覚えれば視線を落とさずに押せる */}
      <main className="flex flex-1 flex-col justify-center px-5 py-8">
        {next === null ? (
          <p className="text-center text-base font-medium text-white/70">
            すべての演出が終わりました
          </p>
        ) : (
          <>
            <p className="mb-3 text-center text-[11px] font-medium uppercase tracking-[0.2em] text-signal-dim">
              次の合図
            </p>
            {/*
              合図が変われば作り直す。key が無いと、送信成功の表示（2.2秒）が
              次の合図に変わったあとも残り、押したのに進んでいないように見える。
              その間に押すと、画面は前の合図を出したまま次の合図が確認状態に入る。
            */}
            <CueButton
              key={next.id}
              label={next.label}
              detail={next.ready ? next.detail : next.waiting}
              disabled={!next.ready || stale}
              onFire={withRecord(next)}
            />
            <p className="mt-4 text-center text-xs text-signal-dim">
              残り <span className="font-semibold text-white">{remaining}</span> / {cues.length}
              {lastFired && (
                <>
                  <span className="mx-2 text-base-line">|</span>
                  直前 {lastFired.label} {formatTime(lastFired.at)}
                </>
              )}
            </p>
          </>
        )}
      </main>

      {/* 順番どおりに進まない時の逃げ道。普段は畳んでおく */}
      <footer className="border-t border-base-line bg-base-panel px-5 py-4">
        <button
          onClick={() => setAllVisible((v) => !v)}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-base-line bg-base-panel2 px-3 py-2.5 text-xs font-medium text-white transition hover:border-signal-cyan/40"
        >
          <span>{allVisible ? "閉じる" : "すべての合図"}</span>
          <span aria-hidden className="text-signal-dim">{allVisible ? "▲" : "▼"}</span>
        </button>

        {allVisible && (
          <div className="mt-3 space-y-3">
            {cues.map((c) => (
              <CueButton
                key={c.id}
                label={c.label}
                detail={c.done ? "実行済み" : c.ready ? c.detail : c.waiting}
                disabled={!c.ready || stale}
                onFire={withRecord(c)}
              />
            ))}
          </div>
        )}
      </footer>
    </div>
  );
}
