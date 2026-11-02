"use client";

import { useState } from "react";
import { GameSession } from "@machikane/core";
import { isMock } from "@/lib/api";
import { formatTime } from "@/features/staff/labels";
import { useWakeLock } from "@/features/staff/hooks/useWakeLock";
import { rewindCues, serverCues, type RewindCue, type ServerCue } from "@/features/staff/progression";
import { CueButton } from "./CueButton";
import { TimeLimitPanel } from "./TimeLimitPanel";
import type { StaffSessionManagement } from "@machikane/ts-contracts";

/**
 * ゲーム開始から停止波までの進行。
 *
 * 参加者の前でこっそり押すので、探す・選ぶ・読む時間をなくしている。
 * 画面に出るのは「次の合図」1つだけで、押すと自動で次へ入れ替わる。
 * 順番を飛ばしたいときだけ、下の「すべての合図」から直接押す。
 *
 * 自動で入れ替わるぶん、通信が切れたまま古い状態を信じて押すと意図しない
 * 合図が飛ぶ。stale の間はボタンを止める。
 *
 * 合図の定義は NOVA操作の進行表と共通（features/staff/progression.ts）。本番は NOVA操作の
 * 1画面で回せるので、ここは NOVA操作を開けないときや別の端末から押すときに使う。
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


  function withRecord(cue: ServerCue | RewindCue): () => Promise<void> {
    return async () => {
      await cue.fire();
      setLastFired({ label: cue.label, at: new Date().toISOString() });
    };
  }

  const cues = serverCues(session, management, fresh);
  const rewinds = rewindCues(session);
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

      {/* 干渉中だけ出る。参加者・NOVA・Server の時間切れが同じ締切を読む */}
      <TimeLimitPanel
        phase={session.global.phase}
        endsAt={session.global.interferenceEndsAt}
        disabled={stale}
      />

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
            {/* 押し間違えたときだけ使う。戻せる段階のときだけ出る */}
            {rewinds.length > 0 && (
              <p className="pt-2 text-center text-[11px] font-medium uppercase tracking-[0.2em] text-signal-dim">
                押し間違えたとき
              </p>
            )}
            {rewinds.map((c) => (
              <CueButton
                key={c.id}
                label={c.label}
                detail={c.detail}
                disabled={stale}
                onFire={withRecord(c)}
              />
            ))}
          </div>
        )}
      </footer>
    </div>
  );
}
