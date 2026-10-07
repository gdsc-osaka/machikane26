"use client";

import { useEffect, useState } from "react";
import { GameSession } from "@machikane/core";
import {
  canStartAnalysis,
  canTriggerRampage,
  canTransmitStopSignal,
  observationProgress,
  readyTeamIds,
} from "@machikane/core";
import { api } from "@/lib/api";
import { useWakeLock } from "@/features/staff/hooks/useWakeLock";
import { HoldButton } from "./HoldButton";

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
  fire: () => void;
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
      done: session.global.analysisStarted,
      fire: () => api.startAnalysis(),
    },
    {
      id: "rampage",
      label: "暴走",
      detail: "音とLEDが鳴る",
      ready: canTriggerRampage(session),
      waiting: "発生済み",
      done: phase !== "exploring",
      fire: () => api.triggerRampage(),
    },
    {
      id: "stop",
      label: "STOP SIGNAL",
      detail: "最終演出。ゲームが終わる",
      ready: canTransmitStopSignal(session),
      waiting: `READYのチーム待ち ${ready.length} / ${session.teams.length}`,
      done: phase === "stopped",
      fire: () => api.transmitStopSignal(),
    },
  ];
}

/**
 * 手動演出の合図出し。
 *
 * 参加者の前でこっそり押すので、探す・選ぶ・読む時間をなくしている。
 * 画面に出るのは「次の合図」1つだけで、押すと自動で次へ入れ替わる。
 * 順番を飛ばしたいときだけ、下の「すべての合図」から直接押す。
 */
export function CueScreen({ session }: { session: GameSession }) {
  const [stealth, setStealth] = useState(false);
  const [allVisible, setAllVisible] = useState(false);

  useWakeLock(true);

  // 暗い会場だと画面の光が一番目立つ。選択は端末ごとに覚えておく
  useEffect(() => {
    try {
      setStealth(localStorage.getItem("cue-stealth") === "1");
    } catch {
      // プライベートウィンドウなどでは既定（通常表示）のまま
    }
  }, []);

  function toggleStealth() {
    setStealth((v) => {
      try {
        localStorage.setItem("cue-stealth", v ? "0" : "1");
      } catch {
        // 保存できなくても画面は動く
      }
      return !v;
    });
  }

  const cues = cueList(session);
  const next = cues.find((c) => !c.done) ?? null;

  const shell = stealth ? "bg-black text-[#7a1f18]" : "bg-base-bg text-signal-dim";
  const subtle = stealth ? "text-[#5a1410]" : "text-signal-dim";

  return (
    <div className={`flex min-h-screen flex-col ${shell}`}>
      <header className="flex items-center justify-between px-5 py-4 text-xs">
        <span className={`font-mono ${subtle}`}>
          {session.global.sessionId.slice(0, 8)}
        </span>
        <button
          onClick={toggleStealth}
          className={`rounded border px-3 py-1.5 ${
            stealth ? "border-[#3a0d0a] text-[#5a1410]" : "border-base-line text-signal-dim"
          }`}
        >
          {stealth ? "通常表示" : "暗転"}
        </button>
      </header>

      {/* 画面の中心に1つだけ。親指の位置を覚えれば視線を落とさずに押せる */}
      <main className="flex flex-1 flex-col justify-center px-5 pb-8">
        {next === null ? (
          <p className="text-center text-sm">すべての演出が終わりました</p>
        ) : (
          <>
            <p className={`mb-3 text-center text-xs ${subtle}`}>次の合図</p>
            <HoldButton
              label={next.label}
              detail={next.ready ? next.detail : next.waiting}
              disabled={!next.ready}
              stealth={stealth}
              onFire={next.fire}
            />
            <p className={`mt-3 text-center text-xs ${subtle}`}>
              残り {cues.filter((c) => !c.done).length} / {cues.length}
            </p>
          </>
        )}
      </main>

      {/* 順番どおりに進まない時の逃げ道。普段は畳んでおく */}
      <footer className="px-5 pb-8">
        <button
          onClick={() => setAllVisible((v) => !v)}
          className={`w-full py-2 text-center text-xs ${subtle}`}
        >
          {allVisible ? "閉じる" : "すべての合図"}
        </button>

        {allVisible && (
          <div className="mt-2 space-y-2">
            {cues.map((c) => (
              <HoldButton
                key={c.id}
                label={c.label}
                detail={c.done ? "実行済み" : c.ready ? c.detail : c.waiting}
                disabled={!c.ready}
                stealth={stealth}
                onFire={c.fire}
              />
            ))}
          </div>
        )}
      </footer>
    </div>
  );
}
