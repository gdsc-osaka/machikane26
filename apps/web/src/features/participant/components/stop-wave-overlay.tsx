"use client";

import { useEffect, useRef, useState } from "react";
import { useParticipantState } from "../provider";
import { stopWaveTime } from "../stop-wave-clock";
import { serverNow } from "../server-time";
import { ActionButton } from "@/app/(participant)/_components/ui";

type Renderer = {
  preloadAssets(): Promise<unknown>;
  render(host: HTMLElement, options: { timeMs: number; fixture: string; seed: number; reducedMotion: boolean }): void;
  dispose(host: HTMLElement): void;
};

/**
 * Load before the scheduled start. The public module keeps its original relative asset URLs.
 *
 * Until startedAt the stop-signal screen stays usable: NOVA counts down "3、2、1……送信！" in that
 * time and participants swipe on "送信！", which lands on startedAt. The overlay covers it from then.
 */
export function StopWaveOverlay() {
  const { snapshot } = useParticipantState();
  const active = !!snapshot && !snapshot.gameClearedAt && snapshot.phase !== "FINISHED" && snapshot.sessionStatus !== "FINISHED" &&
    (snapshot.phase === "FINAL_TRANSMISSION" || snapshot.stopWaveEffectStarted);
  const started = !!snapshot?.stopWaveEffectStarted;
  const start = snapshot?.stopWaveEffectStartedAt ?? null;
  const end = snapshot?.stopWaveEffectEndsAt ?? null;
  const host = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => serverNow());

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    // No bundler rewrite: import.meta.url in E37 resolves the manifest and PNGs beside it.
    const url = new URL("/stop-wave/modules/E37-v7.js", window.location.href).href;
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url).then(async (module: Renderer) => {
      await module.preloadAssets();
      if (!cancelled) setRenderer(module);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [active]);

  useEffect(() => {
    if (!active || !started) return;
    const update = () => setNow(serverNow());
    update();
    const timer = window.setInterval(update, 250);
    document.addEventListener("visibilitychange", update);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [active, started, start, end]);

  const waitingForStart = now < Date.parse(start ?? "");
  useEffect(() => {
    const content = document.getElementById("participant-stage-content");
    if (!content || !active || !started || waitingForStart) return;
    content.inert = true;
    return () => { content.inert = false; };
  }, [active, started, waitingForStart]);

  useEffect(() => {
    const element = host.current;
    if (!active || !started || !renderer || !element) return;
    let frame = 0;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      if (document.hidden) return;
      const time = stopWaveTime(start, end, serverNow());
      if (time.phase === "playing" || time.phase === "ended") {
        renderer.render(element, { timeMs: time.elapsed, fixture: "web-aim-launch", seed: 37, reducedMotion: reduced });
        if (time.phase === "playing" && time.elapsed < 15000 && !reduced) frame = requestAnimationFrame(draw);
      }
    };
    draw();
    const onVisible = () => { cancelAnimationFrame(frame); draw(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("visibilitychange", onVisible); renderer.dispose(element); };
  }, [active, started, renderer, start, end, waitingForStart]);

  const time = stopWaveTime(start, end, now);
  if (!active || !started || time.phase === "waiting") return null;
  const message = failed ? "演出を読み込めませんでした。ページを再読み込みするか、スタッフにお知らせください。" :
    time.phase === "invalid" ? "停止波の開始時刻を確認しています。" :
    time.phase === "ended" ? "停止波の結果を確認しています。" :
    !renderer ? "停止波の映像を準備しています。" : "停止波を送信中";
  return (
    <section className="fixed inset-0 z-30 flex items-center justify-center bg-[#01030a]" aria-label="停止波送信演出">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {(failed || !renderer || time.phase === "invalid" || time.phase === "ended") &&
        <div className="relative z-10 mx-5 rounded-xl bg-black/80 p-4 text-center text-white"><p>{message}</p>{failed && <ActionButton state="ready" onClick={() => window.location.reload()}>再読み込み</ActionButton>}</div>}
      <span className="sr-only" role="status">{message}</span>
    </section>
  );
}
