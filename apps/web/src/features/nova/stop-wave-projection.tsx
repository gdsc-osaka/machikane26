"use client";

import { useEffect, useRef, useState } from "react";
import type { NovaSnapshot } from "./model";
import { novaServerNow, novaStopWaveFrame, novaStopWaveSessionEligible } from "./stop-wave";

type Renderer = {
  preloadAssets(): Promise<unknown>;
  render(host: HTMLElement, options: { timeMs: number; fixture: string; seed: number; reducedMotion: boolean }): void;
  dispose(host: HTMLElement): void;
};

/** Uses the same E37 module and PNGs as participant Web, with the landscape fixture. */
export function NovaStopWaveProjection({ snapshot, sessionId, dismissSignal, onVisibilityChange }: {
  snapshot: NovaSnapshot | null;
  sessionId: string | null;
  dismissSignal: number;
  onVisibilityChange: (visible: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const dismissed = useRef<string | null>(null);
  const previousDismiss = useRef(dismissSignal);
  const lastDraw = useRef("");
  const eligible = novaStopWaveSessionEligible(snapshot, sessionId);

  useEffect(() => () => onVisibilityChange(false), [onVisibilityChange]);

  useEffect(() => {
    if (!eligible) return;
    let cancelled = false;
    const url = new URL("/stop-wave/modules/E37-v7.js", window.location.href).href;
    import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url).then(async (module: Renderer) => {
      await module.preloadAssets();
      if (!cancelled) { setRenderer(module); setFailed(false); }
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [eligible]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    return () => { renderer?.dispose(element); lastDraw.current = ""; };
  }, [renderer]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let request = 0;
    let lastFrame = -Infinity;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const getFrame = () => novaStopWaveFrame(snapshot, sessionId, novaServerNow(
      snapshot?.serverClock, performance.timeOrigin + performance.now(), Date.now(),
    ));
    if (previousDismiss.current !== dismissSignal) {
      dismissed.current = getFrame().key;
      previousDismiss.current = dismissSignal;
    }
    const draw = (stamp: number) => {
      const current = getFrame();
      const show = current.visible && current.key !== dismissed.current;
      onVisibilityChange(show && !document.hidden);
      setVisible(previous => previous === show ? previous : show);
      if (document.hidden || !eligible || current.phase === "ended" || current.key === dismissed.current && current.key !== null) return;
      if (show && renderer && element.clientWidth > 0 && element.clientHeight > 0 && stamp - lastFrame >= 1000 / 30) {
        const drawKey = `${current.key}:${current.elapsed}:${reduced.matches}:${element.clientWidth}:${element.clientHeight}`;
        if (lastDraw.current !== drawKey) {
          try {
            renderer.render(element, { timeMs: current.elapsed, fixture: "ar-aim-launch", seed: 37, reducedMotion: reduced.matches });
            lastDraw.current = drawKey;
          } catch { setFailed(true); return; }
        }
        lastFrame = stamp;
      }
      request = requestAnimationFrame(draw);
    };
    const resume = () => { cancelAnimationFrame(request); request = requestAnimationFrame(draw); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      dismissed.current = getFrame().key;
      setVisible(false);
      onVisibilityChange(false);
      cancelAnimationFrame(request);
    };
    resume();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("resize", resume);
    window.addEventListener("keydown", escape);
    reduced.addEventListener("change", resume);
    return () => {
      cancelAnimationFrame(request);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("resize", resume);
      window.removeEventListener("keydown", escape);
      reduced.removeEventListener("change", resume);
    };
  }, [snapshot, sessionId, dismissSignal, renderer, eligible, onVisibilityChange]);

  // Hide immediately on a session switch, even before the next animation frame.
  const matches = !!sessionId && snapshot?.sessionId === sessionId;
  return (
    <section hidden={!visible || !matches || !eligible} aria-label="停止波送信演出"
      data-testid="nova-stop-wave-projection"
      className="pointer-events-none absolute inset-0 z-20 bg-[#01030a]">
      <div ref={host} className="absolute inset-0" aria-hidden="true" />
      {(failed || !renderer) && <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-5 bg-[#01030a] text-white">
        <p>{failed ? "停止波映像を読み込めませんでした。再読み込み、またはEscでNOVAへ戻れます。" : "停止波映像を準備しています。"}</p>
        {failed && <button type="button" className="pointer-events-auto min-h-11 rounded border border-cyan-200 px-6 py-3"
          onClick={() => window.location.reload()}>上映画面を再読み込み</button>}
      </div>}
    </section>
  );
}
