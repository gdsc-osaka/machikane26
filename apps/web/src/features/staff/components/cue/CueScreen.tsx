"use client";

import { useState } from "react";
import { GameSession } from "@machikane/core";
import {
  canStartAnalysis,
  canStartInterference,
  canRequestFinalTransmission,
  canStartStopWaveEffect,
  observationProgress,
  readyTeamIds,
} from "@machikane/core";
import { api, isMock } from "@/lib/api";
import { formatTime } from "@/features/staff/labels";
import { useWakeLock } from "@/features/staff/hooks/useWakeLock";
import { CueButton } from "./CueButton";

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

function cueList(session: GameSession): Cue[] {
  const { done: observed, total } = observationProgress(session);
  const ready = readyTeamIds(session);
  const phase = session.global.phase;

  return [
    {
      id: "analysis",
      label: "Analysis",
      detail: "解析結果を参加者画面へ出す",
      ready: canStartAnalysis(session),
      waiting: `観測データ待ち ${observed} / ${total}`,
      done: phase !== "OBSERVATION",
      fire: () => api.startAnalysis(),
    },
    {
      id: "interference",
      label: "未知信号",
      detail: "音とLEDが鳴る。ここから中謎・大謎が始まる",
      ready: canStartInterference(session),
      waiting: "発生済み",
      done: phase !== "OBSERVATION" && phase !== "ANALYSIS",
      fire: () => api.startInterference(),
    },
    {
      id: "final",
      label: "停止波ボタン表示",
      detail: "参加者の画面を切り替える。まだ音は鳴らない",
      ready: canRequestFinalTransmission(session),
      // READYは条件ではないが、何チーム終わったかは判断材料になる
      waiting: `未知信号の発生待ち（READY ${ready.length} / ${session.teams.length}）`,
      done: phase === "FINAL_TRANSMISSION" || phase === "FINISHED",
      fire: () => api.requestFinalTransmission(),
    },
    {
      id: "stopwave",
      label: "停止波演出",
      detail: "音とLED。終わるとゲームクリア",
      ready: canStartStopWaveEffect(session),
      waiting: "停止波ボタンの表示待ち",
      done: phase === "FINISHED",
      fire: () => api.startStopWaveEffect(),
    },
  ];
}

/**
 * 手動演出の合図出し。
 *
 * 参加者の前でこっそり押すので、探す・選ぶ・読む時間をなくしている。
 * 画面に出るのは「次の合図」1つだけで、押すと自動で次へ入れ替わる。
 * 順番を飛ばしたいときだけ、下の「すべての合図」から直接押す。
 *
 * 自動で入れ替わるぶん、通信が切れたまま古い状態を信じて押すと意図しない
 * 合図が飛ぶ。stale の間はボタンを止める。
 */
export function CueScreen({ session, stale }: { session: GameSession; stale: boolean }) {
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

  const cues = cueList(session);
  const next = cues.find((c) => !c.done) ?? null;
  const remaining = cues.filter((c) => !c.done).length;

  /*
    この画面だけ白地にしている。暗い会場で光らせない目的の暗転モードをやめた
    ので、暗い配色にしておく理由が無くなった。合図を1つ出すだけの画面なので、
    進行画面（黒地）と見た目が違っても取り違えにくい。
  */
  const subtle = "text-slate-500";

  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-700">
      <header className="flex items-center justify-between px-5 py-4 text-xs">
        <span className={`font-mono ${subtle}`}>{session.global.sessionId.slice(0, 8)}</span>
      </header>

      {stale && (
        <p className="mx-5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center text-xs text-red-700">
          接続が切れています。画面の状態が古い可能性があるため、送信を止めています
        </p>
      )}

      {/* 本番と取り違えると、押したのに何も起きない事故になる */}
      {isMock && (
        <p className="mx-5 mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs text-slate-600">
          モックで動いています。合図はどこにも届きません
        </p>
      )}

      {/* 画面の中心に1つだけ。親指の位置を覚えれば視線を落とさずに押せる */}
      <main className="flex flex-1 flex-col justify-center px-5 pb-8">
        {next === null ? (
          <p className="text-center text-sm">すべての演出が終わりました</p>
        ) : (
          <>
            <p className={`mb-3 text-center text-xs ${subtle}`}>次の合図</p>
            <CueButton
              label={next.label}
              detail={next.ready ? next.detail : next.waiting}
              disabled={!next.ready || stale}
              onFire={withRecord(next)}
            />
            <p className={`mt-3 text-center text-xs ${subtle}`}>
              残り {remaining} / {cues.length}
            </p>
            {lastFired && (
              <p className={`mt-1 text-center font-mono text-xs ${subtle}`}>
                直前 {lastFired.label} {formatTime(lastFired.at)}
              </p>
            )}
          </>
        )}
      </main>

      {/* 順番どおりに進まない時の逃げ道。普段は畳んでおく */}
      <footer className="px-5 pb-8">
        {/* 枠が無いと押せると分からない、という指摘があったので枠と記号を付ける */}
        <button
          onClick={() => setAllVisible((v) => !v)}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-3 text-xs font-medium text-slate-700 shadow-sm"
        >
          <span>{allVisible ? "閉じる" : "すべての合図"}</span>
          <span aria-hidden>{allVisible ? "▲" : "▼"}</span>
        </button>

        {allVisible && (
          <div className="mt-2 space-y-2">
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
